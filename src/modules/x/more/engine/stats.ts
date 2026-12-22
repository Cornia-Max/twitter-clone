import { clock, DAY } from '@/kernel/clock';
import { accountById, metricsAt, myId, postsBy } from '../../engine';
import { progress } from '../../engine/metrics';
import { accounts, relationsOf } from '../../engine/state';
import type { Metrics, StoredAccount, StoredPost, Topic } from '../../engine';
import type { Id, Ms } from '@/contracts/common';

export interface Bucket {
  from: Ms;
  to: Ms;
  metrics: Metrics;
  follows: number;
  unfollows: number;
}
export interface Totals extends Metrics {
  /** Likes, replies, reposts, quotes and bookmarks. */
  engagements: number;
  follows: number;
  unfollows: number;
}

export const engagementsOf = (m: Metrics): number => m.likes + m.replies + m.reposts + m.quotes + m.bookmarks;
/** 0..1 */
export const engagementRate = (m: Metrics): number => (m.views ? engagementsOf(m) / m.views : 0);

const KEYS = ['likes', 'reposts', 'replies', 'quotes', 'bookmarks', 'views'] as const;

/** What one post gained between two moments, from the same curves its public numbers follow. */
export function gained(post: StoredPost, from: Ms, to: Ms): Metrics {
  const a = metricsAt(post.metrics, post.waves, from);
  const b = metricsAt(post.metrics, post.waves, to);
  // Before it existed a post had nothing; settled numbers carry no date, so they count from its first day.
  const born = post.createdAt >= from;
  const over = post.createdAt >= to;
  const out = { ...b };
  for (const key of KEYS) out[key] = over ? 0 : Math.max(0, b[key] - (born ? 0 : a[key]));
  return out;
}

/** Followers won and lost: named people by the moment they came, the nameless rest by its waves. */
export function followerMoves(
  account: StoredAccount,
  from: Ms,
  to: Ms
): { follows: number; unfollows: number } {
  const named = Object.values(relationsOf(account.id).followers).filter((at) => at >= from && at < to).length;
  let follows = named;
  let unfollows = 0;
  for (const { at, tau, amount } of accounts.get().byId[account.id]?.growth ?? []) {
    const part = amount * (progress(at, tau, to) - progress(at, tau, from));
    if (part > 0) follows += part;
    else unfollows -= part;
  }
  return { follows: Math.round(follows), unfollows: Math.round(unfollows) };
}

const own = (accountId: Id, now: Ms): StoredPost[] => postsBy(accountId, now).filter((p) => !p.repostOfId);

export function seriesOf(accountId: Id, days: number, now = clock.now()): Bucket[] {
  const account = accountById(accountId);
  if (!account) return [];
  const list = own(accountId, now);
  const today = new Date(now).setHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => {
    const from = new Date(today).setDate(new Date(today).getDate() - (days - 1 - i));
    const to = Math.min(now, new Date(from).setDate(new Date(from).getDate() + 1));
    const metrics = { likes: 0, reposts: 0, replies: 0, quotes: 0, bookmarks: 0, views: 0 };
    for (const post of list) {
      const part = gained(post, from, to);
      for (const key of KEYS) metrics[key] += part[key];
    }
    return { from, to, metrics, ...followerMoves(account, from, to) };
  });
}

export function totalsOf(buckets: Bucket[]): Totals {
  const sum: Totals = {
    likes: 0,
    reposts: 0,
    replies: 0,
    quotes: 0,
    bookmarks: 0,
    views: 0,
    engagements: 0,
    follows: 0,
    unfollows: 0
  };
  for (const { metrics, follows, unfollows } of buckets) {
    for (const key of KEYS) sum[key] += metrics[key];
    sum.follows += follows;
    sum.unfollows += unfollows;
  }
  sum.engagements = engagementsOf(sum);
  return sum;
}

/** Views of the account's posts in a stretch of time; what earning is computed from. Paid views do not count. */
export const organicViews = (accountId: Id, from: Ms, to: Ms): number =>
  own(accountId, to)
    .filter(({ promoted }) => !promoted)
    .reduce((sum, post) => sum + gained(post, from, to).views, 0);

/** Followers with a checkmark: the ones known by name, and the share this network has among the rest. */
const VERIFIED_SHARE = 0.12;
export function verifiedFollowers(accountId: Id): number {
  const account = accountById(accountId);
  const { byId } = accounts.get();
  const named = Object.keys(relationsOf(accountId).followers);
  const known = named.filter((id) => (byId[id]?.verified ?? 'none') !== 'none').length;
  return known + Math.round(Math.max(0, (account?.followers ?? 0) - named.length) * VERIFIED_SHARE);
}

export interface Audience {
  topics: { topic: Topic; people: number }[];
  places: { place: string; people: number }[];
  /** How many followers this is drawn from. */
  known: number;
}
/** Who follows, as far as X knows them: the followers with a name. */
export function audienceOf(accountId = myId()): Audience {
  const { byId } = accounts.get();
  const people = Object.keys(relationsOf(accountId).followers).flatMap((id) => (byId[id] ? [byId[id]] : []));
  const count = (values: (string | undefined)[]): [string, number][] => {
    const map = new Map<string, number>();
    for (const value of values) if (value) map.set(value, (map.get(value) ?? 0) + 1);
    return [...map].sort(([, a], [, b]) => b - a).slice(0, 5);
  };
  return {
    known: people.length,
    topics: count(people.map(({ topic }) => topic)).map(([topic, n]) => ({
      topic: topic as Topic,
      people: n
    })),
    places: count(people.map(({ location }) => location?.split(',').at(-1)?.trim())).map(([place, n]) => ({
      place,
      people: n
    }))
  };
}

export const RANGES = [
  { id: '7D', days: 7 },
  { id: '2W', days: 14 },
  { id: '4W', days: 28 },
  { id: '3M', days: 90 }
] as const;
export const lastMonths = (now = clock.now()): Ms => now - 90 * DAY;
