import 'fake-indexeddb/auto';
import { beforeAll, expect, it, vi } from 'vitest';
import { BrainError } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide, tryService } from '@/kernel/services';
import { createAccount } from '@/world/accounts';
import { buyerAt } from '@/world/fans';
import { startStripe } from '.';
import { activate, openMerchant } from './account';
import { createProduct } from './catalog';
import { createSession } from './checkout';
import { flows } from './state';
import type * as Comms from '@/world/comms';
import type { Email } from '@/contracts/comms';

const { json, sent } = vi.hoisted(() => ({
  json: vi.fn<(call: { prompt: string }) => Promise<unknown>>(),
  sent: [] as unknown[]
}));

vi.mock('@/mirror', () => ({ mirror: { raw: () => Promise.resolve(null) } }));
vi.mock('@/brain', () => ({
  brainAvailable: () => true,
  BrainError: class extends Error {
    constructor(public problem: string) {
      super(problem);
    }
  },
  brain: { json }
}));
vi.mock('@/world/comms', async (original) => ({
  ...(await original<typeof Comms>()),
  playerEmail: () => ({ name: 'Ann Lee', email: 'ann@gmail.com' }),
  deliverEmail: (mail: unknown) => void sent.push(mail)
}));

beforeAll(async () => {
  provide('web', { project: () => undefined, projects: () => [], acceptsMail: () => false } as never);
  startStripe();
  await createAccount({ service: 'stripe', displayName: 'Ann', email: 'ann@gmail.com' });
  openMerchant({ email: 'ann@gmail.com', name: 'Ann Lee' });
  activate();
});

let n = 0;
/** Somebody whose card works buys the plan. */
function subscribe(priceId: string): string {
  for (; ; n++) {
    const items = [{ priceId, quantity: 1 }];
    const session = createSession(true, { items, successUrl: 'https://tool.dev/', metadata: {} });
    const buyer = { seed: `buyer:${n}`, name: `Kim ${n}`, email: `kim${n}@gmail.com` };
    const { ok } = tryService('billing')!.pay(
      `https://checkout.stripe.com/c/pay/${session.id}`,
      buyer,
      clock.now()
    );
    if (!ok) continue;
    n++;
    return flows.get().payments[0].customerId!;
  }
}

it('does what a customer decides once, on the day they were told it is', async () => {
  const { defaultPriceId } = createProduct(true, { name: 'Pro' }, { amountCents: 900, interval: 'month' });
  const customerId = subscribe(defaultPriceId!);
  json.mockImplementation(async ({ prompt }) => {
    if (!prompt.includes('<p1>')) return { people: [] };
    // Long enough for a second round to begin meanwhile.
    await new Promise((done) => setTimeout(done, 30));
    const mail = { subject: 'No link', mail: 'Where is my link?', disputeClaim: 'I paid and got nothing.' };
    const cancels = { thoughts: 'Got nothing.', cancels: true, cancelReason: '' };
    return { people: [{ ref: 'p1', disputeReason: 'product_not_received', ...cancels, ...mail }] };
  });
  clock.advance(8 * DAY);
  runDueTasks(clock.now());
  const letters = (): Email[] => (sent as Email[]).filter((m) => m.subject === 'No link');
  await vi.waitFor(() => expect(letters()).toHaveLength(1));
  await new Promise((done) => setTimeout(done, 100));

  const mine = json.mock.calls.filter(([{ prompt }]) => prompt.includes('Kim'));
  expect(mine).toHaveLength(1);
  const [mail, again] = letters();
  expect(again).toBeUndefined();
  expect(mine[0][0].prompt).toContain(`Today is ${new Date(mail.at).toDateString()}.`);

  const { subscriptions, disputes, customers } = flows.get();
  const sub = Object.values(subscriptions).find((s) => s.customerId === customerId);
  expect(sub?.cancelAtPeriodEnd).toBe(true);
  expect(Object.values(disputes)).toHaveLength(1);
  expect(Object.values(disputes)[0]).toMatchObject({ reason: 'product_not_received' });
  expect(customers[customerId].thinksAt).toBeGreaterThan(mail.at + 2 * DAY);
});

it('comes back to customers nobody could be asked about', async () => {
  const { defaultPriceId } = createProduct(true, { name: 'Pro' }, { amountCents: 900, interval: 'month' });
  const customerId = subscribe(defaultPriceId!);
  json.mockRejectedValue(new BrainError('refused', 'No'));
  clock.advance(8 * DAY);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(flows.get().customers[customerId].thinksAt).toBeGreaterThan(clock.now()));
  expect(flows.get().customers[customerId].thoughtAt).toBeUndefined();
});

it('knows a customer by the address they paid with, and nobody else', () => {
  const { defaultPriceId } = createProduct(
    true,
    { name: 'Tide chart' },
    { amountCents: 400, interval: 'month' }
  );
  const id = subscribe(defaultPriceId!);
  const customer = flows.get().customers[id];
  const found = buyerAt(` ${customer.email.toUpperCase()}`);
  expect(found?.person.name).toBe(customer.name);
  expect(found?.story).toContain('Tide chart');
  expect(buyerAt(customer.email)?.person.id).toBe(found?.person.id);
  expect(buyerAt('stranger@gmail.com')).toBeUndefined();
});
