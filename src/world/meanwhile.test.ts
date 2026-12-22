import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { notifications, notify } from './comms';
import { credit, debit, money, openAccount, subscribe } from './money';
import { comingUp, dueInWords, moneyBetween, recap } from './meanwhile';

const START = Date.UTC(2026, 11, 22, 12);
beforeEach(() => {
  vi.useFakeTimers({ now: START });
  clock.resetOffset();
  money.reset();
  notifications.reset();
});
afterEach(() => {
  clock.resetOffset();
  vi.useRealTimers();
});

const account = (): string => {
  const { id } = openAccount({ institution: 'chase', kind: 'checking', name: 'Checking' } as never);
  credit({ accountId: id, amountCents: 500_000, merchant: 'Opening', category: 'income' } as never);
  return id;
};

test('says beforehand which bills are waiting, and only those in between', () => {
  const accountId = account();
  subscribe({
    merchant: 'Netflix',
    plan: 'Standard',
    amountCents: 1799,
    interval: 'month',
    source: { accountId },
    category: 'subscription'
  } as never);
  expect(comingUp(clock.now(), clock.now() + DAY)).toEqual([]);
  const due = comingUp(clock.now(), clock.now() + 32 * DAY);
  expect(due.map(({ kind, title }) => [kind, title])).toEqual([['bill', 'Netflix Standard']]);
  expect(dueInWords(due)).toBe('Netflix Standard');
  expect(dueInWords([...due, ...due, { kind: 'alarm', title: 'Alarm', at: 1 }])).toBe('2 bills, 1 alarm');
});

test('tells afterwards what came, by app, and what it cost', () => {
  const accountId = account();
  notify({ appId: 'gmail', title: 'Before', body: '' });
  const from = clock.now();
  clock.advance(HOUR);
  notify({ appId: 'gmail', title: 'Ruth W.', body: 'Rent for January' });
  notify({ appId: 'gmail', title: 'JPS', body: 'Your bill' });
  notify({ appId: 'messages', title: 'NWC', body: 'Your bill' });
  debit({ accountId, amountCents: 1799, merchant: 'Netflix', category: 'subscription' } as never);
  debit({ accountId, amountCents: 500, merchant: 'Savings', category: 'transfer' } as never);
  credit({ accountId, amountCents: 9000, merchant: 'Payroll', category: 'income' } as never);
  const { apps, money: news, missed, deliveries } = recap(from);
  expect(apps.map(({ appId, count }) => [appId, count])).toEqual([
    ['gmail', 2],
    ['messages', 1]
  ]);
  expect(news).toMatchObject({ inCents: 9000, outCents: 1799, declined: 0 });
  expect(news?.biggest[0].name).toBe('Payroll');
  expect([missed, deliveries]).toEqual([[], []]);
  expect(moneyBetween(clock.now(), clock.now() + 1)).toBeNull();
});
