import { beforeEach, describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { rulesAt } from './country';
import { designHall, firstPlan, floorPlan } from './design';
import { feederAt, study, transformerWeeks } from './study';
import { offerOn } from './market';
import { ceiling, closingCosts, instalment, sumOf } from './money';
import { daysOf, finishOf, layOut, progressAt, tasksFor } from './works';
import { sqft } from './state';
import { hall, locality, place, spot } from './fixture';
import type { WorkTask } from '@/contracts/property';

beforeEach(() => provide('locality', locality));

describe('area and price from a footprint', () => {
  it('takes the floor from the outline and the price from the rent of the city', () => {
    const one = offerOn({ ...spot, areaM2: 2400 }, place, 1, Date.UTC(2026, 6, 1));
    expect(one.floorM2).toBe(2400 * one.floors);
    expect(sqft(2400)).toBe(25_830);
    // $12 a square foot and year: 25,833 sq ft rent for about $25,800 a month and are worth 12 / 6.7 % = $179 a square foot.
    const monthly = (12 * one.floorM2 * 10.7639) / 12;
    const worth = (monthly * 12) / 0.067;
    const usual = one.deal === 'lease' ? monthly : worth;
    expect(one.ask / usual).toBeGreaterThan(0.45);
    expect(one.ask / usual).toBeLessThan(3.6);
    expect(one.secret.reserve).toBeLessThan(one.ask);
    expect(one.secret.reserve).toBeGreaterThan(one.ask * 0.78);
  });
  it('is the same offer every time in the same week', () => {
    const at = Date.UTC(2026, 6, 1);
    expect(offerOn(spot, place, 7, at)).toEqual(offerOn(spot, place, 7, at));
    expect(offerOn(spot, place, 8, at).id).not.toBe(offerOn(spot, place, 7, at).id);
  });
});

describe('taxes', () => {
  it('follows the bands of the British stamp duty', () => {
    const uk = rulesAt({ countryCode: 'GB' }).buying[0].of;
    // 0 on 150k, 2 % on the next 100k, 5 % on the rest: 2,000 + 37,500.
    expect(uk(1_000_000, place)).toBe(39_500);
  });
  it('charges six per cent in Berlin', () => {
    const [tax] = rulesAt({ countryCode: 'DE' }).buying;
    expect(tax.of(2_000_000, { ...place, city: 'Berlin', region: 'Berlin' })).toBe(120_000);
  });
  it('adds up in dollars', () => {
    // Texas has no transfer tax: 1,800 + 3,500 title and 6,500 + 1,500 lawyers.
    expect(sumOf(closingCosts(hall(), 1_000_000))).toBe(1_330_000);
  });
});

describe('the loan', () => {
  it('has the instalment of the formula', () => {
    // 1,000,000 at 7.1 % over 20 years: 7,813 a month.
    expect(instalment(100_000_000, 7.1, 20) / 100).toBeCloseTo(7813, -1);
  });
  const file = {
    kind: 'warehouse' as const,
    priceCents: 200_000_000,
    appraisedCents: 190_000_000,
    aprPct: 7,
    years: 20,
    owed: 0,
    monthlyIn: 9_000_000,
    monthlyOut: 2_000_000
  };
  it('stops at the share of the appraisal', () => {
    expect(ceiling({ ...file, cash: 300_000_000 }).mostCents).toBe(136_800_000);
  });
  it('gives nothing to somebody without their own money', () => {
    expect(ceiling({ ...file, cash: 1_000_000 }).mostCents).toBe(0);
  });
});

describe('the hall', () => {
  const holding = {
    listing: hall({ kind: 'warehouse', footprintM2: 3000, floorM2: 3000, lotM2: 7000 }),
    grid: {
      feeder: feederAt(place, 'Dock Street', { id: 'u', name: 'U' }),
      utilityMail: '',
      plannerId: '',
      contractKw: 600,
      transformerKva: 700,
      studies: [],
      warnings: []
    }
  };
  it('has spare machines and costs what a watt costs', () => {
    const plan = { ...firstPlan(holding), racks: 50, rackKw: 20 };
    const one = designHall(holding, plan);
    expect(one.itKw).toBe(1000);
    // Four of 250 kW and one to spare.
    expect(one.ups).toEqual({ units: 5, unitKw: 250 });
    const watt = one.totalUsd / 1_000_000;
    expect(watt).toBeGreaterThan(5);
    expect(watt).toBeLessThan(14);
    expect(one.issues.some(({ text }) => text.includes('connection allows 600 kW'))).toBe(true);
  });
  it('refuses density that air cannot cool and rooms that do not fit', () => {
    const plan = firstPlan(holding);
    expect(designHall(holding, { ...plan, rackKw: 90 }).issues.some(({ stops }) => stops)).toBe(true);
    expect(designHall(holding, { ...plan, racks: 1500 }).issues.some(({ stops }) => stops)).toBe(true);
  });
  it('is drawn to scale', () => {
    const plan = { ...firstPlan(holding), racks: 40 };
    const drawing = floorPlan(holding.listing, plan, designHall(holding, plan));
    const { building } = drawing;
    expect(building.wide * building.deep).toBeCloseTo(3000, 0);
    expect(drawing.rooms.find(({ id }) => id === 'hall')?.items).toHaveLength(40);
  });
});

describe('the utility', () => {
  const feeder = { ...feederAt(place, 'Dock Street', { id: 'u', name: 'U' }), limitKw: 8000, othersKw: 6000 };
  const base = {
    id: 's1',
    contractKw: 400,
    transformerKva: 500,
    secondFeeder: false,
    ownTransformer: false,
    level: 1
  };
  it('gives what the transformer and the line have to spare', () => {
    // 8000 x 0.9 - 6000 = 1200 kW spare on the line, but the transformer ends at 475 kW.
    const small = study(feeder, { ...base, kw: 450 });
    expect(small.works).toHaveLength(1);
    expect(small.weeks).toBe(3);
    const more = study(feeder, { ...base, kw: 1500 });
    expect(more.nowKw).toBe(480);
    expect(more.works.map(({ title }) => title).join()).toContain('Transformer');
    expect(more.weeks).toBeGreaterThanOrEqual(30);
  });
  it('builds a line once the street is full', () => {
    const large = study(feeder, { ...base, kw: 5000 });
    expect(large.works.some(({ title }) => title.startsWith('Stronger line'))).toBe(true);
    expect(
      study(feeder, { ...base, kw: 12_000 }).works.some(({ title }) => title.startsWith('New bay'))
    ).toBe(true);
  });
  it('waits longer for larger transformers', () => {
    expect(transformerWeeks(400)).toBeLessThanOrEqual(34);
    expect(transformerWeeks(2000)).toBeGreaterThanOrEqual(30);
    expect(transformerWeeks(20_000)).toBeGreaterThanOrEqual(110);
  });
});

describe('the critical path', () => {
  const task = (id: string, days: number, after: string[] = []): WorkTask => ({
    id,
    title: id,
    trade: 'civil',
    days,
    after,
    startAt: 0,
    endAt: 0,
    delays: []
  });
  // a 5 -> b 10 -> d 2, a 5 -> c 4 -> d: 17 days; c has six days to spare.
  const plan = [task('a', 5), task('b', 10, ['a']), task('c', 4, ['a']), task('d', 2, ['b', 'c'])];
  it('finds the longest way', () => {
    const laid = layOut(plan, 0);
    expect(finishOf(laid) / DAY).toBe(17);
    expect(laid.filter(({ critical }) => critical).map(({ id }) => id)).toEqual(['a', 'b', 'd']);
  });
  it('absorbs a delay beside the path and passes on one on it', () => {
    const late = (id: string, days: number): number =>
      finishOf(
        layOut(
          plan.map((t) => (t.id === id ? { ...t, delays: [{ days, why: '', at: 0 }] } : t)),
          0
        )
      ) / DAY;
    expect(late('c', 6)).toBe(17);
    expect(late('c', 9)).toBe(20);
    expect(late('b', 3)).toBe(20);
  });
  it('counts progress by days of work', () => {
    expect(progressAt(layOut(plan, 0), 5 * DAY)).toBeCloseTo(5 / 21, 5);
  });
  it('plans every part of a real hall without loose ends', () => {
    const holding = {
      listing: hall(),
      grid: {
        feeder: feederAt(place, 'x', { id: 'u', name: 'U' }),
        utilityMail: '',
        plannerId: '',
        contractKw: 600,
        transformerKva: 700,
        studies: [],
        warnings: []
      }
    };
    const choice = firstPlan(holding);
    const tasks = layOut(
      tasksFor(holding.listing, choice, designHall(holding, choice), { permitDays: 60, utilityDays: 100 }),
      0
    );
    expect(tasks.at(-1)?.id).toBe('inspection');
    expect(tasks.at(-1)?.endAt).toBe(finishOf(tasks));
    expect(tasks.reduce((sum, t) => sum + daysOf(t), 0)).toBeGreaterThan(200);
  });
});
