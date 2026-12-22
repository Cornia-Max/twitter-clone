import { DAY, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';

/* Who looks at a page twice, and when, follows from how many know it and from how much hangs on it. */

/** Somebody compares what a page says with what it said, so often a day. */
export const looksPerDay = (audience: number, stakes: number): number =>
  Math.min(400, Math.max(0, audience) / 2500) ** 0.8 * (0.15 + 1.7 * Math.min(1, Math.max(0, stakes)));

/** After this long the old version is forgotten. */
const FORGOTTEN: Ms = 45 * DAY;

/** How long until the first one notices, or null when nobody does. */
export function noticedAfter(perDay: number, random: Rng = chaos): Ms | null {
  if (perDay <= 0) return null;
  const wait = (-Math.log(1 - Math.min(0.999, random.next())) / perDay) * DAY;
  return wait > FORGOTTEN ? null : Math.max(6 * MINUTE, wait);
}

/** Who finds a door locked says so at once: people try a site far more often than they read its small print. */
export const triedPerDay = (audience: number): number => (Math.max(0, audience) / 40) ** 0.75;

/** How many people a round is about, at most. */
export const roundSize = (audience: number): number =>
  audience < 60 ? 1 : audience < 1500 ? 2 : audience < 40_000 ? 4 : 6;

/** The most a story about somebody can weigh, however loud the few are who know them. */
export const mostNews = (audience: number): number =>
  audience < 60 ? 0.05 : audience < 1500 ? 0.12 : audience < 40_000 ? 0.3 : audience < 400_000 ? 0.5 : 0.85;
