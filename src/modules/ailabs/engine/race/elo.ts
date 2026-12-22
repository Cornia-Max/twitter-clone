import { hash, rng } from '@/kernel/rng';
import { DAY } from '@/kernel/clock';
import type { ArenaBoard } from '@/contracts/mirror';
import type { Ms } from '@/contracts/common';

/** Chance that A is preferred over B. 400 points are a factor of ten. */
export const expected = (a: number, b: number): number => 1 / (1 + 10 ** ((b - a) / 400));

/** What one more blind vote does to a rating that rests on `votes` of them. `result`: 1 won, 0.5 tie, 0 lost. */
export const afterVote = (rating: number, rival: number, result: 0 | 0.5 | 1, votes: number): number => {
  const chance = expected(rating, rival);
  // One Newton step of the Bradley-Terry fit, never larger than the K of a classic Elo.
  const step = 400 / Math.LN10 / (Math.max(1, votes) * Math.max(0.05, chance * (1 - chance)));
  return rating + Math.min(32, step) * (result - chance);
};

/** Half the width of the 95 % interval. The published lists follow it closely: 5,000 votes ±10, 45,000 votes ±4. */
export const margin = (votes: number): number => 0.6 + 720 / Math.sqrt(Math.max(1, votes));

/** Votes a day that new models of the published list have been getting. */
export function votesPerDay(board: ArenaBoard | null, releasedAt: (name: string) => Ms | undefined): number {
  const rates = (board?.rows ?? [])
    .flatMap((row) => {
      const since = releasedAt(row.name);
      const days = since ? ((board?.publishedAt ?? 0) - since) / DAY : 0;
      return days > 5 && days < 120 ? [row.votes / days] : [];
    })
    .sort((a, b) => a - b);
  return rates.length ? rates[Math.floor(rates.length / 2)] : 400;
}

/** Votes collected since the model went live: curiosity at first, a steady trickle later. Closed form. */
export const votesAfter = (days: number, perDay: number): number =>
  days <= 0 ? 0 : Math.round(perDay * (days + 9 * (1 - Math.exp(-days / 6))));

/**
 * The rating a list shows for a model of known strength after so many votes. The sampling error is that of the interval,
 * drawn once per doubling and blended, so that the number wanders and settles instead of jumping at every look.
 */
export function measured(
  strength: number,
  votes: number,
  seed: string
): { rating: number; low: number; high: number } {
  const half = margin(votes);
  const step = Math.log2(Math.max(1, votes));
  const at = Math.floor(step);
  const drawn = (index: number): number =>
    Math.max(-2.2, Math.min(2.2, rng(hash(`${seed}:${index}`)).gauss(0, 1)));
  const share = step - at;
  const error = (drawn(at) * (1 - share) + drawn(at + 1) * share) * (half / 1.96);
  const rating = strength + error;
  return { rating: Math.round(rating), low: Math.round(rating - half), high: Math.round(rating + half) };
}

/** Rating as a function of the capability index, fitted on models that have both. */
export function ratingLine(points: { index: number; rating: number }[]): (index: number) => number {
  // The top of the field is what new releases are compared with; old models would bend the line.
  const top = [...points].sort((a, b) => b.index - a.index).slice(0, 60);
  if (top.length < 8) return (index) => 1500 + (index - 165) * 4;
  const x = top.reduce((sum, p) => sum + p.index, 0) / top.length;
  const y = top.reduce((sum, p) => sum + p.rating, 0) / top.length;
  const variance = top.reduce((sum, p) => sum + (p.index - x) ** 2, 0);
  const slope = Math.max(
    0.8,
    top.reduce((sum, p) => sum + (p.index - x) * (p.rating - y), 0) / (variance || 1)
  );
  return (index) => y + slope * (index - x);
}
