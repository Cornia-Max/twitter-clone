import { clock, DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { chaos, clamp } from '@/kernel/rng';
import { replyTime } from '../pace';
import type { Ms } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';

/*
 * How fast news travels: as fast as it is big. One rule for everybody who waits for people to hear of something. A leak
 * at a company everybody knows is on X in a minute and at the big papers within the hour; a new footer on a small site
 * needs days or never gets around.
 */

/** Who hears of it. From the first eyes to the street, each later and less often than the one before. */
export type Ear =
  /** Whoever stands in front of it: visitors of the page, followers of the repository. */
  | 'here'
  | 'x'
  /** Servers and forums of the trade. */
  | 'trade'
  | 'hn'
  /** Whoever has something to win or to lose: partners, customers, investors, rivals. */
  | 'concerned'
  | 'tradePress'
  /** Readers who get to the comments under an article. */
  | 'readers'
  | 'press'
  | 'street';

/** For news as big as it gets among people who follow a trade (0.6), and the smallest that still gets there at all. */
const EARS: Record<Ear, { at: Ms; least: number; most: Ms }> = {
  here: { at: 40 * SECOND, least: 0, most: 3 * MINUTE },
  x: { at: 50 * SECOND, least: 0, most: 6 * HOUR },
  trade: { at: 6 * MINUTE, least: 0.12, most: DAY },
  hn: { at: 7 * MINUTE, least: 0.04, most: 14 * HOUR },
  concerned: { at: 12 * MINUTE, least: 0, most: 30 * HOUR },
  tradePress: { at: 9 * MINUTE, least: 0.03, most: 12 * HOUR },
  readers: { at: 5 * MINUTE, least: 0, most: 8 * HOUR },
  press: { at: 35 * MINUTE, least: 0.25, most: 2 * DAY },
  street: { at: 4 * HOUR, least: 0.3, most: 4 * DAY }
};

/** The usual time until somebody of that kind has heard of something this big, or null when they never do. */
export function usually(size: number, ear: Ear): Ms | null {
  const { at, least, most } = EARS[ear];
  if (size < least) return null;
  return clamp(at * (0.6 / clamp(size, 0.02, 1)) ** 1.5, at * 0.6, most);
}

/** The player may have chosen that nobody keeps them waiting. The order in which people come round to it stays. */
export function paced(real: Ms, after: Ms | null = replyTime()): Ms {
  return after === null ? real : Math.min(real, Math.max(15 * SECOND, after) + real * 0.12);
}

/** When this one hears of it, counted from the moment it happened. */
export function travels(size: number, ear: Ear, random: Rng = chaos): Ms | null {
  const usual = usually(size, ear);
  return usual === null ? null : paced(usual * random.float(0.6, 1.5));
}

/** Whether news of that size can have got to somebody of that kind by now. `luck` 0..1 is who hears early or late. */
export const heardBy = (
  size: number,
  ear: Ear,
  happenedAt: Ms,
  luck = 0.5,
  now: Ms = clock.now()
): boolean => {
  const usual = usually(size, ear);
  return usual !== null && now - happenedAt >= usual * (0.6 + 0.9 * luck);
};
