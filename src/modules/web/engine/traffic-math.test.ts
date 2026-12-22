import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import {
  addBucket,
  behaviour,
  burstBetween,
  compactBuckets,
  emptyBucket,
  healed,
  newsVisitors,
  poisson,
  priceFit,
  rhythm,
  searchPerDay,
  simulateWindow
} from './traffic-math';
import type { Judgement, SiteFacts } from './state';

const facts: SiteFacts = {
  deploymentId: 'd',
  fingerprint: 'f',
  title: 'Shop',
  words: 600,
  paths: ['/', '/pricing'],
  emails: [],
  priceIds: [],
  canSignUp: true,
  hasMessageField: false,
  errors: [],
  digest: ''
};
const good: Judgement = {
  fingerprint: 'f',
  at: 0,
  clarity: 0.8,
  trust: 0.7,
  design: 0.8,
  usefulness: 0.7,
  desire: 0.6,
  fairPriceCents: 2000,
  monthlySearches: 20_000,
  summary: ''
};

describe('traffic', () => {
  it('delivers a whole wave, however the time is cut', () => {
    const wave = { at: 0, visitors: 1000, tau: 6 * HOUR };
    const whole = burstBetween(wave, -HOUR, 10 * DAY);
    let sum = 0;
    for (let t = -HOUR; t < 10 * DAY; t += HOUR) sum += burstBetween(wave, t, t + HOUR);
    expect(whole).toBeCloseTo(1000, 0);
    expect(sum).toBeCloseTo(whole, 6);
    expect(burstBetween(wave, -2 * HOUR, -HOUR)).toBe(0);
  });

  it('has a daily rhythm that averages out over a week', () => {
    const start = Date.UTC(2026, 0, 5);
    const values = Array.from({ length: 168 }, (_, h) => rhythm(start + h * HOUR));
    expect(values.reduce((a, b) => a + b) / 168).toBeCloseTo(1, 1);
    expect(rhythm(start + 17 * HOUR)).toBeGreaterThan(2 * rhythm(start + 5 * HOUR));
  });

  it('gives search traffic only to old, useful sites', () => {
    expect(searchPerDay(DAY, facts, good)).toBe(0);
    expect(searchPerDay(400 * DAY, facts, undefined)).toBe(0);
    const month = searchPerDay(30 * DAY, facts, good);
    const year = searchPerDay(365 * DAY, facts, good);
    expect(month).toBeLessThan(1);
    expect(year).toBeGreaterThan(5 * month);
    expect(year).toBeLessThan(good.monthlySearches / 30 / 20);
  });

  it('brings almost nobody for trivial news', () => {
    expect(newsVisitors(0.02, true)).toBeLessThan(30);
    expect(newsVisitors(0.8, true)).toBeGreaterThan(30_000);
  });

  it('turns quality into behaviour, and broken forms into nothing', () => {
    const well = behaviour(facts, good);
    const poor = behaviour(facts, {
      ...good,
      clarity: 0.1,
      trust: 0.1,
      design: 0.1,
      usefulness: 0.1,
      desire: 0.1
    });
    expect(poor.bounce).toBeGreaterThan(well.bounce);
    expect(well.signup).toBeGreaterThan(0.02);
    expect(well.signup).toBeLessThan(0.12);
    expect(poor.signup).toBeLessThan(0.001);
    expect(behaviour(facts, undefined).signup).toBe(0);
    expect(behaviour({ ...facts, formBroken: '500' }, good).signup).toBe(0);
    expect(behaviour({ ...facts, canSignUp: false }, good).signup).toBe(0);
  });

  it('sells less above the fair price', () => {
    expect(priceFit(2000, 2000)).toBeCloseTo(1);
    expect(priceFit(500, 2000)).toBeGreaterThan(1);
    expect(priceFit(10_000, 2000)).toBeLessThan(0.1);
    expect(priceFit(500, 0)).toBe(0);
  });

  it('keeps the numbers of a window consistent', () => {
    const bucket = simulateWindow(rng('w'), { 't.co': 300, direct: 5 }, facts, good);
    const sum = (map: Record<string, number>): number => Object.values(map).reduce((a, b) => a + b, 0);
    expect(sum(bucket.referrers)).toBe(bucket.visitors);
    expect(sum(bucket.countries)).toBe(bucket.visitors);
    expect(sum(bucket.pages)).toBe(bucket.pageviews);
    expect(bucket.signups).toBeLessThanOrEqual(bucket.visitors - bucket.bounces);
    expect(simulateWindow(rng('w'), { 't.co': 300, direct: 5 }, facts, good)).toEqual(bucket);
  });

  it('folds old hours into days without losing anybody', () => {
    const now = 100 * DAY;
    const one = Object.freeze({ ...emptyBucket(), visitors: 1, referrers: { direct: 1 } });
    const hours = Object.fromEntries(Array.from({ length: 48 }, (_, h) => [10 * DAY + h * HOUR, one]));
    const out = compactBuckets({ ...hours, [now - HOUR]: one }, now);
    expect(Object.keys(out)).toHaveLength(3);
    const total = emptyBucket();
    Object.values(out).forEach((b) => addBucket(total, b));
    expect(total.referrers.direct).toBe(49);
  });
});

describe('counts', () => {
  it('never fall below zero, however little is expected', () => {
    const r = rng('quiet');
    for (const mean of [0, 1e-300, 1e-20, 1e-9, 0.001]) expect(poisson(r, mean)).toBeGreaterThanOrEqual(0);
    const many = Array.from({ length: 4000 }, () => poisson(r, 2.5));
    expect(many.reduce((sum, n) => sum + n, 0) / many.length).toBeCloseTo(2.5, 0);
  });

  it('are healed in worlds that were saved with wrong ones', () => {
    const wrong = { ...emptyBucket(), visitors: -3, pageviews: 4, referrers: { 't.co': -5, direct: 2 } };
    expect(healed(wrong)).toMatchObject({ visitors: 0, pageviews: 4, referrers: { direct: 2 } });
  });
});
