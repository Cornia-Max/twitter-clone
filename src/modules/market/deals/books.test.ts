import { describe, expect, it } from 'vitest';
import { booksOf } from './books';
import type { Listing } from './listings';

const listing = (revenueCents: number, real: number): Listing =>
  ({
    id: 'lst_1',
    growth: 0.03,
    revenueCents,
    postedAt: Date.UTC(2026, 11, 22),
    truth: {
      revenueCents: Math.round(revenueCents * real),
      profitCents: 0,
      problems: [],
      honesty: 0,
      floorCents: 0
    }
  }) as unknown as Listing;
const total = (months: number[]): number => months.reduce((a, b) => a + b, 0);

describe('books of a small company', () => {
  it.each([1, 0.8, 0.2])('adds up to what is claimed and to what is there (%s)', (real) => {
    const months = booksOf(listing(9_600_000, real));
    expect(months).toHaveLength(12);
    expect(total(months.map((m) => m.statedCents)) / 9_600_000).toBeCloseTo(1, 4);
    expect(total(months.map((m) => m.receivedCents)) / (9_600_000 * real)).toBeCloseTo(1, 4);
    expect(new Date(months[11].at).getUTCMonth()).toBe(10);
  });
  it('shows an empty year for a company without revenue', () => {
    expect(booksOf(listing(0, 1)).every((m) => m.statedCents === 0 && m.receivedCents === 0)).toBe(true);
  });
});
