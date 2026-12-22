import { describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { cashAt, cashSeries, levelsAt, rebase, runwayMonths, statement, weightAt } from './business';
import type { Business, Effect, LedgerEntry } from '@/contracts/hq';

const start = Date.UTC(2026, 11, 1);
const at = (days: number): number => start + days * DAY;
const business: Business = {
  at: start,
  revenueCents: 1_000_000_00,
  customers: 20_000,
  growth: 0.04,
  growthFrom: start,
  headcount: 50,
  payrollCents: 500_000_00,
  variable: 0.3,
  fixedCents: 80_000_00,
  cashCents: 3_000_000_00,
  reputation: 0.6,
  mood: 0.6
};
const effect = (input: Partial<Effect>): Effect => ({
  id: 'e',
  at: at(10),
  on: 'revenue',
  by: 0.2,
  rampDays: 10,
  why: 'test',
  ...input
});

describe('business', () => {
  it('ramps an effect up and lets it fade', () => {
    const e = effect({ fadeDays: 20 });
    expect(weightAt(e, at(5))).toBe(0);
    expect(weightAt(e, at(15))).toBeCloseTo(0.5);
    expect(weightAt(e, at(20))).toBeCloseTo(1);
    expect(weightAt(e, at(40))).toBeCloseTo(0.5);
  });

  it('has the same money however often somebody looks', () => {
    const effects = [effect({}), effect({ on: 'growth', by: -0.03, fadeDays: 60 })];
    const often = cashSeries(
      business,
      effects,
      [],
      Array.from({ length: 401 }, (_, i) => at(i * 0.9))
    );
    expect(Math.abs(often.at(-1)! - cashAt(business, effects, [], at(360)))).toBeLessThanOrEqual(1);
  });

  it('books what was paid once, exactly', () => {
    const ledger: LedgerEntry[] = [{ id: 'l', at: at(3), cents: -40_000_00, what: 'x', kind: 'project' }];
    expect(cashAt(business, [], ledger, at(30)) - cashAt(business, [], [], at(30))).toBe(-40_000_00);
    expect(cashAt(business, [], ledger, at(2))).toBe(cashAt(business, [], [], at(2)));
  });

  it('adds up: the change in cash is the statement', () => {
    const effects = [effect({ on: 'spend', by: 90_000_00 }), effect({ on: 'people', by: -10, rampDays: 0 })];
    const s = statement(business, effects, at(7), at(97));
    const change = cashAt(business, effects, [], at(97)) - cashAt(business, effects, [], at(7));
    const net = s.revenueCents - s.variableCents - s.payrollCents - s.otherCents;
    expect(Math.abs(change - net)).toBeLessThanOrEqual(4);
  });

  it('grows with its reputation and settles down', () => {
    const loved = levelsAt({ ...business, reputation: 0.9 }, [], at(180)).revenue;
    const plain = levelsAt(business, [], at(180)).revenue;
    const hated = levelsAt({ ...business, reputation: 0.2 }, [], at(180)).revenue;
    expect(loved).toBeGreaterThan(plain);
    expect(hated).toBeLessThan(plain);
    const month = (from: number): number =>
      levelsAt(business, [], at(from + 30)).revenue / levelsAt(business, [], at(from)).revenue;
    expect(month(0)).toBeGreaterThan(month(700));
  });

  it('stays the same company when its books are opened again', () => {
    const effects = [
      effect({}),
      effect({ on: 'customers', by: -0.3, fadeDays: 40 }),
      effect({ on: 'growth', by: 0.02 }),
      effect({ on: 'reputation', by: -0.2, fadeDays: 30 }),
      effect({ on: 'mood', by: 0.1 }),
      effect({ on: 'spend', by: 20_000_00 }),
      effect({ on: 'people', by: 5, rampDays: 0 }),
      effect({ on: 'costs', by: 0.1 }),
      effect({ at: at(80), rampDays: 30, by: 0.5 })
    ];
    const ledger: LedgerEntry[] = [
      { id: 'a', at: at(20), cents: -1_000_00, what: 'a', kind: 'other' },
      { id: 'b', at: at(120), cents: 7_000_00, what: 'b', kind: 'capital' }
    ];
    const again = rebase(business, effects, ledger, at(90));
    expect(again.effects.length).toBeLessThan(effects.length);
    for (const day of [90, 100, 150, 400]) {
      const a = levelsAt(business, effects, at(day));
      const b = levelsAt(again.business, again.effects, at(day));
      for (const key of Object.keys(a) as (keyof typeof a)[]) expect(b[key] / a[key]).toBeCloseTo(1, 6);
      const difference =
        cashAt(again.business, again.effects, ledger, at(day)) - cashAt(business, effects, ledger, at(day));
      expect(Math.abs(difference)).toBeLessThan(200);
    }
  });

  it('knows how long the money lasts', () => {
    const poor = { ...business, revenueCents: 100_000_00 };
    expect(runwayMonths(1_000_000_00, levelsAt(poor, [], start))).toBeCloseTo(1_000_000 / 510_000, 1);
    expect(runwayMonths(5, levelsAt(business, [], start))).toBe(Infinity);
  });
});
