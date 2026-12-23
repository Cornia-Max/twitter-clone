import 'fake-indexeddb/auto';
import { beforeAll, expect, it, vi } from 'vitest';
import { provide } from '@/kernel/services';
import { createAccount } from '@/world/accounts';
import { rememberActor } from '@/world/actors';
import { actsBeside, factsFrom } from '@/world/autopilot/registry';
import { companies } from '@/world/company';
import { startStripe } from '.';
import { activate, openMerchant } from './account';
import { changeMerchant, flows, getMerchant } from './state';
import type * as Comms from '@/world/comms';
import type { Matter, Pilot } from '@/world/autopilot';

vi.mock('@/mirror', () => ({ mirror: { raw: () => Promise.resolve(null) } }));
vi.mock('@/world/comms', async (original) => ({
  ...(await original<typeof Comms>()),
  playerEmail: () => ({ name: 'Ann Lee', email: 'ann@gmail.com' }),
  deliverEmail: () => undefined
}));

const pilot = { companyId: 'co_maps' } as Pilot;
const matter = {
  id: 'talk:call_1',
  area: 'customers',
  title: 'Dana wants maps',
  actorId: 'act_dana',
  address: 'dana@cedar.com'
} as Matter;
const invoiceAct = () => actsBeside(pilot, matter).find(({ id }) => id === 'invoice');

beforeAll(async () => {
  provide('web', { project: () => undefined, projects: () => [], acceptsMail: () => false } as never);
  companies.set((s) => void (s.items.co_maps = { id: 'co_maps', name: 'Maps' } as never));
  rememberActor({
    id: 'act_dana',
    name: 'Dana Whitlock',
    kind: 'person',
    simulatable: true,
    handles: { email: 'dana@cedar.com' }
  } as never);
  startStripe();
  await createAccount({ service: 'stripe', displayName: 'Ann', email: 'ann@gmail.com' });
});

it('promises no invoice as long as Stripe cannot send one', () => {
  expect(invoiceAct()).toBeUndefined();
  expect(factsFrom(pilot).join('\n')).toMatch(/never promise one/);
});

it('writes the invoice that was agreed on the phone, once', async () => {
  openMerchant({ email: 'ann@gmail.com', name: 'Ann Lee' });
  activate();
  changeMerchant((m) => void (m.companyId = 'co_maps'));
  expect(getMerchant()?.status).toBe('active');
  const input = { cents: 220_000, text: '40 printed hiking maps' };
  const first = await invoiceAct()!.run(input, () => true);
  const again = await invoiceAct()!.run(input, () => true);
  const invoices = Object.values(flows.get().invoices);
  expect(invoices).toHaveLength(1);
  expect(invoices[0]).toMatchObject({ status: 'open', live: true });
  expect(again.path).toBe(first.path);
  expect(() => invoiceAct()!.run({ text: 'Maps' }, () => true)).toThrow('No sum was agreed.');
  expect(() => invoiceAct()!.run({ cents: 9_000, text: 'Maps' }, () => false)).toThrow('Called off.');
});
