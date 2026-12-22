import { clock, DAY, MINUTE } from '@/kernel/clock';
import { viewAccount } from './accounts';
import { unreadIn } from './dms';
import { metricsAt } from './metrics';
import { peopleIn, standing } from './notify';
import { ancestorsOf, postsBy, repliesTo } from './posts';
import { rankReplies } from './ranking';
import {
  accounts,
  actionsOf,
  dms,
  isOut,
  myId,
  posts,
  reach,
  reachKey,
  relationsOf,
  xNotifications
} from './state';
import { FRONT_ROW, leaderOf } from '@/world/governments';
import { getPlayer } from '@/world/player';
import type { Id, Ms } from '@/contracts/common';
import type { XConversation, XMessage, XNotification } from '@/contracts/social';
import type { StoredAccount, StoredPost, XNotificationTab, XProfileTab } from './types';

export interface ThreadView {
  ancestors: Id[];
  /** Each group is a reply and, where the talk goes on, the answers below it: drawn joined by the thread line. */
  groups: Id[][];
  /** Behind "Show probable spam": limited or downvoted. */
  hidden: Id[];
  /** Hidden by the author of the conversation, newest first. */
  concealed: Id[];
  /** Came while the page is being read in an order of the player's choice, and would push the rest down. */
  waiting: number;
}
export type ReplyOrder = 'relevant' | 'recent' | 'likes';

/**
 * The conversation around a post in the order X shows it. `shown` is what somebody is reading at this moment: likes grow
 * all the time, but nothing that is on the page changes its place or gives it to somebody else. What is new comes below,
 * except for what the player just wrote.
 */
export function threadOf(
  post: StoredPost,
  now = clock.now(),
  { order: by = 'relevant', shown }: { order?: ReplyOrder; shown?: ThreadView } = {}
): ThreadView {
  const own = relationsOf(myId());
  const { disliked } = actionsOf(myId());
  const { byId } = accounts.get();
  const visible = (p: StoredPost): boolean => !own.blocked[p.authorId] && !own.muted[p.authorId];
  const likes = (p: StoredPost): number => metricsAt(p.metrics, p.waves, now).likes;
  const order = (list: StoredPost[]): Id[] =>
    rankReplies(
      list.map((p) => ({
        id: p.id,
        authorId: p.authorId,
        createdAt: p.createdAt,
        likes: likes(p),
        byThreadAuthor: p.authorId === post.authorId,
        byPlayer: !!byId[p.authorId]?.isPlayer,
        followed: !!own.following[p.authorId],
        verified: (byId[p.authorId]?.verified ?? 'none') !== 'none',
        disliked: !!disliked[p.id],
        limited: p.status === 'limited'
      })),
      now
    );
  const all = repliesTo(post.id, now).filter(visible);
  const replies = all.filter((p) => !p.hiddenAt);
  const buried = replies.filter((p) => p.status === 'limited' || disliked[p.id]);
  const below = new Map(shown?.groups.flatMap((ids) => ids.slice(1).map((id, i) => [ids[i], id] as const)));
  const chain = (id: Id): Id[] => {
    const out = [id];
    while (out.length < 4) {
      const last = out[out.length - 1];
      const answers = repliesTo(last, now).filter((p) => visible(p) && p.status === 'live' && !p.hiddenAt);
      if (!answers.length) break;
      const kept = answers.find((p) => p.id === below.get(last));
      out.push(kept?.id ?? order(answers)[0]);
    }
    return out;
  };
  const open = replies.filter((p) => !buried.includes(p));
  const ranked =
    by === 'relevant'
      ? order(open)
      : open
          .toSorted((a, b) => (by === 'likes' && likes(b) - likes(a)) || b.createdAt - a.createdAt)
          .map(({ id }) => id);
  const byPlayer = (id: Id): boolean => !!byId[posts.get().byId[id].authorId]?.isPlayer;
  const {
    own: written,
    kept,
    fresh
  } = inPlace(ranked, shown?.groups.map(([first]) => first) ?? [], byPlayer);
  const held = by !== 'relevant' && kept.length > 0;
  return {
    ancestors: ancestorsOf(post).map(({ id }) => id),
    groups: [...written, ...kept, ...(held ? [] : fresh)].map(chain),
    hidden: order(buried),
    concealed: all
      .filter((p) => p.hiddenAt)
      .toSorted((a, b) => (b.hiddenAt ?? 0) - (a.hiddenAt ?? 0))
      .map(({ id }) => id),
    waiting: held ? fresh.length : 0
  };
}

/** Splits a new order into what stands on the page already, in the places it has there, and what is new. */
export function inPlace(
  ranked: Id[],
  shown: Id[],
  own: (id: Id) => boolean
): { own: Id[]; kept: Id[]; fresh: Id[] } {
  const there = new Set(shown);
  const left = new Set(ranked);
  const added = ranked.filter((id) => !there.has(id));
  // At first nothing stands there: the player's own come where they belong.
  if (!shown.length) return { own: [], kept: [], fresh: added };
  return {
    own: added.filter(own),
    kept: shown.filter((id) => left.has(id)),
    fresh: added.filter((id) => !own(id))
  };
}

/** Posts of a real account below what has been read of its timeline would leave out what lies between them. */
function withoutHoles(accountId: Id, tab: XProfileTab, list: StoredPost[]): StoredPost[] {
  const { by } = reach.get();
  const own =
    tab === 'posts' || tab === 'replies' || tab === 'media' || tab === 'reposts'
      ? (by[reachKey(accountId, tab === 'reposts' ? 'posts' : tab)] ?? by[reachKey(accountId, 'posts')])
      : undefined;
  return own && !own.end
    ? list.filter(({ createdAt, provenance }) => provenance !== 'mirrored' || createdAt >= own.since)
    : list;
}

export function profilePosts(accountId: Id, tab: XProfileTab, now = clock.now()): Id[] {
  if (tab === 'likes') {
    const { liked } = actionsOf(accountId);
    return Object.entries(liked)
      .sort(([, a], [, b]) => b - a)
      .map(([id]) => id)
      .filter((id) => isOut(posts.get().byId[id], now));
  }
  const all = withoutHoles(accountId, tab, postsBy(accountId, now));
  const pick = (keep: (p: StoredPost) => boolean): Id[] => all.filter(keep).map(({ id }) => id);
  switch (tab) {
    case 'replies':
      return pick(() => true);
    case 'reposts':
      return pick((p) => !!p.repostOfId);
    case 'media':
      return pick((p) => p.media.some(({ kind }) => kind !== 'file' && kind !== 'audio'));
    case 'articles':
      return pick((p) => !!p.article);
    case 'highlights':
      return pick((p) => !p.replyToId && !p.repostOfId)
        .map((id) => posts.get().byId[id])
        .sort((a, b) => metricsAt(b.metrics, b.waves, now).likes - metricsAt(a.metrics, a.waves, now).likes)
        .slice(0, 6)
        .map(({ id }) => id);
    default:
      // Threads by the author read as one; answers to others belong under "Replies".
      return pick((p) => !p.replyToId || posts.get().byId[p.replyToId]?.authorId === accountId);
  }
}

/** The source leaves out the middle of long threads: what the same author began just before is where it starts. */
function beginningOf(post: StoredPost, listed: Set<Id>): Id | undefined {
  const { byId } = posts.get();
  let found: StoredPost | undefined;
  for (const id of listed) {
    const other = byId[id];
    if (
      other?.authorId === post.authorId &&
      !other.replyToId &&
      !other.repostOfId &&
      other.createdAt <= post.createdAt &&
      post.createdAt - other.createdAt < 5 * MINUTE &&
      (!found || other.createdAt > found.createdAt)
    )
      found = other;
  }
  return found?.id;
}

/** A thread by one author takes one place in a list: how it begins and how it ends. */
export function asThreads(ids: Id[]): Id[][] {
  const { byId } = posts.get();
  const listed = new Set(ids);
  const placed = new Set<Id>();
  const groups: Id[][] = [];
  for (const id of ids) {
    if (placed.has(id)) continue;
    const chain = [id];
    for (let up = byId[id]?.replyToId; up; up = byId[up]?.replyToId) {
      const above = byId[up] ? up : beginningOf(byId[chain[0]], listed);
      const own = byId[above ?? '']?.authorId === byId[id].authorId;
      if (!above || placed.has(above) || !(own || listed.has(above))) break;
      chain.unshift(above);
      if (above !== up) break;
    }
    for (const one of chain) placed.add(one);
    groups.push(chain.length > 3 ? [chain[0], ...chain.slice(-2)] : chain);
  }
  return groups;
}

export function notificationsFor(
  accountId: Id | undefined,
  tab: XNotificationTab,
  now: Ms,
  items = xNotifications.get().items
): XNotification[] {
  const { byId } = accounts.get();
  const mine = items.filter((n) => n.accountId === accountId && n.at <= now);
  return mine.flatMap((item) => {
    const n = standing(item, now);
    if (!n) return [];
    if (tab === 'mentions' && !['reply', 'mention', 'quote'].includes(n.kind)) return [];
    if (tab === 'verified' && !n.actorIds.some((id) => (byId[id]?.verified ?? 'none') !== 'none')) return [];
    return [upToDate(n, mine, now)];
  });
}

/** The latest line about likes or reposts counts along with the post: together the lines are what stands under it. */
function upToDate(item: XNotification, all: XNotification[], now: Ms): XNotification {
  if (item.kind !== 'like' && item.kind !== 'repost') return item;
  const post = posts.get().byId[item.postId ?? ''];
  const lines = all.filter((n) => n.kind === item.kind && n.postId === item.postId);
  if (!post || lines[0]?.id !== item.id) return item;
  const { likes, reposts } = metricsAt(post.metrics, post.waves, now);
  const earlier = lines.slice(1).reduce((sum, n) => sum + peopleIn(n), 0);
  const total = (item.kind === 'like' ? likes : reposts) - earlier;
  return { ...item, others: Math.max(0, total - item.actorIds.length) || undefined };
}

export interface ConversationView {
  conversation: XConversation;
  others: StoredAccount[];
  last?: XMessage;
  unread: number;
}

export function conversationList(accountId: Id | undefined): ConversationView[] {
  const { conversations, messages } = dms.get();
  const last = new Map<Id, XMessage>();
  for (const message of messages) last.set(message.conversationId, message);
  const { byId } = accounts.get();
  return Object.values(conversations)
    .filter((c) => c.accountId === accountId && last.has(c.id))
    .map((conversation) => ({
      conversation,
      others: conversation.memberIds
        .filter((id) => id !== accountId)
        .flatMap((id) => (byId[id] ? [viewAccount(byId[id])] : [])),
      last: last.get(conversation.id),
      unread: unreadIn(conversation)
    }))
    .sort(
      (a, b) =>
        Number(b.conversation.pinned) - Number(a.conversation.pinned) || (b.last?.at ?? 0) - (a.last?.at ?? 0)
    );
}

/** "Who to follow": accounts of the player's subjects they do not follow yet. */
export function whoToFollow(limit: number, taste: Record<string, number>): StoredAccount[] {
  const own = relationsOf(myId());
  const day = Math.floor(clock.now() / DAY);
  // Two of those who govern: the player's own, and another one every day.
  const governing = [
    leaderOf(getPlayer()?.home.countryCode || 'US')?.handle,
    FRONT_ROW[day % FRONT_ROW.length]
  ];
  return Object.values(accounts.get().byId)
    .filter(
      (a) =>
        !a.isPlayer &&
        !own.following[a.id] &&
        !own.blocked[a.id] &&
        !own.muted[a.id] &&
        !a.suspended &&
        (a.mirroredAt ? a.followers > 50_000 : a.followers > 1500)
    )
    .map((account) => ({
      account,
      // A fixed shuffle per day, so the box does not change on every render.
      score:
        Math.log10(account.followers + 1) +
        (governing.includes(account.handle) ? 5 : 0) +
        (account.topic ? (taste[account.topic] ?? 0) * 0.4 : 0) +
        (parseInt(account.id.replace(/\W/g, '').slice(-4), 36) % (7 + (day % 5))) * 0.45
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ account }) => viewAccount(account));
}
