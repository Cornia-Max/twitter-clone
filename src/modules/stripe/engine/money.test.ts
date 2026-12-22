import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { addBusinessDays, fromEastern, isBusinessDay, isHoliday, toEastern } from './business-days';
import { feeOf, instantFee } from './fees';
import { conversion } from './offers';
import { planPayouts } from './payout-plan';
import { riskPattern } from './risk';
import { sign } from './signature';
import { periodEnd } from './subscriptions';
import type { PayoutSchedule } from './payout-plan';
import type { Payment } from './types';

const daily: PayoutSchedule = { interval: 'daily', weekday: 1, monthday: 1 };

describe('fees', () => {
  it('takes 2.9% and 30 cents', () => {
    expect(feeOf({ amountCents: 10_000 })).toBe(320);
    expect(feeOf({ amountCents: 1_900 })).toBe(85);
    expect(feeOf({ amountCents: 0 })).toBe(0);
    expect(feeOf({ amountCents: 10_000, inPerson: true })).toBe(275);
  });
  it('adds foreign cards, recurring volume and invoices', () => {
    expect(feeOf({ amountCents: 10_000, international: true })).toBe(470);
    expect(feeOf({ amountCents: 10_000, product: 'billing' })).toBe(390);
    expect(feeOf({ amountCents: 10_000, product: 'invoicing' })).toBe(360);
    expect(feeOf({ amountCents: 10_000, percentBps: 250 })).toBe(280);
  });
  it('charges at least 50 cents for instant payouts', () => {
    expect(instantFee(1_000)).toBe(50);
    expect(instantFee(100_000)).toBe(1_500);
  });
});

describe('business days', () => {
  it('knows holidays, also the ones moved to Monday', () => {
    expect(isHoliday(2026, 11, 25)).toBe(true);
    expect(isHoliday(2026, 10, 26)).toBe(true);
    expect(isHoliday(2027, 6, 5)).toBe(true);
    expect(isHoliday(2026, 6, 6)).toBe(false);
  });
  it('skips weekends', () => {
    const friday = Date.UTC(2026, 11, 18, 15);
    expect(new Date(addBusinessDays(friday, 2)).toISOString()).toContain('2026-12-22');
    expect(isBusinessDay(Date.UTC(2026, 11, 19))).toBe(false);
  });
  it('follows Eastern daylight saving time', () => {
    const july = Date.UTC(2026, 6, 1, 16);
    const january = Date.UTC(2026, 0, 5, 16);
    expect(new Date(toEastern(july)).getUTCHours()).toBe(12);
    expect(new Date(toEastern(january)).getUTCHours()).toBe(11);
    expect(fromEastern(toEastern(july))).toBe(july);
  });
});

describe('payouts', () => {
  const monday = Date.UTC(2026, 7, 3, 12);
  const sale = (at: number, netCents: number) => ({ at, netCents, availableAt: addBusinessDays(at, 2) });

  it('pays two business days after the payment', () => {
    const plan = planPayouts({
      entries: [sale(monday, 5_000)],
      base: 0,
      from: monday,
      to: monday + 5 * DAY,
      schedule: daily,
      firstPaymentAt: monday - 60 * DAY
    });
    expect(plan).toHaveLength(1);
    expect(new Date(plan[0].createdAt).toISOString()).toBe('2026-08-05T00:00:00.000Z');
    expect(plan[0].amountCents).toBe(5_000);
  });

  it('gives the same payouts whether the world was watched or closed', () => {
    const entries = Array.from({ length: 30 }, (_, i) => sale(monday + i * 11 * HOUR, 1_000 + i));
    const input = { base: 0, schedule: daily, firstPaymentAt: monday - 60 * DAY };
    const to = monday + 25 * DAY;
    const once = planPayouts({ ...input, entries, from: monday, to });
    const all = [...entries];
    const steps = [];
    for (let at = monday; at < to; at += 5 * HOUR) {
      const next = Math.min(at + 5 * HOUR, to);
      for (const payout of planPayouts({ ...input, entries: all, from: at, to: next })) {
        steps.push(payout);
        all.push({ netCents: -payout.amountCents, at: payout.createdAt, availableAt: payout.createdAt });
      }
    }
    expect(steps).toEqual(once);
    expect(once.reduce((sum, p) => sum + p.amountCents, 0)).toBe(entries.reduce((s, e) => s + e.netCents, 0));
  });

  it('holds the first payout for a week and nothing leaves on weekends', () => {
    const plan = planPayouts({
      entries: [sale(monday, 5_000)],
      base: 0,
      from: monday,
      to: monday + 14 * DAY,
      schedule: daily,
      firstPaymentAt: monday
    });
    expect(plan).toHaveLength(1);
    expect(plan[0].createdAt).toBeGreaterThanOrEqual(monday + 7 * DAY);
    expect(isBusinessDay(plan[0].createdAt)).toBe(true);
  });

  it('collects a negative balance from the bank', () => {
    const plan = planPayouts({
      entries: [{ at: monday, netCents: -7_500, availableAt: monday }],
      base: 0,
      from: monday,
      to: monday + 2 * DAY,
      schedule: daily,
      firstPaymentAt: monday - 60 * DAY
    });
    expect(plan.map((p) => p.amountCents)).toEqual([-7_500]);
  });

  it('keeps weekly and manual schedules', () => {
    const input = {
      entries: [sale(monday, 5_000), sale(monday + 7 * DAY, 6_000)],
      base: 0,
      from: monday,
      to: monday + 21 * DAY,
      firstPaymentAt: monday - 60 * DAY
    };
    const weekly = planPayouts({ ...input, schedule: { ...daily, interval: 'weekly', weekday: 3 } });
    expect(weekly.map((p) => new Date(p.createdAt).getUTCDay())).toEqual([3, 3]);
    expect(planPayouts({ ...input, schedule: { ...daily, interval: 'manual' } })).toEqual([]);
  });
});

describe('periods', () => {
  it('renews the 31st at the end of short months', () => {
    const price = { interval: 'month' as const, intervalCount: 1 };
    expect(new Date(periodEnd(Date.UTC(2026, 0, 31, 8), price)).toISOString()).toBe(
      '2026-02-28T08:00:00.000Z'
    );
    expect(
      new Date(periodEnd(Date.UTC(2026, 0, 15), { interval: 'year', intervalCount: 1 })).toISOString()
    ).toContain('2027-01-15');
  });
});

describe('webhook signature', () => {
  it('is the HMAC that Stripe libraries verify', async () => {
    const { createHmac } = await import('node:crypto');
    const payload = '{"id":"evt_1"}';
    const expected = createHmac('sha256', 'whsec_test').update(`1700000000.${payload}`).digest('hex');
    expect(await sign(payload, 'whsec_test', 1700000000)).toBe(`t=1700000000,v1=${expected}`);
  });
});

describe('demand', () => {
  const offer = { appeal: 0.6, trust: 0.7, fairPriceCents: 2_000 };
  it('falls with the price and never exceeds a third', () => {
    const at = (cents: number) => conversion(offer, cents);
    expect(at(1_000)).toBeGreaterThan(at(2_000));
    expect(at(2_000)).toBeGreaterThan(at(4_000) * 2);
    expect(at(200_000)).toBeLessThan(0.0001);
    expect(conversion({ appeal: 1, trust: 1, fairPriceCents: 1e9 }, 1)).toBeLessThan(0.36);
  });
});

describe('risk', () => {
  const now = Date.UTC(2026, 5, 1);
  const payment = (patch: Partial<Payment>): Payment => ({
    id: 'pi',
    live: true,
    amountCents: 2_000,
    refundedCents: 0,
    status: 'succeeded',
    description: '',
    name: '',
    email: '',
    at: now - HOUR,
    feeCents: 0,
    risk: 5,
    metadata: {},
    ...patch
  });
  const young = { activatedAt: now - 5 * DAY };
  it('leaves ordinary sales alone', () => {
    expect(
      riskPattern(
        young,
        Array.from({ length: 40 }, () => payment({})),
        [],
        now
      )
    ).toBeNull();
  });
  it('notices a sudden jump, a huge payment and card testing', () => {
    expect(riskPattern(young, [payment({ amountCents: 9_000_000 })], [], now)?.reason).toMatch(/volume rose/);
    expect(riskPattern(young, [payment({ amountCents: 1_500_000 })], [], now)?.reason).toMatch(
      /unusually large/
    );
    expect(
      riskPattern(
        young,
        Array.from({ length: 200 }, (_, i) => payment({ status: i % 5 ? 'failed' : 'succeeded' })),
        [],
        now
      )?.reason
    ).toMatch(/card testing/);
  });
});
