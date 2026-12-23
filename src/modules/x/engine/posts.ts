import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { freshnessOf } from '@/mirror/store';
import { readable } from '@/world/pay';
import { shown } from '@/world/pictures/look';
import { withoutRole } from '@/world/player';
import { actorOfAccount, cleanHandle, makeWay, realAccountId, wordsOf } from './accounts';
import { crowdBeyond, finalMetrics, metricsAt, movedOn, noMetrics, progress } from './metrics';
import {
  accounts,
  actionsOf,
  isMine,
  isOut,
  myId,
  postIndex,
  posts,
  session,
  setTrouble,
  statusId
} from './state';
import { topicOf } from './topics';
import type { Actor } from '@/contracts/actors';
import type { Id, MediaItem, Ms } from '@/contracts/common';
import type { MirrorXPost } from '@/contracts/mirror';
import type { Actions, StoredAccount, StoredPost, Wave, XPost } from './types';

export function putPosts(list: StoredPost[]): void {
  if (list.length)
    posts.set((s) => {
      for (const post of list) s.byId[post.id] = post;
    });
}
export function patchPost(id: Id, change: (post: StoredPost) => void): void {
  posts.set((s) => {
    if (s.byId[id]) change(s.byId[id]);
  });
}
export const storedPost = (id: Id | undefined): StoredPost | undefined =>
  id ? posts.get().byId[id] : undefined;

/** Posts by time, newest first, that are already out. */
export const postsBy = (accountId: Id, now = clock.now()): StoredPost[] => {
  const { byId } = posts.get();
  return (postIndex().byAuthor.get(accountId) ?? [])
    .map((id) => byId[id])
    .filter((post) => isOut(post, now))
    .sort((a, b) => b.createdAt - a.createdAt);
};

export const repliesTo = (id: Id, now = clock.now()): StoredPost[] => {
  const { byId } = posts.get();
  return (postIndex().children.get(id) ?? []).map((child) => byId[child]).filter((post) => isOut(post, now));
};

/** Who quoted it, newest first. */
export const quotesOf = (id: Id, now = clock.now()): StoredPost[] => {
  const { byId } = posts.get();
  return (
    (postIndex().quotes.get(id) ?? [])
      .map((one) => byId[one])
      // An answer that holds an old post against its author is no quote of it for others to read.
      .filter((post) => isOut(post, now) && post.status === 'live' && !post.replyToId)
      .sort((a, b) => b.createdAt - a.createdAt)
  );
};

/** What others wrote under the posts of an account, or with its name in it, newest first. */
export function mentionsOf(accountId: Id, now = clock.now()): StoredPost[] {
  const { byId } = posts.get();
  const handle = accounts.get().byId[accountId]?.handle.toLowerCase();
  if (!handle) return [];
  return Object.values(byId)
    .filter(
      (post) =>
        post.authorId !== accountId &&
        post.status === 'live' &&
        !post.repostOfId &&
        isOut(post, now) &&
        (byId[post.replyToId ?? '']?.authorId === accountId || mentionsIn(post.text).includes(handle))
    )
    .sort((a, b) => b.createdAt - a.createdAt);
}

/** What people of this world wrote about something, the most read first. */
export function postsAbout(is: (text: string) => boolean, since: number, now = clock.now()): StoredPost[] {
  return Object.values(posts.get().byId)
    .filter(
      (post) =>
        post.createdAt >= since &&
        post.provenance !== 'mirrored' &&
        post.status === 'live' &&
        !post.repostOfId &&
        !isMine(post.authorId) &&
        isOut(post, now) &&
        is(post.text)
    )
    .map((post) => ({ post, views: metricsAt(post.metrics, post.waves, now).views }))
    .sort((a, b) => b.views - a.views)
    .map(({ post }) => post);
}

/** A post as the player sees it now: living numbers plus their own like, repost, bookmark. */
export function viewPost(
  post: StoredPost,
  now = clock.now(),
  mine: Actions = actionsOf(myId()),
  visibleReplies = repliesTo(post.id, now).length
): XPost {
  const viewer = {
    liked: !!mine.liked[post.id],
    reposted: !!mine.reposted[post.id],
    bookmarked: !!mine.bookmarked[post.id],
    disliked: !!mine.disliked[post.id]
  };
  const real = post.provenance === 'mirrored';
  const settled = real ? movedOn(post.metrics, post.createdAt, post.mirroredAt, now) : post.metrics;
  const grown = metricsAt(settled, post.waves, now);
  // The source counts the real answers. Those of this world come on top. Under a post of the player's own the number is
  // what can be read there, one by one; under a crowd the rest comes with "Show more replies".
  const { byId } = posts.get();
  const added = (ids: Id[] = []): number =>
    ids.filter((id) => isOut(byId[id], now) && !(real && byId[id].provenance === 'mirrored')).length;
  const quotes = added(postIndex().quotes.get(post.id));
  const answers = real ? added(postIndex().children.get(post.id)) : 0;
  const {
    waves: _waves,
    pollWaves: _pollWaves,
    topic: _topic,
    writtenAt: _written,
    judgedAt: _judged,
    mirroredAt: _mirrored,
    making: _making,
    point: _point,
    ...plain
  } = post;
  return {
    ...plain,
    viewer,
    metrics: {
      ...grown,
      likes: grown.likes + Number(viewer.liked),
      reposts: grown.reposts + Number(viewer.reposted),
      bookmarks: grown.bookmarks + Number(viewer.bookmarked),
      replies:
        !real && isMine(post.authorId)
          ? Math.max(crowdBeyond(grown.replies), visibleReplies)
          : Math.max(grown.replies + answers, visibleReplies),
      quotes: real ? grown.quotes + quotes : Math.max(grown.quotes, quotes)
    },
    ...(post.poll && { poll: pollAt(post, now) })
  };
}

/** Votes come in as the post is seen and stop when the poll closes. */
function pollAt(post: StoredPost, now: Ms): NonNullable<XPost['poll']> {
  const poll = post.poll as NonNullable<XPost['poll']>;
  const until = Math.min(now, poll.endsAt);
  const cast = (option: number): number =>
    (post.pollWaves ?? []).reduce(
      (sum, { at, tau, votes }) => sum + votes[option] * progress(at, tau, until),
      0
    );
  return {
    ...poll,
    options: poll.options.map(({ label, votes }, i) => ({
      label,
      votes: votes + Math.round(cast(i)) + Number(poll.playerVote === i)
    }))
  };
}

/** Quoted tweet links look like https://x.com/<handle>/status/<id>. */
export function parseStatusUrl(url: string | undefined): { handle: string; id: Id } | null {
  const match = /(?:twitter|x)\.com\/(\w{1,15}|i)\/(?:web\/)?status\/(\d+)/.exec(url ?? '');
  return match && { handle: match[1], id: match[2] };
}

/** The ids of X count the milliseconds since the end of 2010. Undefined for anything else. */
export const writtenOnX = (id: Id): Ms | undefined =>
  /^\d{16,20}$/.test(id) ? Number(BigInt(id) >> 22n) + 1_288_834_974_657 : undefined;

/** Up to this age a post nobody here has seen yet is what is on X right now. */
const CURRENT = 2 * DAY;
/**
 * The date of a real post in this world. After a skip X is not a week old: what is seen for the first time is as old as
 * it really is. Unless something is known that came after it (by the same author, an answer, a quote): then it was here
 * before that, and is as far from it as it really was.
 */
function dateOf(source: MirrorXPost, known: StoredPost | undefined): Ms {
  if (known) return known.createdAt;
  const written = writtenOnX(source.id);
  const ahead = clock.ahead();
  if (!written || ahead < MINUTE || Date.now() - written > CURRENT) return source.createdAt;
  const { byAuthor, children, quotes } = postIndex();
  const { byId } = posts.get();
  const after = [byAuthor.get(realAccountId(source.handle)), children.get(source.id), quotes.get(source.id)]
    .flatMap((ids) => ids ?? [])
    .flatMap((id) => {
      const at = writtenOnX(id);
      return at && at > written && byId[id]?.provenance === 'mirrored' ? [byId[id].createdAt - at] : [];
    });
  return Math.max(source.createdAt, written + Math.min(ahead, ...after));
}

/** A real post, copied unaltered. Reading it again only refreshes what X itself changes. */
export function realPost(source: MirrorXPost): StoredPost {
  const known = storedPost(source.id);
  const quoteId = source.quote?.id ?? parseStatusUrl(source.quoteUrl)?.id;
  const { card } = source;
  const entry = !!source.repostOfId;
  const now = clock.now();
  const createdAt = dateOf(source, known);
  // What has been on the screen: between two readings the numbers went on, and they never go back from there.
  const before = known && movedOn(known.metrics, known.createdAt, known.mirroredAt, now);
  // Sources cache for different lengths of time: a lower number is an older reading, not a real drop.
  const latest = (value: number | undefined, shown = 0): number => Math.max(value ?? 0, shown);
  // The picture of a link preview also arrives as media; X shows it once, inside the card.
  const media = source.media.filter(({ url }) => !card || url !== card.imageUrl);
  return {
    id: source.id,
    authorId: realAccountId(source.handle),
    text: entry ? '' : source.text,
    createdAt,
    media: entry
      ? []
      : media.map((item, i): MediaItem => ({ ...item, id: `${source.id}_${i}`, provenance: 'mirrored' })),
    replyToId: source.replyToId,
    rootId: storedPost(source.replyToId)?.rootId ?? source.replyToId ?? source.id,
    quoteId: entry ? undefined : quoteId,
    repostOfId: source.repostOfId,
    article: source.article && {
      title: source.article.title,
      coverUrl: source.article.coverUrl ?? known?.article?.coverUrl,
      ...(source.article.body
        ? { body: source.article.body }
        : known?.article && !known.article.partial
          ? { body: known.article.body }
          : { body: source.article.preview, partial: true })
    },
    card: card ? { ...card, title: card.title || known?.card?.title || '' } : known?.card,
    poll: source.poll && {
      ...source.poll,
      endsAt: source.poll.endsAt ?? createdAt + DAY,
      playerVote: known?.poll?.playerVote
    },
    metrics: {
      likes: latest(source.likes, before?.likes),
      reposts: latest(source.reposts, before?.reposts),
      replies: latest(source.replies, before?.replies),
      quotes: latest(source.quotes, before?.quotes),
      bookmarks: latest(source.bookmarks, before?.bookmarks),
      views: latest(source.views, before?.views)
    },
    communityNote: source.communityNote
      ? { text: source.communityNote, helpful: 0, notHelpful: 0, status: 'shown' }
      : undefined,
    provenance: 'mirrored',
    sourceUrl: source.sourceUrl,
    viewer: {},
    whoCanReply: 'everyone',
    status: known?.status ?? 'live',
    topic: topicOf(`${source.text} ${card?.title ?? ''} ${source.article?.title ?? ''}`),
    mirroredAt: now
  };
}

/** Authors of real posts we have not mirrored yet: what came with the post is enough to show it. */
function noteAuthors(sources: MirrorXPost[]): void {
  const { byId } = accounts.get();
  const fresh = sources.filter(({ handle }) => handle && !byId[realAccountId(handle)]);
  if (!fresh.length) return;
  for (const { handle } of fresh) makeWay(handle);
  accounts.set((s) => {
    for (const source of fresh)
      s.byId[realAccountId(source.handle)] = {
        id: realAccountId(source.handle),
        handle: source.handle,
        name: source.name,
        bio: '',
        avatarUrl: source.avatarUrl,
        joinedAt: 0,
        followers: source.authorFollowers ?? 0,
        following: 0,
        posts: 0,
        verified: source.verified ?? 'none',
        provenance: 'mirrored',
        sourceUrl: `https://x.com/${source.handle}`,
        dms: 'closed'
      };
  });
}

/** Stores real posts with everything they quote or repost. Returns the ids of the posts themselves. */
export function importPosts(list: MirrorXPost[]): Id[] {
  const all = list.flatMap((post) =>
    [post.quote, post.repostOf?.quote, post.repostOf, post].filter((p): p is MirrorXPost => !!p?.id)
  );
  noteAuthors(all);
  // Older first, so a reply finds the root of its thread.
  putPosts(all.sort((a, b) => a.createdAt - b.createdAt).map(realPost));
  return list.map(({ id }) => id);
}

const asked = new Map<Id, Ms>();
/** The question the mirror client files a post under. */
const postKey = (id: Id, handle?: string): string =>
  `x/post?id=${id}${handle && handle !== 'i' ? `&handle=${handle.toLowerCase()}` : ''}`;
const UNREACHED = 'This post can’t be reached right now.';

export const GONE = 'It may have been deleted, or X doesn’t show it to visitors.';

/** Fetches a real post the player is about to see (quoted, linked, or a parent higher up in a thread). */
export async function fetchPost(id: Id, handle?: string, retry = false): Promise<StoredPost | undefined> {
  const known = storedPost(id);
  const key = `post:${id}`;
  if (known) return known;
  if (!/^\d{6,}$/.test(id)) return void setTrouble(key, GONE);
  if (!retry && clock.now() - (asked.get(id) ?? 0) < 10 * MINUTE) return undefined;
  asked.set(id, clock.now());
  if (retry) setTrouble(key);
  const source = await mirror.xPost(id, handle === 'i' ? undefined : handle);
  const answered = !!source || freshnessOf(postKey(id, handle)) === 'fresh';
  if (source) importPosts([source]);
  setTrouble(key, source ? undefined : answered ? GONE : UNREACHED);
  if (!answered) asked.set(id, clock.now() - 9 * MINUTE);
  return storedPost(id);
}

/** A timeline shows how an article begins; whoever opens it wants the rest. */
export async function fetchArticle(id: Id): Promise<void> {
  const post = storedPost(id);
  if (!post?.article?.partial) return;
  const key = `article:${id}`;
  setTrouble(key);
  const source = await mirror.xPost(id, authorOf(post)?.handle);
  if (source?.article) importPosts([source]);
  else setTrouble(key, 'The rest of this article can’t be reached right now.');
}

const counting: Id[] = [];
const counted = new Map<Id, Ms>();
let counters = 0;
/** Numbers of a real post that somebody looks at are read again after a while, the sooner the younger it is. */
const isOutdated = ({ createdAt, mirroredAt = 0 }: StoredPost, now: Ms): boolean =>
  now - mirroredAt > (now - createdAt < 6 * HOUR ? 15 * MINUTE : now - createdAt < 3 * DAY ? 2 * HOUR : DAY);

/**
 * Timelines of real accounts come without view counts. They are looked up one by one for posts on screen, two at a time
 * and at most once in ten minutes each; until then `metrics.views` is 0, which means unknown.
 */
export function countViews(id: Id): void {
  const post = storedPost(id);
  const now = clock.now();
  if (post?.provenance !== 'mirrored' || post.repostOfId) return;
  if (post.metrics.views > 0 && !isOutdated(post, now)) return;
  if (now - (counted.get(id) ?? 0) < 10 * MINUTE) return;
  counted.set(id, now);
  counting.push(id);
  while (counting.length > 40) counted.delete(counting.shift() as Id);
  if (counters < 2) void countNext();
}
async function countNext(): Promise<void> {
  counters++;
  try {
    // Newest request first: that is what the player is looking at.
    for (let id = counting.pop(); id; id = counting.pop()) {
      const handle = authorOf(storedPost(id))?.handle;
      const source = await mirror.xPost(id, handle);
      if (source && storedPost(id)) importPosts([source]);
    }
  } finally {
    counters--;
  }
}

const linkIn = (text: string): string | undefined => /https?:\/\/[^\s<>"')]+/.exec(text)?.[0];
let cardsLoading = 0;
/** Link previews are read from the real page once, when the post is on screen. */
export async function loadCard(id: Id): Promise<void> {
  const post = storedPost(id);
  const url = post && linkIn(post.text);
  if (!post || !url || post.card?.title || post.media.length || post.quoteId || parseStatusUrl(url)) return;
  const key = `card:${id}`;
  if (session.get().busy[key] || cardsLoading > 3) return;
  cardsLoading++;
  session.set((s) => void (s.busy[key] = true));
  try {
    const page = await mirror.article(url);
    if (page?.title)
      patchPost(id, (draft) => {
        draft.card = {
          url: page.url,
          title: page.title,
          description: page.text.slice(0, 160) || undefined,
          imageUrl: page.heroImage,
          domain: new URL(page.url).hostname.replace(/^www\./, '')
        };
      });
  } catch {
    // No preview: X shows the bare link then, too.
  } finally {
    cardsLoading--;
  }
}

export interface Draft {
  author: StoredAccount;
  text: string;
  at: Ms;
  replyTo?: StoredPost;
  quoteId?: Id;
  media?: MediaItem[];
  poll?: XPost['poll'];
  card?: XPost['card'];
  waves?: Wave[];
}

/** What Claude typed is a post, not a document: no wrapping quotes, no "@handle:" prefix, X's length limit. */
export function cleanText(text: string, author?: string, limit = 280): string {
  let out = text.replace(/\r/g, '').trim();
  if (author) out = out.replace(new RegExp(`^@?${author}\\s*:\\s*`, 'i'), '');
  out = out.replace(/^(?:quote|reply|post)\s*:\s*/i, '');
  if (/^["“].*["”]$/s.test(out)) out = out.slice(1, -1).trim();
  out = out
    .replace(/\s*—\s*/g, ', ')
    .replace(/\n{3,}/g, '\n\n')
    // Broken off in the middle of a list of thoughts, or right before what the picture shows.
    .replace(/\s+\[?(?:picture|gif)\s*:\s*(?:none\.?)?\]?\s*$/i, '')
    .replace(/[,;]\s*$/, '');
  if (out.length <= limit) return out;
  const cut = out.slice(0, limit - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), limit * 0.7)).trimEnd()}…`;
}

const bare = (text: string): string => ` ${(text.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).join(' ')} `;

/** Claude sometimes types the note about how somebody writes along with what they write: "…, a joke at the end". */
export function withoutNotes(text: string, voice: string | undefined): string {
  const note = bare(voice ?? '');
  let out = text;
  for (let least = 3; ; least = 2) {
    const at = Math.max(...[', ', '. ', '; ', '\n'].map((mark) => out.trimEnd().lastIndexOf(mark)));
    const tail = bare(out.slice(at + 1));
    if (at < 1 || tail.trim().split(' ').length < least || !note.includes(tail)) return out;
    out = out.slice(0, at).trimEnd();
  }
}

/** Something a simulated or fictional person wrote. */
export function writtenPost(draft: Draft): StoredPost {
  const { author, replyTo } = draft;
  const id = statusId(draft.at);
  const said = withoutNotes(draft.text, actorOfAccount(author)?.voice);
  // Under what the player's company posted, "the player" is that company.
  const about = authorOf(storedPost(replyTo?.rootId ?? draft.quoteId));
  const text = withoutRole(
    cleanText(said, author.handle, author.verified === 'none' ? 280 : 900),
    about?.isPlayer ? about.name : undefined
  );
  return {
    id,
    authorId: author.id,
    text,
    createdAt: draft.at,
    media: draft.media ?? [],
    replyToId: replyTo?.id,
    rootId: replyTo?.rootId ?? id,
    quoteId: draft.quoteId,
    poll: draft.poll,
    card: draft.card,
    metrics: noMetrics(),
    waves: draft.waves,
    provenance: wordsOf(author),
    viewer: {},
    whoCanReply: 'everyone',
    status: 'live',
    topic: topicOf(text) ?? replyTo?.topic,
    writtenAt: clock.now()
  };
}

/**
 * Numbers for something a bystander wrote. `appeal` 0..1 is how well it lands; `crowd` is how many people read the
 * post it hangs under (0 for a post of its own).
 */
export function bystanderWave(options: {
  actor: Pick<Actor, 'reach'>;
  appeal: number;
  at: Ms;
  crowd?: number;
  seed: string;
  tau?: Ms;
  /** A reply hardly ever outshines what it answers. */
  parentLikes?: number;
}): Wave {
  const { actor, appeal, at, crowd = 0, seed, parentLikes = Infinity } = options;
  const r = rng(`reach:${seed}`);
  const luck = Math.min(60, r.pareto(0.6, 1.3));
  const own = actor.reach * r.float(0.04, 0.16) * (0.4 + appeal);
  const borrowed = crowd * r.float(0.002, 0.03) * (0.1 + appeal * appeal * 2);
  const views = Math.round((8 + own + borrowed) * (1 + appeal ** 3 * luck * 2));
  const rate = 0.006 + 0.05 * appeal ** 1.5 * r.float(0.5, 1.3);
  const likes = Math.min(
    Math.round(views * rate),
    Math.round(parentLikes * r.float(0.02, 0.3)) + r.int(1, 6)
  );
  return {
    at,
    tau: options.tau ?? r.float(40, 240) * MINUTE,
    views,
    likes,
    reposts: Math.round(likes * r.float(0.02, 0.18)),
    // They are written when somebody opens it. What nobody liked nobody answers.
    replies: crowd
      ? Math.min(90, Math.round(likes * r.float(0.004, 0.03)))
      : Math.round(views * r.float(0.0005, 0.003) + r.float(0, 4) * appeal),
    quotes: crowd ? 0 : Math.round(likes * r.float(0, 0.04)),
    bookmarks: Math.round(likes * r.float(0.01, 0.12))
  };
}

/** Now that X has said how many follow somebody, what they posted in the meantime has its readers since it went up. */
export function countReaders({ id, followers }: StoredAccount): void {
  const { byId } = posts.get();
  for (const postId of postIndex().byAuthor.get(id) ?? []) {
    const appeal = byId[postId].awaits;
    if (appeal === undefined) continue;
    patchPost(postId, (post) => {
      const at = post.createdAt;
      post.waves = [
        ...(post.waves ?? []),
        bystanderWave({ actor: { reach: followers }, appeal, at, seed: postId })
      ];
      delete post.awaits;
    });
  }
}

/** Everyone who has written in a conversation, by handle; for "@" resolution in what Claude returns. */
export const mentionsIn = (text: string): string[] => [
  ...new Set([...text.matchAll(/(?:^|[^\w@/])@(\w{1,15})/g)].map((m) => cleanHandle(m[1])))
];

export const authorOf = (post: XPost | undefined): StoredAccount | undefined =>
  post && accounts.get().byId[post.authorId];

/** How a post reads inside a prompt: who, what, how big. */
export function postLine(post: XPost, options: { numbers?: boolean; limit?: number } = {}): string {
  const author = authorOf(post);
  const media = post.media.length
    ? ` [${post.media
        .map((item) => {
          const what = shown(item);
          return what ? `${item.kind}: ${what}` : item.kind;
        })
        .join('; ')}]`
    : '';
  const link = post.card ? ` [link: ${post.card.title} (${post.card.domain})]` : '';
  const article = post.article
    ? ` [article "${post.article.title}": ${post.article.body.slice(0, 700)}]`
    : '';
  const poll = post.poll ? ` [poll: ${post.poll.options.map(({ label }) => label).join(' / ')}]` : '';
  const { likes, views } = finalMetrics(post);
  const numbers = options.numbers ? ` (${likes} likes, ${views} views)` : '';
  return `@${author?.handle ?? 'unknown'}${author?.isPlayer ? ' (the player)' : ''}: ${readable(post.text.slice(0, options.limit ?? 600))}${media}${link}${article}${poll}${numbers}`;
}

export function describeAge(ms: Ms): string {
  if (ms < HOUR) return `${Math.max(1, Math.round(ms / MINUTE))} minutes`;
  if (ms < 2 * DAY) return `${Math.round(ms / HOUR)} hours`;
  return `${Math.round(ms / DAY)} days`;
}

/** How many people read the place a reply is posted in. Real posts do not always say, but likes do. */
export function readersOf(post: StoredPost): number {
  const { views, likes } = finalMetrics(post);
  return Math.max(views, likes * 45);
}

/** What else was said in the same conversation: neither above a post nor below it. */
export function besides(post: StoredPost): StoredPost[] {
  const { byId } = posts.get();
  return (postIndex().threads.get(post.rootId) ?? [])
    .map((id) => byId[id])
    .filter(
      (one) =>
        one.id !== post.id &&
        one.status === 'live' &&
        !ancestorsOf(one).some(({ id }) => id === post.id) &&
        !ancestorsOf(post).includes(one)
    )
    .sort((a, b) => a.createdAt - b.createdAt);
}

/** The posts above one, root first. */
export function ancestorsOf(post: XPost, limit = 12): StoredPost[] {
  const chain: StoredPost[] = [];
  let next = storedPost(post.replyToId);
  while (next && chain.length < limit && !chain.includes(next)) {
    chain.unshift(next);
    next = storedPost(next.replyToId);
  }
  return chain;
}
