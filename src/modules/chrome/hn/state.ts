import { clock, DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import type { Id, Ms } from '@/contracts/common';

export interface HnComment {
  id: Id;
  /** Seed of an invented person; absent for the player. */
  seed?: string;
  by: string;
  text: string;
  at: Ms;
  parentId?: Id;
}

/** A thread that exists only in this world. */
export interface HnThread {
  id: Id;
  title: string;
  /** Empty for a text post. */
  url: string;
  text?: string;
  by: string;
  /** Submitted by the player. */
  mine?: boolean;
  at: Ms;
  /** 0..1, decides how far it gets. */
  appeal: number;
  /** For the model: what is known about the subject. */
  facts: string;
  comments: HnComment[];
  /** Rounds of comments written so far. */
  rounds: number;
}

export const hn = createSlice(
  'chrome_hn',
  () => ({
    /** Newest first. */
    threads: [] as HnThread[],
    /** Story ids, real ones and those of this world, the player voted for, commented on or hid. */
    upvoted: {} as Record<string, Ms>,
    hidden: [] as string[]
  }),
  {
    compact: (s) => ({
      ...s,
      threads: s.threads.slice(0, 120),
      hidden: s.hidden.slice(-300),
      upvoted: Object.fromEntries(Object.entries(s.upvoted).slice(-400))
    })
  }
);

/** Where a thread ends up. Nine out of ten submissions die on the new page with one to four points. */
export function finalPoints(thread: Pick<HnThread, 'id' | 'appeal'>): number {
  const r = rng(`hn:${thread.id}`);
  const lifts = r.next() < 0.06 + thread.appeal * 1.1;
  if (!lifts) return r.int(1, 4);
  return Math.round(clamp(12 + r.pareto(8, 1.25) * (1 + thread.appeal * 9), 12, 2400));
}

export function pointsAt(thread: Pick<HnThread, 'id' | 'appeal' | 'at'>, now: Ms = clock.now()): number {
  const end = finalPoints(thread);
  const age = Math.max(0, now - thread.at);
  // Half of the votes arrive in the first four hours on the front page.
  return Math.max(1, Math.round(1 + (end - 1) * (1 - Math.exp(-age / (end > 5 ? 6 * HOUR : 2 * HOUR)))));
}

/** The front page formula everybody knows. */
export const rankOf = (points: number, ageMs: Ms): number => (points - 1) ** 0.8 / (ageMs / HOUR + 2) ** 1.8;

export function placed<T extends { points: number; at: Ms }>(real: T[], ours: T[], now: Ms): T[] {
  const list = real.map((item, i) => ({ item, key: i }));
  for (const item of ours) {
    if (item.points < 8 || now - item.at > 2 * DAY) continue;
    const score = rankOf(item.points, now - item.at);
    // Before the first real story that is doing clearly worse.
    const at = real.findIndex((other) => rankOf(other.points, now - other.at) < score);
    if (at >= 0) list.push({ item, key: at - 0.5 });
  }
  return list.sort((a, b) => a.key - b.key).map(({ item }) => item);
}
