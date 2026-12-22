import { afterEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { money, nextRenewal, openAccount, subscribe } from './money';
import type { Subscription } from '@/contracts/money';

const local = (year: number, month: number, day: number): number =>
  new Date(year, month - 1, day, 9, 30).getTime();
const dates = (start: number, interval: Subscription['interval'], count: number): string[] => {
  const out: string[] = [];
  for (let at = start; out.length < count;) {
    at = nextRenewal(at, interval, start);
    out.push(new Date(at).toLocaleDateString('en-CA'));
  }
  return out;
};

describe('renewals', () => {
  it('fall on the last day of short months and return to their own day', () => {
    expect(dates(local(2026, 12, 31), 'month', 5)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31'
    ]);
    expect(dates(local(2027, 1, 29), 'month', 2)).toEqual(['2027-02-28', '2027-03-29']);
    expect(dates(local(2026, 12, 15), 'month', 2)).toEqual(['2027-01-15', '2027-02-15']);
    expect(dates(local(2028, 2, 29), 'year', 4)).toEqual([
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29'
    ]);
  });

  it('never skip a month, also without knowing the first day', () => {
    expect(new Date(nextRenewal(local(2027, 1, 31), 'month')).getMonth()).toBe(1);
  });

  it('keep the day after a late payment moved it', () => {
    const paid = local(2027, 3, 10);
    expect(new Date(nextRenewal(paid, 'month', local(2026, 12, 31))).getDate()).toBe(10);
  });
});

describe('a plan that begins with a trial', () => {
  afterEach(() => {
    vi.useRealTimers();
    clock.resetOffset();
    money.reset();
  });

  const chargesOf = async (signUp: number, trialUntil: number): Promise<string[]> => {
    vi.useFakeTimers({ now: signUp, toFake: ['Date'] });
    clock.resetOffset();
    const { id: accountId } = openAccount({
      kind: 'checking',
      institution: 'bank',
      name: 'Checking',
      balanceCents: 100_000
    });
    subscribe({
      merchant: 'Google Workspace',
      plan: 'Business Starter',
      amountCents: 700,
      interval: 'month',
      source: { accountId },
      category: 'software',
      trialUntil
    });
    while (money.get().txns.length < 3) {
      clock.advance(DAY);
      if (runDueTasks(clock.now())) await new Promise((r) => setTimeout(r, 0));
    }
    return money
      .get()
      .txns.map(({ at }) => new Date(at).toLocaleDateString('en-CA'))
      .reverse();
  };

  it('is billed on the day the trial ended, not on the day of the sign-up', async () => {
    expect(await chargesOf(local(2027, 1, 17), local(2027, 1, 31))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31'
    ]);
    money.reset();
    expect(await chargesOf(local(2027, 1, 31), local(2027, 2, 28))).toEqual([
      '2027-02-28',
      '2027-03-28',
      '2027-04-28'
    ]);
  });
});
