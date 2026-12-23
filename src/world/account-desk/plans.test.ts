import { beforeEach, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { rememberActor } from '../actors';
import { money, openAccount, subscribe } from '../money';
import { persona } from '../personas';
import { customers } from './files';
import { agreedPrice, keepPrices, planChanges } from './plans';
import type { Actor } from '@/contracts/actors';

let maker: Actor;
beforeEach(() => {
  maker = rememberActor({
    ...persona('x'),
    id: 'org:x.com',
    kind: 'org',
    name: 'X',
    website: 'https://x.com',
    handles: { email: 'support@x.com' }
  });
  const now = clock.now();
  const plan = (id: string, merchant: string) => ({
    id,
    merchant,
    plan: `${merchant} plan`,
    amountCents: 800,
    interval: 'month' as const,
    source: { cardId: 'c' },
    category: 'software' as const,
    startedAt: now,
    nextAt: now + 30 * DAY,
    status: 'active' as const,
    failedAttempts: 0
  });
  money.set((s) => {
    s.subscriptions = { a: plan('a', 'X Corp.'), b: plan('b', 'Netflix') };
  });
});

it('lets whoever sells a plan change that plan, and nobody else’s', () => {
  const list = planChanges(maker, []);
  expect(list.map(({ id }) => id)).toEqual(['free_time_on_plan', 'lower_plan_price']);
  const heard: number[] = [];
  const stop = bus.on('money.subscription', ({ subscription }) => void heard.push(subscription.amountCents));
  const before = money.get().subscriptions.a.nextAt;
  list[0].run({ amount: 2 });
  stop();
  expect(money.get().subscriptions.a.nextAt).toBeGreaterThan(before + 55 * DAY);
  expect(pendingTasks('money.renew')[0].at).toBe(money.get().subscriptions.a.nextAt);
  expect(heard).toEqual([0, 0]);
  list[1].run({ amount: 25 });
  expect(money.get().subscriptions.a.amountCents).toBe(600);
  expect(money.get().subscriptions.b.amountCents).toBe(800);
  expect(list[1].allow?.({ amount: 90 })).not.toBe(true);
});

it('keeps a price that was agreed before the plan was taken', () => {
  money.set((s) => {
    s.subscriptions = {};
    s.txns = [];
  });
  customers.reset();
  const offer = planChanges(maker, []).find(({ id }) => id === 'price_for_new_plan')!;
  offer.run({ amount: 25, text: 'Premium' });
  expect(agreedPrice('X Corp.', 800)).toBe(600);
  expect(agreedPrice('Netflix', 800)).toBe(800);
  const accountId = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Everyday',
    balanceCents: 10_000
  }).id;
  const stop = keepPrices();
  const taken = subscribe({
    merchant: 'X Corp.',
    plan: 'Premium',
    amountCents: 800,
    interval: 'month',
    source: { accountId },
    category: 'software'
  });
  stop();
  expect(taken.ok && money.get().subscriptions[taken.subscription.id].amountCents).toBe(600);
  expect(money.get().accounts[accountId].balanceCents).toBe(9400);
  expect(agreedPrice('X Corp.', 800)).toBe(800);
});
