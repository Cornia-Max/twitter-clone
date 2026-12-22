import { describe, expect, it } from 'vitest';
import { costOf, gainCents, isLongTerm, sellFrom, sharesIn, split, taxYear } from './lots';
import type { Gain, Lot } from './lots';

const lot = (id: string, shares: number, costCents: number, at = 0, symbol = 'A'): Lot => ({
  id,
  symbol,
  at,
  shares,
  costCents
});
const YEAR = 366 * 24 * 3_600_000;

describe('tax lots', () => {
  it('sells the oldest first and loses no cent', () => {
    const lots = [lot('2', 3, 1000, 5), lot('1', 3, 100, 1), lot('x', 9, 9, 0, 'B')];
    const { lots: left, gains } = sellFrom(lots, { symbol: 'A', shares: 4, cents: 777, at: 9 });
    expect(gains.map(({ shares, costCents }) => [shares, costCents])).toEqual([
      [3, 100],
      [1, 333]
    ]);
    expect(gains.reduce((sum, g) => sum + g.proceedsCents, 0)).toBe(777);
    expect(sharesIn(left, 'A')).toBe(2);
    expect(costOf(left, 'A') + gains.reduce((sum, g) => sum + g.costCents, 0)).toBe(1100);
    expect(sharesIn(left, 'B')).toBe(9);
  });

  it('closes fractional positions completely', () => {
    const { lots } = sellFrom([lot('1', 0.707106, 10_000)], {
      symbol: 'A',
      shares: 0.707106,
      cents: 1,
      at: 1
    });
    expect(lots).toEqual([]);
  });

  it('splits shares, not cost', () => {
    const after = split([lot('1', 2, 500, 1), lot('2', 2, 500, 9)], 'A', 10, 5);
    expect(sharesIn(after, 'A')).toBe(22);
    expect(costOf(after, 'A')).toBe(1000);
  });
});

describe('taxes', () => {
  const gain = (cents: number, long = false, soldAt = Date.UTC(2027, 4, 1)): Gain => ({
    symbol: 'A',
    boughtAt: soldAt - (long ? YEAR : 1000),
    soldAt,
    shares: 1,
    proceedsCents: 100_000 + cents,
    costCents: 100_000
  });

  it('tells short from long', () => {
    expect(isLongTerm(gain(1, true))).toBe(true);
    expect(isLongTerm(gain(1))).toBe(false);
    expect(gainCents(gain(5))).toBe(5);
  });

  it('counts a year, nets losses and taxes dividends', () => {
    const year = taxYear(
      2027,
      [gain(100_000), gain(50_000, true), gain(-30_000), gain(9_999_999, false, Date.UTC(2026, 4, 1))],
      [{ payAt: Date.UTC(2027, 5, 1), cents: 10_000 }]
    );
    expect(year.shortCents).toBe(70_000);
    expect(year.longCents).toBe(50_000);
    expect(year.estimateCents).toBe(Math.round(70_000 * 0.24 + 60_000 * 0.15));
  });

  it('owes nothing after a losing year', () => {
    expect(taxYear(2027, [gain(-80_000), gain(20_000, true)], []).estimateCents).toBe(0);
  });
});
