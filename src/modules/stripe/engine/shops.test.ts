import 'fake-indexeddb/auto';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { createAccount } from '@/world/accounts';
import { startStripe } from '.';
import { activate, openMerchant } from './account';
import { createSession } from './checkout';
import { createProduct } from './catalog';
import { balance } from './ledger';
import { flows, stripe } from './state';
import type { Till, WebService } from '@/contracts/web';

vi.mock('@/mirror', () => ({ mirror: { raw: () => Promise.resolve(null) } }));
vi.mock('@/brain', () => ({ brainAvailable: () => false, BrainError: class extends Error {}, brain: {} }));

let priceId = '';
let problem: string | undefined;
const till = (): Till => ({
  label: 'Subscribe',
  name: 'Pro',
  priceId,
  amountCents: 900,
  interval: 'month',
  from: 'https://tool.dev/',
  nth: 0,
  way: { kind: 'walk' }
});
let productionId: string | undefined = 'd1';
const buyAt = vi.fn<WebService['buyAt']>((_, __, buyer, at) => {
  const session = createSession(true, {
    items: [{ priceId, quantity: 1 }],
    successUrl: 'https://tool.dev/thanks',
    metadata: {}
  });
  const paid = tryService('billing')!.pay(`https://checkout.stripe.com/c/pay/${session.id}`, buyer, at);
  return Promise.resolve({
    amountCents: paid.amountCents,
    problem: paid.message,
    ...(!paid.ok && { fault: 'card' as const })
  });
});

beforeAll(() => {
  provide('web', {
    project: () => ({ id: 'p1', productionId, defaultHost: 'tool.dev', domains: [] }),
    projects: () => [],
    traffic: () => [{ referrers: { 'google.com': 5 } }],
    tills: () => Promise.resolve({ deploymentId: 'd1', list: problem ? [] : [till()], problem }),
    buyAt
  } as unknown as WebService);
  startStripe();
});

beforeEach(async () => {
  stripe.set((s) => {
    s.merchant = null;
    s.shops = {};
  });
  await createAccount({ service: 'stripe', displayName: 'Ann', email: 'ann@example.com' });
  openMerchant({ email: 'ann@example.com', name: 'Ann Lee' });
  activate();
  const { defaultPriceId } = createProduct(true, { name: 'Pro' }, { amountCents: 900, interval: 'month' });
  priceId = defaultPriceId!;
  problem = undefined;
  buyAt.mockClear();
});

const come = async (payments: number, at = clock.now()): Promise<void> => {
  const ref = `web:p1:${priceId}:${at}`;
  expect(
    tryService('billing')!.collect({ amountCents: 900 * payments, payments, description: 'Pro', ref, at })
  ).toBe(false);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(stripe.get().shops.p1?.line ?? []).toHaveLength(0), 4000);
};

it('sends everybody through the checkout of the site, and books what was really paid', async () => {
  const before = balance(true).totalCents;
  const start = clock.now();
  await come(6);
  expect(buyAt).toHaveBeenCalledTimes(6);
  const mine = flows.get().payments.filter((p) => p.live && p.at >= start - HOUR);
  const paid = mine.filter(({ status }) => status === 'succeeded');
  expect(paid.length).toBeGreaterThan(3);
  expect(balance(true).totalCents - before).toBe(
    paid.reduce((sum, p) => sum + p.amountCents - p.feeCents, 0)
  );
  const customer = flows.get().customers[paid[0].customerId!];
  expect(customer).toMatchObject({ via: 'google.com', seed: expect.any(String) });
  expect(customer.thinksAt).toBeGreaterThan(clock.now());
});

it('sells nothing while the checkout is broken', async () => {
  problem = 'POST https://tool.dev/api/checkout answered 500';
  const count = flows.get().payments.length;
  await come(3);
  expect(buyAt).not.toHaveBeenCalled();
  expect(flows.get().payments).toHaveLength(count);
  expect(stripe.get().shops.p1.turnedAway).toHaveLength(3);
});

it('still books those who came before the site went off', async () => {
  await come(2);
  const booked = (): number =>
    flows.get().payments.filter(({ status }) => status === 'succeeded').length +
    flows.get().crowds.reduce((sum, { count }) => sum + count, 0);
  const before = booked();
  buyAt.mockClear();
  productionId = undefined;
  await come(20);
  productionId = 'd1';
  expect(buyAt).not.toHaveBeenCalled();
  expect(booked() - before).toBe(20);
});

it('counts a crowd and lets it renew', async () => {
  await come(500);
  expect(buyAt).toHaveBeenCalledTimes(30);
  const crowd = flows.get().crowds.find((c) => c.priceId === priceId)!;
  expect(crowd.count).toBe(500 - 30 - 300);
  expect(crowd.nextAt - clock.now()).toBeGreaterThan(27 * DAY);
});
