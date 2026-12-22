/** Deterministic randomness: the same seed always gives the same person, outage or price wiggle. */
export interface Rng {
  /** [0, 1) */
  next(): number;
  int(min: number, max: number): number;
  float(min: number, max: number): number;
  chance(probability: number): boolean;
  pick<T>(items: readonly T[]): T;
  sample<T>(items: readonly T[], count: number): T[];
  weighted<T>(items: readonly { item: T; weight: number }[]): T;
  gauss(mean: number, sd: number): number;
  /** Heavy-tailed positive number, for follower counts, spend, virality. */
  pareto(min: number, alpha: number): number;
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: string | number): Rng {
  let state = typeof seed === 'number' ? seed >>> 0 : hash(seed);

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const self: Rng = {
    next,
    int: (min, max) => Math.floor(next() * (max - min + 1)) + min,
    float: (min, max) => next() * (max - min) + min,
    chance: (probability) => next() < probability,
    pick: (items) => items[Math.floor(next() * items.length)],
    sample(items, count) {
      const pool = [...items];
      const out = [];
      while (out.length < count && pool.length) out.push(pool.splice(Math.floor(next() * pool.length), 1)[0]);
      return out;
    },
    weighted(items) {
      const total = items.reduce((sum, { weight }) => sum + weight, 0);
      let roll = next() * total;
      for (const { item, weight } of items) if ((roll -= weight) <= 0) return item;
      return items[items.length - 1].item;
    },
    gauss(mean, sd) {
      const u = 1 - next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
    },
    pareto: (min, alpha) => min / Math.pow(1 - next(), 1 / alpha)
  };

  return self;
}

/** Fresh, non-reproducible stream for things that should differ every time. */
export const chaos = rng(typeof crypto === 'undefined' ? 1 : crypto.getRandomValues(new Uint32Array(1))[0]);

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
