import { DAY, HOUR } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import type { Ms } from '@/contracts/common';

/**
 * Downloads and likes as closed formulas of time, so nothing has to tick and an absence of a month costs nothing. A flow
 * is a sum of waves (attention that comes and fades) and one tail (people who keep finding it). Both only ever rise.
 */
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
export interface Growth {
  seed: string;
  downloads: Flow;
  likes: Flow;
}

export const newGrowth = (seed: string): Growth => ({
  seed,
  downloads: { waves: [], tails: [] },
  likes: { waves: [], tails: [] }
});

const wavesUpTo = (flow: Flow, now: Ms): number =>
  flow.waves.reduce(
    (sum, { at, amount, tau }) => sum + (now > at ? amount * (1 - Math.exp(-(now - at) / tau)) : 0),
    0
  );
/** Good and bad days: time itself runs unevenly, but never backwards. */
function uneven(seed: string, now: Ms): Ms {
  const day = Math.floor(now / DAY);
  const at = (d: number): number => (d + rng(`${seed}:${d}`).float(0, 0.55)) * DAY;
  const [from, to] = [at(day), at(day + 1)];
  return from + ((now - day * DAY) / DAY) * (to - from);
}

const tailsUpTo = (flow: Flow, seed: string, now: Ms): number =>
  flow.tails.reduce((sum, { from, until, perDay }) => {
    const end = Math.min(now, until ?? now);
    return end > from ? sum + (perDay * (uneven(seed, end) - uneven(seed, from))) / DAY : sum;
  }, 0);

export type Counter = 'downloads' | 'likes';

export function totalAt(growth: Growth, counter: Counter, now: Ms): number {
  const flow = growth[counter];
  return Math.floor(wavesUpTo(flow, now) + tailsUpTo(flow, growth.seed, now));
}

export const gainedSince = (growth: Growth, counter: Counter, since: Ms, now: Ms): number =>
  totalAt(growth, counter, now) - totalAt(growth, counter, since);

/** What the Hub calls "Downloads last month". */
export const lastMonth = (growth: Growth, now: Ms): number =>
  gainedSince(growth, 'downloads', now - 30 * DAY, now);

export const dailySeries = (growth: Growth, counter: Counter, days: number, now: Ms): number[] =>
  Array.from({ length: days }, (_, i) =>
    gainedSince(growth, counter, now - (days - i) * DAY, now - (days - i - 1) * DAY)
  );

export const addWave = (growth: Growth, counter: Counter, wave: Wave): Growth => ({
  ...growth,
  [counter]: { ...growth[counter], waves: fold([...growth[counter].waves, wave], wave.at) }
});

/** Waves that have long run out become one, so a popular repo does not carry every like it ever got. */
function fold(waves: Wave[], now: Ms): Wave[] {
  if (waves.length <= 60) return waves;
  const over = (wave: Wave): boolean => now - wave.at > 12 * DAY + 12 * wave.tau;
  const done = waves.filter(over);
  if (done.length < 2) return waves;
  const sum = {
    at: Math.max(...done.map(({ at }) => at)),
    amount: done.reduce((n, w) => n + w.amount, 0),
    tau: 1
  };
  return [sum, ...waves.filter((wave) => !over(wave))];
}

/** From now on this many a day. What came before stays counted as it was. */
export function setTail(growth: Growth, counter: Counter, perDay: number, now: Ms): Growth {
  const flow = growth[counter];
  const tails = flow.tails.map((tail) => (tail.until === undefined ? { ...tail, until: now } : tail));
  return { ...growth, [counter]: { ...flow, tails: [...tails, { from: now, perDay: Math.max(0, perDay) }] } };
}

/** Private, deleted or disabled: nobody can get it any more, not even those on their way. */
export function stop(growth: Growth, now: Ms): Growth {
  const halt = (flow: Flow): Flow => ({
    waves: flow.waves.map((wave) =>
      wave.at >= now
        ? { ...wave, amount: 0 }
        : { ...wave, amount: wave.amount * (1 - Math.exp(-(now - wave.at) / wave.tau)), tau: 1 }
    ),
    tails: flow.tails.map((tail) => (tail.until === undefined ? { ...tail, until: now } : tail))
  });
  return { ...growth, downloads: halt(growth.downloads), likes: halt(growth.likes) };
}

export interface Appeal {
  /** How good the README is, 0..1. */
  card: number;
  /** Would anybody who knows the field care, 0..1. */
  interest: number;
  /** How many people already follow what this author does. 1 is a stranger. */
  reputation: number;
  /** How hard it is to try: billions of parameters. */
  billions?: number;
  hasFiles: boolean;
  type: 'model' | 'dataset' | 'space';
}

/** How many come by themselves. A stranger's first repo gets some mirror bots, a dozen curious people and no likes. */
export function audience(appeal: Appeal): {
  downloads: { launch: number; perDay: number };
  likes: { launch: number; perDay: number };
} {
  const { card, interest, hasFiles, type } = appeal;
  const reputation = clamp(appeal.reputation, 0.5, 500);
  const pull = clamp(interest, 0, 1) ** 2 * (0.35 + 0.65 * clamp(card, 0, 1));
  const size = appeal.billions ? clamp(1.15 - Math.log10(1 + appeal.billions) / 3, 0.35, 1.1) : 1;
  const bots = !hasFiles || type === 'space' ? 0 : 9;
  return {
    downloads: {
      launch: hasFiles ? bots + 70 * pull * reputation * size : 0,
      perDay: hasFiles && type !== 'space' ? 0.35 + 5 * pull * reputation * size : 0
    },
    likes: { launch: 3.2 * pull * reputation, perDay: 0.03 * pull * reputation }
  };
}

/** First public day of a repo. */
export function launch(growth: Growth, appeal: Appeal, now: Ms): Growth {
  const { downloads, likes } = audience(appeal);
  const bots = Math.min(9, downloads.launch);
  let next = growth;
  if (bots) next = addWave(next, 'downloads', { at: now, amount: bots, tau: 5 * HOUR });
  next = addWave(next, 'downloads', { at: now + HOUR, amount: downloads.launch - bots, tau: 2.2 * DAY });
  next = addWave(next, 'likes', { at: now + 2 * HOUR, amount: likes.launch, tau: 2.5 * DAY });
  next = setTail(next, 'downloads', downloads.perDay, now);
  return setTail(next, 'likes', likes.perDay, now);
}

/** Somebody with this many eyes on them pointed at the repo. */
export function buzz(growth: Growth, input: { eyes: number; interest: number; now: Ms }): Growth {
  const visits = input.eyes * (0.004 + 0.03 * clamp(input.interest, 0, 1) ** 2);
  const with_ = addWave(growth, 'downloads', { at: input.now, amount: visits * 0.5, tau: 1.4 * DAY });
  return addWave(with_, 'likes', { at: input.now, amount: visits * 0.06, tau: 1.2 * DAY });
}

/** Comparable with the real `trendingScore`, which is roughly the likes of the last seven days. */
export const trendingAt = (growth: Growth, now: Ms): number =>
  gainedSince(growth, 'likes', now - 7 * DAY, now);
