import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { famesIn } from '@/world/fame';
import { playerName } from '@/world/player';
import { isBrought } from './accounts';
import { circleOf } from './circles';
import { finalMetrics } from './metrics';
import { rankFeed, voicesOf } from './ranking';
import { newestReal } from './sync';
import {
  accounts,
  actionsOf,
  feeds,
  isOut,
  life,
  myId,
  posts,
  relationsOf,
  session,
  worldSeed,
  xSettings
} from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Candidate } from './ranking';
import type { Feed, FeedKind, StoredPost, Topic } from './types';

const PAGE = 24;
const LONGEST = 500;
const NOBODY = 'guest';
const owner = (): Id => myId() ?? NOBODY;

export const feedOf = (kind: FeedKind, accountId = owner()): Feed | undefined =>
  feeds.get().byAccount[accountId]?.[kind];

function writeFeed(kind: FeedKind, change: (feed: Feed) => void, accountId = owner()): void {
  feeds.set((s) => {
    const mine = (s.byAccount[accountId] ??= {});
    change((mine[kind] ??= { ids: [], pending: [], builtAt: clock.now() }));
  });
}

const target = (post: StoredPost): StoredPost =>
  (post.repostOfId ? posts.get().byId[post.repostOfId] : undefined) ?? post;

/** Everything the player could be shown and has chosen not to avoid. */
function eligible(kind: FeedKind, now: Ms): StoredPost[] {
  const { byId } = posts.get();
  const own = relationsOf(myId());
  const { hidden, disliked } = actionsOf(myId());
  const muted = xSettings.get().mutedWords.map((word) => word.toLowerCase());
  return Object.values(byId).filter((post) => {
    if (!isOut(post, now) || post.status !== 'live') return false;
    if (post.repostOfId && !isOut(byId[post.repostOfId], now)) return false;
    const shown = target(post);
    for (const author of [post.authorId, shown.authorId])
      if (own.blocked[author] || own.muted[author]) return false;
    if (hidden[shown.id] || disliked[shown.id]) return false;
    // What is said in a community reaches the timelines of its members.
    if (shown.communityId && !circleOf(shown.communityId)?.joined) return false;
    if (muted.length && muted.some((word) => shown.text.toLowerCase().includes(word))) return false;
    if (kind === 'following')
      return (
        (!!own.following[post.authorId] || post.authorId === myId()) &&
        (!post.replyToId || !!own.following[byId[post.replyToId]?.authorId ?? ''])
      );
    if (post.replyToId || post.authorId === myId()) return false;
    const author = accounts.get().byId[post.authorId];
    // Their own are on their profile. A company they run is news like others.
    return !author?.isPlayer || isBrought(author);
  });
}

function voicesIn(post: StoredPost): Pick<Candidate, 'authorId' | 'repostedBy' | 'quoted'> {
  const shown = target(post);
  return {
    authorId: shown.authorId,
    repostedBy: post.repostOfId && post.authorId,
    quoted: posts.get().byId[shown.quoteId ?? '']?.authorId
  };
}

/** Finds what is said about the player or a company of theirs: most of what the people of this world talk about is. */
function ownMatters(): (post: StoredPost) => string | undefined {
  const firms = tryService('hq')?.firms() ?? [];
  // Who writes about Claude writes about Anthropic.
  const names = [playerName(), ...firms.flatMap(({ name }) => [name, ...(famesIn(name, 1)[0]?.names ?? [])])]
    .filter((name) => name.length > 2 && name !== 'You')
    .map((name) => name.toLowerCase());
  return ({ text }) => {
    const said = text.toLowerCase();
    return names.some((name) => said.includes(name)) ? 'own' : undefined;
  };
}

function toCandidate(post: StoredPost, matterOf: ReturnType<typeof ownMatters>): Candidate {
  const shown = target(post);
  const { likes, reposts, replies } = finalMetrics(shown);
  const account = accounts.get().byId[shown.authorId];
  const taste = life.get().taste[owner()] ?? {};
  const most = Math.max(3, ...Object.values(taste));
  const topic = shown.topic ?? account?.topic;
  return {
    id: post.id,
    ...voicesIn(post),
    createdAt: post.createdAt,
    provenance: shown.provenance,
    likes,
    reposts,
    replies,
    hasMedia: shown.media.length > 0,
    followed: !!relationsOf(myId()).following[post.authorId],
    taste: topic ? (taste[topic] ?? 0) / most : 0,
    familiarity: getActor(account?.actorId ?? shown.authorId)?.relation.familiarity ?? 0,
    matter: matterOf(shown)
  };
}

function choose(
  kind: FeedKind,
  exclude: Set<Id>,
  limit: number,
  previous: Id[][],
  now: Ms,
  before: Ms = Number.POSITIVE_INFINITY
): Id[] {
  const { byId } = posts.get();
  // A post and its reposts are one thing to read.
  const taken = new Set([...exclude].map((id) => byId[id]?.repostOfId ?? id));
  const seen = new Set<Id>();
  const open = eligible(kind, now)
    .filter(({ createdAt }) => createdAt <= before)
    .sort((a, b) => b.createdAt - a.createdAt)
    .filter((post) => {
      const key = post.repostOfId ?? post.id;
      if (taken.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (kind === 'following') return open.slice(0, limit).map(({ id }) => id);
  const recent = open.filter(({ createdAt }) => now - createdAt < 5 * DAY);
  const matterOf = ownMatters();
  return rankFeed(
    (recent.length >= limit ? recent : open).map((post) => toCandidate(post, matterOf)),
    { now, limit, previous }
  );
}

/** Who speaks in each of these. */
const speakersOf = (ids: Id[]): Id[][] =>
  ids.map((id) => posts.get().byId[id]).flatMap((post) => (post ? [voicesOf(voicesIn(post))] : []));

/** Real accounts that have to be there before the first timeline opens. */
const FIRST_VOICES = 6;

/**
 * Looks for things worth showing. A thin timeline fills up directly; otherwise they wait behind "Show posts", so
 * nothing moves under the player's thumb.
 */
export function refillFeed(kind: FeedKind): void {
  const now = clock.now();
  const feed = feedOf(kind);
  const ids = feed?.ids ?? [];
  if (ids.length < PAGE) {
    // While the first posts are being fetched the timeline waits for several voices and grows with them.
    let room = PAGE;
    if (kind === 'foryou' && session.get().busy.feed) {
      const voices = new Set(newestReal(200).map(({ authorId }) => authorId)).size;
      room = voices < FIRST_VOICES ? 0 : Math.min(PAGE, voices + 2);
    }
    if (room <= ids.length) return;
    const more = choose(kind, new Set(ids), room - ids.length, speakersOf(ids.slice(-PAGE)), now);
    if (more.length || !feed)
      writeFeed(kind, (draft) => {
        draft.ids = kind === 'following' ? byTime([...draft.ids, ...more]) : [...draft.ids, ...more];
        draft.builtAt = now;
        draft.pending = [];
      });
    return;
  }
  const { byId } = posts.get();
  // Real posts often get here hours after they were written: in a timeline by time, everything unseen above its end is new.
  const since = kind === 'following' ? endOf(ids) : (feed?.builtAt ?? 0) - 90 * MINUTE;
  const pending = choose(kind, new Set(ids), 60, [], now).filter((id) => byId[id].createdAt > since);
  if (pending.join() !== feed?.pending.join()) writeFeed(kind, (draft) => void (draft.pending = pending));
}

/** What is said about one subject, best first. */
export function topicTimeline(topic: Topic, limit = 80): Id[] {
  const now = clock.now();
  const { byId } = accounts.get();
  const about = eligible('foryou', now).filter((post) => {
    const shown = target(post);
    return now - post.createdAt < 4 * DAY && (byId[shown.authorId]?.topic ?? shown.topic) === topic;
  });
  const matterOf = ownMatters();
  return rankFeed(
    about.map((post) => toCandidate(post, matterOf)),
    { now, limit }
  );
}

/** The time of the oldest post on a list. */
const endOf = (ids: Id[]): Ms =>
  Math.min(...ids.map((id) => posts.get().byId[id]?.createdAt ?? Number.POSITIVE_INFINITY));

const byTime = (ids: Id[]): Id[] => {
  const { byId } = posts.get();
  return [...ids].sort((a, b) => (byId[b]?.createdAt ?? 0) - (byId[a]?.createdAt ?? 0));
};

/** Somebody asks for something new: also what was written before the timeline was built and has not been shown. */
export function renewFeed(kind: FeedKind): void {
  refillFeed(kind);
  const feed = feedOf(kind);
  if (kind !== 'foryou' || !feed || feed.ids.length < PAGE) return;
  const now = clock.now();
  const { byId } = posts.get();
  const fresh = choose(kind, new Set(feed.ids), PAGE, [], now).filter(
    (id) => now - byId[id].createdAt < 2 * DAY
  );
  writeFeed(kind, (draft) => void (draft.pending = fresh));
}

/** Whether somebody speaks in both. */
const meet = (a: Id, b: Id | undefined): boolean => {
  const [one = [], other = []] = b ? speakersOf([a, b]) : [];
  return one.some((id) => other.includes(id));
};

const AWAY = 25 * MINUTE;
const looked: Partial<Record<FeedKind, Ms>> = {};
/** What X shows on top is of today. Older than this, the timeline has not caught up with the world. */
const OF_TODAY = 12 * HOUR;
export const isBehind = (ids: Id[], now = clock.now()): boolean => {
  const { byId } = posts.get();
  return ids.length > 0 && !ids.slice(0, 6).some((id) => now - (byId[id]?.createdAt ?? 0) < OF_TODAY);
};

/** Called while the player looks at a timeline. True when they come back to it after having been away for a while. */
export function backAt(kind: FeedKind): boolean {
  const now = clock.now();
  const last = looked[kind] ?? feedOf(kind)?.builtAt ?? now;
  looked[kind] = now;
  return now - last > AWAY;
}

/**
 * Coming back after a while: X opens on a new page, not on the one from before. What was read then only comes again
 * when there is too little else.
 */
export function restartFeed(kind: FeedKind): void {
  const old = feedOf(kind)?.ids ?? [];
  if (kind !== 'foryou' || !old.length) return;
  const now = clock.now();
  const unread = choose(kind, new Set(old.slice(0, 2 * PAGE)), PAGE, [], now);
  const page = unread.length >= PAGE / 2 ? unread : choose(kind, new Set(), PAGE, [], now);
  if (!page.length) return;
  writeFeed(kind, (feed) => {
    feed.ids = page;
    feed.pending = [];
    feed.builtAt = now;
  });
}

/** "Show 23 posts". */
export function showPending(kind: FeedKind): void {
  const { ids = [], pending = [] } = feedOf(kind) ?? {};
  if (!pending.length) return;
  const batch = [...pending];
  // Where the new batch meets the old one, the same author must not appear twice in a row; the post comes back later.
  if (kind === 'foryou') while (batch.length > 1 && meet(batch[batch.length - 1], ids[0])) batch.pop();
  writeFeed(kind, (feed) => {
    // Under a whole page of today comes more of today, not what was read before days went by.
    const over = kind === 'foryou' && batch.length >= 10 && isBehind(ids);
    const before = over ? [] : kind === 'foryou' ? withoutOwn(ids, owner(), clock.now() - AWAY) : ids;
    const all = [...batch, ...before];
    feed.ids = (kind === 'following' ? byTime(all) : all).slice(0, LONGEST);
    feed.pending = [];
    feed.builtAt = clock.now();
  });
}

/** Older posts at the end of the list. Returns false when there is nothing left. */
export function extendFeed(kind: FeedKind): boolean {
  const ids = feedOf(kind)?.ids ?? [];
  if (ids.length >= LONGEST) return false;
  const pending = feedOf(kind)?.pending ?? [];
  const more = choose(
    kind,
    new Set([...ids, ...pending]),
    PAGE,
    speakersOf(ids.slice(-PAGE)),
    clock.now(),
    kind === 'following' ? endOf(ids) : undefined
  );
  if (more.length) writeFeed(kind, (feed) => void feed.ids.push(...more));
  return more.length > 0;
}

/** "For you" is about others: of the player's own only the one they have just written stands there. */
const withoutOwn = (ids: Id[], accountId: Id, since = Infinity): Id[] => {
  const { byId } = posts.get();
  return ids.filter((id) => {
    const post = byId[id];
    return post?.authorId !== accountId || !!post.repostOfId || post.createdAt > since;
  });
};

/** The player's own new post is on top at once. */
export function prependOwn(id: Id, accountId: Id): void {
  for (const kind of ['foryou', 'following'] as const)
    writeFeed(
      kind,
      (feed) => {
        if (feed.ids.includes(id)) return;
        feed.ids = [id, ...(kind === 'foryou' ? withoutOwn(feed.ids, accountId) : feed.ids)];
      },
      accountId
    );
}

/** What the player engages with shapes what they see. */
export function learnTaste(post: StoredPost | undefined, weight: number, accountId = owner()): void {
  const topic = post && (post.topic ?? accounts.get().byId[post.authorId]?.topic);
  if (!topic) return;
  life.set((s) => {
    const taste = (s.taste[accountId] ??= {});
    for (const key of Object.keys(taste)) taste[key] *= 0.985;
    taste[topic] = Math.max(0, (taste[topic] ?? 0) + weight);
  });
}

/** Interests chosen while signing up. */
export function setInterests(topics: string[]): void {
  worldSeed();
  life.set((s) => {
    const taste = (s.taste[owner()] ??= {});
    for (const topic of topics) taste[topic] = Math.max(taste[topic] ?? 0, 6);
  });
}
