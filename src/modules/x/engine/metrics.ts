import { HOUR, MINUTE } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';
import type { FollowerWave, MetricKey, Metrics, StoredPost, Wave } from './types';

export const METRIC_KEYS: MetricKey[] = ['likes', 'reposts', 'replies', 'quotes', 'bookmarks', 'views'];
export const noMetrics = (): Metrics => ({
  likes: 0,
  reposts: 0,
  replies: 0,
  quotes: 0,
  bookmarks: 0,
  views: 0
});

/** Share of a wave that has arrived: 0 before it starts, approaching 1. */
export const progress = (start: Ms, tau: Ms, now: Ms): number =>
  now <= start ? 0 : tau <= 0 ? 1 : 1 - Math.exp(-(now - start) / tau);

/** Numbers of a post at a moment in time. Pure: two hours with the tab closed are two hours. */
export function metricsAt(settled: Metrics, waves: Wave[] | undefined, now: Ms): Metrics {
  if (!waves?.length) return settled;
  const total = { ...settled };
  for (const wave of waves) {
    const share = progress(wave.at, wave.tau, now);
    if (share > 0) for (const key of METRIC_KEYS) total[key] += wave[key] * share;
  }
  for (const key of METRIC_KEYS) total[key] = Math.round(total[key]);
  // Nobody can like what they have not seen.
  total.views = Math.max(total.views, total.likes + total.reposts + total.replies);
  return total;
}

/** The part of all the attention a post on X ever gets that it has had after so long. */
const lived = (age: Ms): number => 1 - Math.exp(-((Math.max(MINUTE, age) / (6 * HOUR)) ** 0.6));

/**
 * The numbers of a real post between two readings. They go on the way such numbers do, a little slower than usual, so
 * that the next reading is not lower, and not for longer than a few hours.
 */
export function movedOn(read: Metrics, createdAt: Ms, readAt: Ms | undefined, now: Ms): Metrics {
  if (!readAt || now <= readAt) return read;
  const until = Math.min(now, readAt + 6 * HOUR);
  const more = 0.6 * (lived(until - createdAt) / lived(readAt - createdAt) - 1);
  if (more < 0.0005) return read;
  const total = { ...read };
  for (const key of METRIC_KEYS) total[key] = Math.floor(read[key] * (1 + more));
  return total;
}

/** Where the numbers end up when nothing else happens. */
export const finalMetrics = (post: Pick<StoredPost, 'metrics' | 'waves'>): Metrics =>
  metricsAt(post.metrics, post.waves, Number.POSITIVE_INFINITY);

const DONE = 9;
export const stillGrowing = (waves: Wave[] | undefined, now: Ms): boolean =>
  !!waves?.some(({ at, tau }) => now < at + DONE * tau);

/** Up to here everybody who answers can be read. A crowd beyond that is written further when somebody scrolls there. */
export const READABLE = 60;
/** What the number under the player's own post counts beyond those who can be read. */
export const crowdBeyond = (answers: number): number => (answers > READABLE ? answers : 0);

/** Moves waves that have run their course into the settled numbers, so a post never carries a long tail of them. */
export function settleWaves(settled: Metrics, waves: Wave[], now: Ms): { metrics: Metrics; waves: Wave[] } {
  const metrics = { ...settled };
  const alive: Wave[] = [];
  for (const wave of waves)
    if (now < wave.at + DONE * wave.tau) alive.push(wave);
    else for (const key of METRIC_KEYS) metrics[key] += Math.round(wave[key]);
  return { metrics, waves: alive };
}

export function addWave(post: StoredPost, wave: Partial<Metrics> & { at: Ms; tau: Ms }, now: Ms): void {
  const { metrics, waves } = settleWaves(post.metrics, post.waves ?? [], now);
  post.metrics = metrics;
  post.waves = [...waves, { ...noMetrics(), ...wave }];
}

/** Views a post received between two moments; what ad and creator revenue is computed from. */
export const viewsBetween = (post: Pick<StoredPost, 'metrics' | 'waves'>, from: Ms, to: Ms): number =>
  Math.max(
    0,
    metricsAt(post.metrics, post.waves, to).views - metricsAt(post.metrics, post.waves, from).views
  );

export const followersAt = (settled: number, waves: FollowerWave[] | undefined, now: Ms): number =>
  Math.max(
    0,
    Math.round(
      settled + (waves ?? []).reduce((sum, { at, tau, amount }) => sum + amount * progress(at, tau, now), 0)
    )
  );

export function settleFollowers(
  settled: number,
  waves: FollowerWave[],
  now: Ms
): { followers: number; growth: FollowerWave[] } {
  let followers = settled;
  const growth: FollowerWave[] = [];
  for (const wave of waves)
    if (now < wave.at + DONE * wave.tau) growth.push(wave);
    else followers += Math.round(wave.amount);
  return { followers: Math.max(0, followers), growth };
}

/** The moment a share of the wave has arrived; used to time the notifications that go with it. */
export const arrivalOf = (share: number, start: Ms, tau: Ms): Ms =>
  start + Math.max(MINUTE / 6, -Math.log(1 - Math.min(0.999, share)) * tau);
