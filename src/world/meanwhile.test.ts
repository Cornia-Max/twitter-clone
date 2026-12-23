import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { notifications, notify } from './comms';
import { credit, debit, money, openAccount, subscribe } from './money';
import { autopilot } from './autopilot/state';
import { phoneTalks } from './autopilot/calls/state';
import { comingUp, dueInWords, helpUnderWay, homeBills, moneyBetween, recap } from './meanwhile';
import type { ComingBill } from '@/contracts/bills';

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

test('warns that rented machines use up the credits, unless the account fills itself up', () => {
  let enabled = false;
  provide('cloud', {
    autoPay: () => ({ enabled, thresholdCents: 0, amountCents: 0 }),
    runsOutAt: (id: string) => (id === 'spheron' ? clock.now() + 17 * HOUR : null)
  } as never);
  expect(dueInWords(comingUp(clock.now(), clock.now() + DAY))).toBe('the last of your Spheron credits');
  expect(comingUp(clock.now(), clock.now() + HOUR)).toEqual([]);
  enabled = true;
  expect(comingUp(clock.now(), clock.now() + DAY)).toEqual([]);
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

test('an alarm that rang every morning is one line that says so', () => {
  const from = clock.now();
  for (let i = 0; i < 3; i++) {
    clock.advance(DAY);
    notify({ appId: 'clock', title: 'Missed alarm', body: '7:00 AM' });
  }
  expect(recap(from).apps).toMatchObject([{ appId: 'clock', count: 3, same: true }]);
});

const bill = (kind: ComingBill['kind'], issuer: string, amountCents: number): ComingBill => ({
  kind,
  issuer,
  amountCents,
  price: `J$${amountCents}`,
  dueAt: START + DAY,
  autopay: false
});

test('names the bills of the home by what they are for, the largest first', () => {
  provide('local', {
    coming: () => [
      bill('water', 'NWC', 30),
      bill('rent', 'Ruth W.', 900),
      bill('electricity', 'JPS', 100),
      bill('electricity', 'JPS', 110),
      bill('internet', 'Flow', 60),
      bill('mobile', 'Digicel', 20)
    ]
  } as never);
  expect(homeBills(START + 40 * DAY)).toEqual({
    words:
      'rent to Ruth W. (J$900), electricity from JPS (2 times about J$100), internet from Flow (J$60) and 2 more',
    count: 6,
    cents: 1220,
    autopay: false
  });
  provide('local', { coming: () => [] } as never);
  expect(homeBills(START + DAY)).toBeNull();
});

test('puts first what gets worse by itself: the rent that was not paid, the power that was cut', () => {
  provide('local', {
    arrears: () => [
      {
        billId: 'b1',
        kind: 'rent',
        issuer: 'Ruth W.',
        price: 'J$900',
        dueAt: START,
        stage: 'final',
        at: START + 45 * DAY
      },
      {
        billId: 'b2',
        kind: 'electricity',
        issuer: 'JPS',
        price: 'J$100',
        dueAt: START,
        stage: 'cut',
        at: START + DAY
      }
    ]
  } as never);
  const { trouble } = recap(START, START + 2 * DAY);
  expect(trouble.map(({ title }) => title)).toEqual([
    'Rent to Ruth W. not paid',
    'Electricity from JPS not paid'
  ]);
  expect(trouble[0]).toMatchObject({
    detail: 'Pay before February 5 or leave. J$900 was due on December 22',
    path: '/transfer/bills/bill%3Ab1'
  });
  expect(trouble[1].detail).toContain('Cut off since December 23');
});

test('knows who is on the way because of the player', () => {
  provide('emergency', {
    units: () => [{ name: 'Police car', arrivesAt: START + 20 * 60_000 }]
  } as never);
  expect(helpUnderWay(START, START + HOUR)).toEqual([{ name: 'Police car', at: START + 20 * 60_000 }]);
  expect(helpUnderWay(START, START + 60_000)).toEqual([]);
});

test('an appointment that Autopilot has held was not missed', () => {
  const from = clock.now();
  const at = from + 2 * HOUR;
  const event = (title: string) => ({ id: title, title, startsAt: at, endsAt: at + HOUR });
  provide('calendar', { events: () => [event('Tour'), event('Operations review, Dana Whitlock')] } as never);
  phoneTalks.set(
    (s) =>
      void (s.talks = [
        {
          id: 'call_1',
          at,
          about: 'Operations review, Anthropic',
          lines: [{ by: 'bot', text: 'Hi' }]
        } as never
      ])
  );
  clock.advance(5 * HOUR);
  expect(recap(from).missed.map(({ title }) => title)).toEqual(['Tour']);
  phoneTalks.reset();
  provide('calendar', { events: () => [] } as never);
});

test('says what Autopilot has decided in that time', () => {
  const from = clock.now();
  clock.advance(DAY);
  const line = (id: string, status: string, doneAt: number) =>
    ({
      id,
      companyId: 'co_1',
      status,
      doneAt,
      at: doneAt,
      cents: 500,
      what: `Did ${id}.`,
      act: 'answer'
    }) as never;
  autopilot.set((s) => {
    s.pilots = { co_1: { companyId: 'co_1', name: 'Maps' } } as never;
    s.log = [line('a', 'done', clock.now()), line('b', 'left', clock.now()), line('c', 'done', from - HOUR)];
  });
  expect(recap(from).deputies).toMatchObject([
    { name: 'Maps', decided: 1, spentCents: 500, open: 0, did: ['Did a'], appId: 'company' }
  ]);
  autopilot.reset();
});
