import { DAY } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import type { Cents, Ms } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';
import type { Push, Verdict } from './types';

/** Share of an audience that opens the page, and how fast interest fades. */
const PULL: Record<Push['kind'], { rate: number; tau: Ms }> = {
  published: { rate: 1, tau: 5 * DAY },
  friends: { rate: 0.3, tau: 0.7 * DAY },
  x: { rate: 0.012, tau: 0.8 * DAY },
  update: { rate: 0.22, tau: 1.2 * DAY },
  post: { rate: 0.012, tau: DAY }
};

const share = (from: Ms, tau: Ms, at: Ms): number => (at <= from ? 0 : 1 - Math.exp(-(at - from) / tau));

/** People who opened the page between two moments. Splitting the time in two gives the same sum. */
export const visitorsBetween = (pushes: Push[], from: Ms, to: Ms): number =>
  pushes.reduce((sum, { at, kind, audience }) => {
    const { rate, tau } = PULL[kind];
    return sum + audience * rate * (share(at, tau, to) - share(at, tau, from));
  }, 0);

/**
 * How many of a hundred visitors give. A page people trust, for somebody who plainly needs it, gets about five; one that
 * smells gets nobody. Grows with trust, need, realism and appeal, falls with suspicion.
 */
export function donorShare(verdict: Omit<Verdict, 'why'>, progress = 0): number {
  const t = clamp(verdict.trust, 0, 1);
  const n = clamp(verdict.need, 0, 1);
  const r = clamp(verdict.realism, 0, 1);
  const a = clamp(verdict.appeal, 0, 1);
  const s = clamp(verdict.suspicion, 0, 1);
  // People like to join in, and lose interest once the goal is reached.
  const momentum = progress < 1 ? 0.85 + 0.4 * clamp(progress, 0, 1) : 0.45;
  return 0.075 * t ** 1.6 * n ** 1.3 * (0.35 + 0.65 * r) * (0.4 + 0.6 * a) * (1 - s) ** 2 * momentum;
}

const AMOUNTS = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 500, 1000];

/** What a stranger gives: mostly $10 to $50, now and then a lot more when it moves them. */
export function amountOf(r: Rng, need: number): Cents {
  const dollars = Math.exp(r.gauss(Math.log(22 + 14 * clamp(need, 0, 1)), 0.75));
  const nearest = AMOUNTS.reduce((best, value) =>
    Math.abs(Math.log(value / dollars)) < Math.abs(Math.log(best / dollars)) ? value : best
  );
  return nearest * 100;
}

/** A whole number with the right average. */
export const wholeOf = (r: Rng, expected: number): number =>
  Math.floor(expected) + (r.chance(expected - Math.floor(expected)) ? 1 : 0);
