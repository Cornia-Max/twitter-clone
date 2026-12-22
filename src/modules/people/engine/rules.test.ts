import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { forfeit, fullyDiluted, grantOptions, priceRound, shareOf, vestedPart, waterfall } from './captable';
import { countOf, drawFit, expectedBetween, pull } from './demand';
import { moraleAt, qualityOf, restingMorale, settleMood } from './morale';
import { goingRate, loadedCost, paycheck, skillOf, sumLines } from './pay';
import {
  addWorkdays,
  afterHours,
  dayAt,
  holidayOn,
  hoursBetween,
  momentOf,
  nextOfficeTime
} from './worktime';
import type { Posting } from './demand';
import type { Circumstances, Mood } from './morale';

const LA = 'America/Los_Angeles';
const at = (month: number, day: number, hour: number, year = 2026): number =>
  momentOf({ year, month, day }, hour, LA);

describe('office time', () => {
  it('reads and builds wall clock time across the change to summer time', () => {
    expect(new Date(at(3, 6, 9)).toISOString()).toBe('2026-03-06T17:00:00.000Z');
    expect(new Date(at(3, 9, 9)).toISOString()).toBe('2026-03-09T16:00:00.000Z');
    expect(dayAt(at(3, 9, 9), LA)).toEqual({ year: 2026, month: 3, day: 9 });
  });
  it('counts eight hours a working day and none at the weekend', () => {
    expect(hoursBetween(at(4, 6, 0), at(4, 7, 0), LA)).toBeCloseTo(8);
    expect(hoursBetween(at(4, 3, 18), at(4, 6, 9), LA)).toBeCloseTo(0);
    expect(hoursBetween(at(4, 6, 0), at(4, 13, 0), LA)).toBeCloseTo(40);
  });
  it('finishes work when enough office hours have passed', () => {
    // Friday 14:00 with 8 hours of work: four clock hours today, the rest on Monday.
    const done = afterHours(at(4, 3, 14), 8, LA);
    expect(dayAt(done, LA)).toEqual({ year: 2026, month: 4, day: 6 });
    expect(hoursBetween(at(4, 3, 14), done, LA)).toBeCloseTo(8, 1);
    expect(nextOfficeTime(at(4, 4, 12), LA)).toBeGreaterThan(at(4, 6, 9));
  });
  it('knows the holidays', () => {
    expect(holidayOn({ year: 2026, month: 11, day: 26 })).toBe('Thanksgiving');
    expect(holidayOn({ year: 2026, month: 5, day: 25 })).toBe('Memorial Day');
    expect(holidayOn({ year: 2027, month: 7, day: 5 })).toBe('Independence Day (observed)');
    expect(addWorkdays({ year: 2026, month: 12, day: 24 }, 1)).toEqual({ year: 2026, month: 12, day: 28 });
  });
});

describe('paychecks', () => {
  it('takes federal and state taxes off and adds what the company owes', () => {
    const check = paycheck({ grossCents: 500_000, yearToDateCents: 0, state: 'TX' });
    const tax = (label: string) => check.taxes.find((t) => t.label === label)?.cents;
    // 130,000 a year: 113,900 taxable.
    const yearly = 1240 + (50_400 - 12_400) * 0.12 + (105_700 - 50_400) * 0.22 + (113_900 - 105_700) * 0.24;
    expect(tax('Federal Income Tax')).toBe(Math.round((yearly / 26) * 100));
    expect(tax('Social Security')).toBe(31_000);
    expect(tax('Medicare')).toBe(7_250);
    expect(check.netCents).toBe(500_000 - sumLines(check.taxes));
    expect(check.employerTaxes.find((t) => t.label === 'FUTA')?.cents).toBe(3_000);
  });
  it('stops at the yearly caps', () => {
    const late = paycheck({ grossCents: 1_000_000, yearToDateCents: 18_000_000, state: 'CA' });
    expect(late.taxes.find((t) => t.label === 'Social Security')?.cents).toBe(Math.round(450_000 * 0.062));
    expect(late.employerTaxes.some((t) => t.label === 'FUTA')).toBe(false);
  });
  it('lowers taxable pay by premiums and retirement savings', () => {
    const plain = paycheck({ grossCents: 500_000, yearToDateCents: 0, state: 'CA' });
    const saving = paycheck({
      grossCents: 500_000,
      yearToDateCents: 0,
      state: 'CA',
      preTaxCents: 10_000,
      retirementCents: 25_000
    });
    expect(sumLines(saving.taxes)).toBeLessThan(sumLines(plain.taxes));
    expect(saving.netCents + sumLines(saving.taxes) + 35_000).toBe(500_000);
  });
  it('knows what jobs are about and what they pay', () => {
    expect(skillOf('Senior ML Engineer')).toBe('ml-research');
    expect(skillOf('Customer Support Specialist')).toBe('support');
    expect(skillOf('Generalist', 'Design')).toBe('design');
    expect(goingRate('Senior Data Engineer')).toBeGreaterThan(goingRate('Data Engineer'));
    expect(loadedCost(10_000_000)).toBeGreaterThan(10_700_000);
  });
});

const job: Posting = {
  title: 'Data Engineer',
  department: 'Data',
  workplace: 'Remote',
  salaryMinCents: 14_000_000,
  salaryMaxCents: 16_000_000,
  description: 'x'.repeat(600),
  dailyBudgetCents: 0
};
const climate = { reputation: 0.5, buzz: 0, appeal: 0.6 };

describe('applications', () => {
  it('follow pay, place, advertising and reputation', () => {
    const base = pull(job, climate);
    expect(base).toBeGreaterThan(8);
    expect(base).toBeLessThan(40);
    expect(pull({ ...job, salaryMinCents: 6_000_000, salaryMaxCents: 7_000_000 }, climate)).toBeLessThan(
      base / 4
    );
    expect(pull({ ...job, workplace: 'On-site' }, climate)).toBeLessThan(base / 2);
    expect(pull({ ...job, dailyBudgetCents: 5000 }, climate)).toBeGreaterThan(base * 2);
    expect(pull(job, { ...climate, reputation: 0.1 })).toBeLessThan(base * 0.6);
  });
  it('add up however the time is cut, and slow down', () => {
    const whole = expectedBetween(10, 0, 14 * DAY);
    const parts = expectedBetween(10, 0, 5 * HOUR) + expectedBetween(10, 5 * HOUR, 14 * DAY);
    expect(parts).toBeCloseTo(whole, 8);
    expect(expectedBetween(10, 0, DAY)).toBeGreaterThan(5 * expectedBetween(10, 20 * DAY, 21 * DAY));
  });
  it('vary by chance around what is expected, always the same for one seed', () => {
    const drawn = Array.from({ length: 2000 }, (_, i) => countOf(3, `s${i}`));
    expect(drawn.reduce((a, b) => a + b, 0) / drawn.length).toBeCloseTo(3, 0);
    expect(countOf(3, 'x')).toBe(countOf(3, 'x'));
    expect(countOf(0, 'x')).toBe(0);
  });
  it('are better for better pay', () => {
    const mean = (j: Posting): number =>
      Array.from({ length: 400 }, (_, i) => drawFit(`f${i}`, j, 0.5)).reduce((a, b) => a + b, 0) / 400;
    expect(mean({ ...job, salaryMaxCents: 24_000_000 })).toBeGreaterThan(
      mean({ ...job, salaryMinCents: 7_000_000, salaryMaxCents: 8_000_000 }) + 0.05
    );
  });
});

const fine: Circumstances = {
  salaryCents: 15_000_000,
  marketCents: 15_000_000,
  equityBps: 25,
  backlogHours: 20,
  sentiment: 10,
  runwayMonths: Infinity,
  healthInsurance: true,
  unpaid: 0
};
describe('morale', () => {
  it('rests higher with fair pay, sensible load and a future', () => {
    const good = restingMorale(fine);
    expect(good).toBeGreaterThan(0.65);
    expect(restingMorale({ ...fine, salaryCents: 9_000_000 })).toBeLessThan(good - 0.15);
    expect(restingMorale({ ...fine, backlogHours: 160 })).toBeLessThan(good - 0.2);
    expect(restingMorale({ ...fine, runwayMonths: 1 })).toBeLessThan(good - 0.08);
    expect(restingMorale({ ...fine, unpaid: 1 })).toBeLessThan(good - 0.2);
  });
  it('drops with a shock and comes back, the same however often it is settled', () => {
    const mood: Mood = { level: 0.7, at: 0, shocks: [{ at: 0, by: -0.4, halfLife: 10, why: 'layoffs' }] };
    expect(moraleAt(mood, 0.7, 0)).toBeCloseTo(0.3);
    expect(moraleAt(mood, 0.7, 10 * DAY)).toBeCloseTo(0.5);
    expect(moraleAt(mood, 0.7, 60 * DAY)).toBeGreaterThan(0.69);
    let stepped = { ...mood, level: 0.3 };
    for (let d = 1; d <= 20; d++) stepped = settleMood(stepped, 0.7, d * DAY);
    expect(moraleAt(stepped, 0.7, 20 * DAY)).toBeCloseTo(moraleAt({ ...mood, level: 0.3 }, 0.7, 20 * DAY), 6);
  });
  it('makes good people do bad work when nobody explains it and they are unhappy', () => {
    const best = qualityOf({ skill: 0.9, morale: 0.9, clarity: 1, luck: 0 });
    const worst = qualityOf({ skill: 0.9, morale: 0.1, clarity: 0.1, luck: 0 });
    expect(best).toBeGreaterThan(0.85);
    expect(worst).toBeLessThan(0.6);
  });
});

describe('cap table', () => {
  const founders = [{ name: 'Alex', shares: 8_000_000, class: 'common' as const }];
  it('gives a post-money SAFE exactly what it was promised, before the new money', () => {
    const safes = [
      { holder: 'Ridge', investedCents: 50_000_000, capCents: 500_000_000 },
      { holder: 'Angel', investedCents: 10_000_000, capCents: 1_000_000_000 }
    ];
    const round = priceRound(founders, safes, {
      investor: 'Fund',
      investedCents: 400_000_000,
      preMoneyCents: 1_600_000_000
    });
    // 20% new money; 10% and 1% of the rest.
    expect(shareOf(round.holders, 'Fund')).toBeCloseTo(0.2, 4);
    expect(shareOf(round.holders, 'Ridge')).toBeCloseTo(0.08, 4);
    expect(shareOf(round.holders, 'Angel')).toBeCloseTo(0.008, 4);
    expect(round.postMoneyCents).toBe(2_000_000_000);
    expect((round.priceCents * fullyDiluted(round.holders)) / round.postMoneyCents).toBeCloseTo(1, 4);
  });
  it('uses the discount when it is worth more than the cap', () => {
    const [cap, price] = [2_000_000_000, 400_000_000];
    const round = priceRound(
      founders,
      [{ holder: 'Angel', investedCents: 10_000_000, capCents: cap, discount: 0.2 }],
      { investor: 'Fund', investedCents: 100_000_000, preMoneyCents: price }
    );
    const paid = 10_000_000 / round.safeShares.Angel;
    expect(paid / round.priceCents).toBeCloseTo(0.8, 3);
  });
  it('makes room for an option pool out of the old holders', () => {
    const round = priceRound(founders, [], {
      investor: 'Fund',
      investedCents: 200_000_000,
      preMoneyCents: 800_000_000,
      optionPool: 0.1
    });
    expect(shareOf(round.holders, 'Option pool')).toBeCloseTo(0.1, 4);
    expect(shareOf(round.holders, 'Fund')).toBeCloseTo(0.2, 4);
    expect(shareOf(round.holders, 'Alex')).toBeCloseTo(0.7, 4);
  });
  it('protects earlier investors in a down round', () => {
    const first = priceRound(founders, [], {
      investor: 'Early',
      investedCents: 200_000_000,
      preMoneyCents: 800_000_000
    });
    const down = priceRound(first.holders, [], {
      investor: 'Vulture',
      investedCents: 100_000_000,
      preMoneyCents: 200_000_000,
      protectedPrices: { Early: first.priceCents }
    });
    expect(down.downRound).toBe(true);
    expect(down.antiDilution.Early).toBeGreaterThan(0);
    expect(shareOf(down.holders, 'Alex')).toBeLessThan(0.8 * (2 / 3));
  });
  it('pays investors back first when a sale brings little', () => {
    const round = priceRound(founders, [], {
      investor: 'Fund',
      investedCents: 200_000_000,
      preMoneyCents: 800_000_000
    });
    const low = waterfall(round.holders, [], 300_000_000);
    expect(low.Fund).toBe(200_000_000);
    expect(Object.values(low).reduce((sum, cents) => sum + cents, 0)).toBeCloseTo(300_000_000, -1);
    const high = waterfall(round.holders, [], 5_000_000_000);
    expect(high.Fund).toBeCloseTo(1_000_000_000, -4);
    expect(waterfall(round.holders, [], 100_000_000)).toMatchObject({ Fund: 100_000_000, Alex: 0 });
  });
  it('grants options and takes back what did not vest', () => {
    const granted = grantOptions(founders, 'Kim', 100);
    expect(shareOf(granted.holders, 'Kim')).toBeCloseTo(0.01, 4);
    expect(forfeit(granted.holders, 'Kim', 11)).toHaveLength(1);
    expect(forfeit(granted.holders, 'Kim', 24).find((h) => h.name === 'Kim')?.shares).toBe(
      Math.round(granted.shares / 2)
    );
    expect(vestedPart(60)).toBe(1);
  });
});
