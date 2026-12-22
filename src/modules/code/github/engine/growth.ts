import { DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';

/**
 * Stars, forks and visitors as closed formulas of time: nothing ticks, and a month away costs nothing. Each is a sum of
 * waves (attention that comes and fades) and tails (people who keep finding it). They only rise.
 */
export type Counter = 'stars' | 'forks' | 'views' | 'clones';
export interface Wave {
  at: Ms;
  amount: number;
  /** After this long 63% have come. */
  tau: Ms;
}
export interface Tail {
  from: Ms;
  until?: Ms;
  perDay: number;
}
export interface Flow {
  waves: Wave[];
  tails: Tail[];
}
export type Growth = { seed: string } & Record<Counter, Flow>;

const COUNTERS: Counter[] = ['stars', 'forks', 'views', 'clones'];
const empty = (): Flow => ({ waves: [], tails: [] });
export const newGrowth = (seed: string): Growth => ({
  seed,
  stars: empty(),
  forks: empty(),
  views: empty(),
  clones: empty()
});

const came = ({ at, amount, tau }: Wave, now: Ms): number =>
  now > at ? amount * (1 - Math.exp(-(now - at) / tau)) : 0;

/** Good and bad days: attention runs unevenly, but never backwards. */
function uneven(seed: string, now: Ms): Ms {
  const day = Math.floor(now / DAY);
  const start = (d: number): number => (d + rng(`${seed}:${d}`).float(0, 0.55)) * DAY;
  const [from, to] = [start(day), start(day + 1)];
  return from + ((now - day * DAY) / DAY) * (to - from);
}

export function totalAt(growth: Growth, counter: Counter, now: Ms): number {
  const { waves, tails } = growth[counter];
  const steady = tails.reduce((sum, { from, until, perDay }) => {
    const end = Math.min(now, until ?? now);
    return end > from ? sum + (perDay * (uneven(growth.seed, end) - uneven(growth.seed, from))) / DAY : sum;
  }, 0);
  return Math.floor(waves.reduce((sum, wave) => sum + came(wave, now), 0) + steady);
}
export const gained = (growth: Growth, counter: Counter, since: Ms, now: Ms): number =>
  totalAt(growth, counter, now) - totalAt(growth, counter, since);

/** Waves that have run out become one, so a popular repo does not carry every star it ever got. */
function fold(waves: Wave[], now: Ms): Wave[] {
  if (waves.length <= 50) return waves;
  const over = (wave: Wave): boolean => now - wave.at > 12 * DAY + 12 * wave.tau;
  const done = waves.filter(over);
  if (done.length < 2) return waves;
  const amount = done.reduce((sum, wave) => sum + wave.amount, 0);
  return [
    { at: Math.max(...done.map(({ at }) => at)), amount, tau: 1 },
    ...waves.filter((wave) => !over(wave))
  ];
}

export const addWave = (growth: Growth, counter: Counter, wave: Wave): Growth => ({
  ...growth,
  [counter]: { ...growth[counter], waves: fold([...growth[counter].waves, wave], wave.at) }
});

/** From now on this many a day. What came before stays counted as it was. */
export function setTail(growth: Growth, counter: Counter, perDay: number, now: Ms): Growth {
  const { waves, tails } = growth[counter];
  const closed = tails.map((tail) => (tail.until === undefined ? { ...tail, until: now } : tail));
  return { ...growth, [counter]: { waves, tails: [...closed, { from: now, perDay: Math.max(0, perDay) }] } };
}

/** Private, archived or gone: nobody new finds it, not even those who were on their way. */
export function stop(growth: Growth, now: Ms): Growth {
  const out = { ...growth };
  for (const counter of COUNTERS) {
    const { waves, tails } = growth[counter];
    out[counter] = {
      waves: waves.map((wave) => ({ at: Math.min(wave.at, now), amount: came(wave, now), tau: 1 })),
      tails: tails.map((tail) => (tail.until === undefined ? { ...tail, until: now } : tail))
    };
  }
  return out;
}

export interface Appeal {
  craft: number;
  interest: number;
  /** How many people already watch what this author does. 1 is a stranger. */
  reputation: number;
}

/** What comes by itself. A stranger's first repository gets some bots, a handful of visits and usually no star. */
export function audience({
  craft,
  interest,
  reputation
}: Appeal): Record<Counter, { first: number; perDay: number }> {
  const pull = clamp(interest, 0, 1) ** 2 * (0.3 + 0.7 * clamp(craft, 0, 1)) * clamp(reputation, 0.5, 500);
  return {
    views: { first: 6 + 160 * pull, perDay: 0.4 + 9 * pull },
    clones: { first: 3 + 14 * pull, perDay: 0.25 + 0.9 * pull },
    stars: { first: 5 * pull, perDay: 0.12 * pull },
    forks: { first: 0.45 * pull, perDay: 0.012 * pull }
  };
}

/** The first days in public. */
export function launch(growth: Growth, appeal: Appeal, now: Ms): Growth {
  const expected = audience(appeal);
  let next = growth;
  for (const counter of COUNTERS) {
    const { first, perDay } = expected[counter];
    next = addWave(next, counter, { at: now + HOUR, amount: first, tau: 2.2 * DAY });
    next = setTail(next, counter, perDay, now);
  }
  return next;
}

/** Somebody with this many eyes on them pointed at it. */
export function buzz(
  growth: Growth,
  input: { eyes: number; interest: number; craft: number; now: Ms }
): Growth {
  const { eyes, interest, craft, now } = input;
  const visits = eyes * (0.004 + 0.026 * clamp(interest, 0, 1));
  const stars = visits * 0.11 * clamp(interest, 0, 1) * (0.4 + 0.6 * clamp(craft, 0, 1));
  let next = addWave(growth, 'views', { at: now, amount: visits, tau: 1.1 * DAY });
  next = addWave(next, 'stars', { at: now, amount: stars, tau: 1.3 * DAY });
  next = addWave(next, 'clones', { at: now, amount: visits * 0.03, tau: 1.6 * DAY });
  return addWave(next, 'forks', { at: now, amount: stars * 0.09, tau: 2.5 * DAY });
}

/** Visitors and clones day by day, for Insights > Traffic. */
export const daily = (growth: Growth, counter: Counter, days: number, now: Ms): { at: Ms; count: number }[] =>
  Array.from({ length: days }, (_, i) => {
    const end = Math.floor(now / DAY) * DAY - (days - 2 - i) * DAY;
    const from = end - DAY;
    return { at: from, count: Math.max(0, gained(growth, counter, from, Math.min(end, now))) };
  });
