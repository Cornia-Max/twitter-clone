import { DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { persona } from '@/world/personas';
import type { Cents, Ms } from '@/contracts/common';
import type { Cause, Donation } from './types';

/** Amounts people type or tap, in dollars. */
const USUAL = [5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 120, 150, 200, 250, 300, 400, 500, 750, 1000];
const usual = (dollars: number): number =>
  dollars > 1250
    ? Math.round(dollars / 500) * 500
    : USUAL.reduce((best, one) => (Math.abs(one - dollars) < Math.abs(best - dollars) ? one : best));
const MAX_DONORS = 4000;

/** Running totals of what the donors of a fundraiser give, in the order they come. */
const totals = new Map<string, Cents[]>();
function totalsOf(cause: Cause): Cents[] {
  const count = Math.min(cause.donors, MAX_DONORS);
  const key = `${cause.id}:${count}:${cause.typicalCents}`;
  let list = totals.get(key);
  if (!list) {
    const r = rng(`amounts:${cause.id}`);
    let sum = 0;
    list = Array.from({ length: count }, () => {
      // Most give a little, a few give a lot: a log-normal spread around the typical amount.
      const dollars = (cause.typicalCents / 100) * Math.min(30, Math.exp(r.gauss(-0.4, 0.9)));
      return (sum += (r.chance(0.04) ? Math.max(5, Math.round(dollars)) : usual(dollars)) * 100);
    });
    totals.set(key, list);
  }
  return list;
}

/** People who have given by a moment: fast at first, then ever slower. Never falls. */
export const givenBy = (cause: Cause, at: Ms): number =>
  at <= cause.createdAt
    ? 0
    : Math.floor(Math.min(cause.donors, MAX_DONORS) * (1 - Math.exp(-(at - cause.createdAt) / cause.tau)));

export const raisedBy = (cause: Cause, at: Ms): Cents => totalsOf(cause)[givenBy(cause, at) - 1] ?? 0;

const timeOf = (cause: Cause, index: number): Ms =>
  cause.createdAt - cause.tau * Math.log(1 - (index + 1) / (Math.min(cause.donors, MAX_DONORS) + 0.001));

/** The newest `most` donations, or those from `skip` on. */
export function donationsOf(cause: Cause, at: Ms, most: number, skip = 0): Donation[] {
  const given = givenBy(cause, at);
  const sums = totalsOf(cause);
  const words = cause.detail?.words ?? [];
  const list: Donation[] = [];
  for (let index = given - 1 - skip; index >= 0 && list.length < most; index--) list.push(rowOf(index));
  return list;

  function rowOf(index: number): Donation {
    const seed = `${cause.id}:${index}`;
    const spoken = words.findIndex((_, i) => wordIndex(cause, i) === index);
    return {
      id: seed,
      at: Math.round(timeOf(cause, index)),
      cents: sums[index] - (sums[index - 1] ?? 0),
      name: spoken < 0 && hash(seed) % 100 < 27 ? null : persona(`donor:${seed}`).name,
      ...(spoken >= 0 && { comment: words[spoken] })
    };
  }
}

/** Which donor said the i-th word of support: somebody among those who had given when the page was opened. */
const wordIndex = (cause: Cause, i: number): number => {
  const then = Math.max(1, givenBy(cause, cause.detail?.at ?? cause.createdAt + DAY));
  return Math.max(0, then - 1 - i * Math.max(1, Math.floor(then / 9)));
};

/** Words of support, newest first. */
export const spokenOf = (cause: Cause, at: Ms): Donation[] => {
  const given = givenBy(cause, at);
  const seen = new Set<number>();
  return (cause.detail?.words ?? []).flatMap((_, i) => {
    const index = wordIndex(cause, i);
    if (index >= given || seen.has(index)) return [];
    seen.add(index);
    return donationsOf(cause, at, 1, given - 1 - index);
  });
};

/** The biggest donations so far, biggest first. */
export function topOf(cause: Cause, at: Ms, most: number): Donation[] {
  const sums = totalsOf(cause);
  const given = givenBy(cause, at);
  return Array.from({ length: given }, (_, index) => ({ index, cents: sums[index] - (sums[index - 1] ?? 0) }))
    .sort((a, b) => b.cents - a.cents || b.index - a.index)
    .slice(0, most)
    .flatMap(({ index }) => donationsOf(cause, at, 1, given - 1 - index));
}
