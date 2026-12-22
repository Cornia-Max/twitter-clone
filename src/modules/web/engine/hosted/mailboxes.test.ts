import 'fake-indexeddb/auto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { registerModules } from '@/os/api';
import { accountsState, createAccount, switchAccount, updateAccount } from '@/world/accounts';
import { deliverEmail, mail, playerEmail, sendEmail } from '@/world/comms';
import { openAccount } from '@/world/money';
import { dig, ownedDomain, registerDomain, removeDns, setDns, startDomains } from '../domains';
import {
  addAlias,
  boxTrouble,
  createBox,
  editBox,
  isTrusted,
  openMail,
  renewMail,
  startMailboxes
} from './mailboxes';
import type { MailService } from './mailboxes';
import type { PaySource } from '@/contracts/money';
import type { SimAccount } from '@/contracts/identity';

vi.mock('@/mirror', () => ({
  mirror: { domain: () => Promise.resolve({ registered: false }), raw: () => Promise.reject(new Error('no')) }
}));

let stops: (() => void)[] = [];
let source: PaySource;
let service: MailService;
let id = '';
const box = (): SimAccount => accountsState.get().accounts[id];

beforeAll(async () => {
  registerModules([]);
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com', password: 'x' });
  source = {
    accountId: openAccount({
      kind: 'checking',
      institution: 'mercury',
      owner: 'business',
      name: 'Checking',
      holder: 'Alex',
      balanceCents: 100_000
    }).id
  };
  stops = [...startDomains(), ...startMailboxes()];
  await registerDomain('corxlabs.ai', { registrar: 'Namecheap', years: 2, autoRenew: false, privacy: true });
  service = openMail({
    domain: 'corxlabs.ai',
    plan: 'launch',
    trial: true,
    autoRenew: false,
    source,
    orderId: '1',
    paidCents: 0
  });
});
afterAll(() => stops.forEach((stop) => stop()));

const write = (to: string): ReturnType<typeof deliverEmail> =>
  deliverEmail({
    from: { name: 'Bo', email: 'bo@example.com' },
    to: { name: '', email: to },
    subject: 'Hi',
    text: 'x'
  });

it('creates a mailbox that is not on the phone yet and leaves the one in use alone', async () => {
  const made = await createBox(service.id, {
    name: 'CEO',
    displayName: 'Alex Rivera',
    password: 'long-enough'
  });
  expect(made).toMatchObject({ ok: true });
  id = made.ok ? made.account : '';
  expect(box().email).toBe('ceo@corxlabs.ai');
  expect(playerEmail()?.email).toBe('alex@gmail.com');
  expect(await createBox(service.id, { name: 'press', displayName: 'P', password: 'long-enough' })).toEqual({
    ok: false,
    message: 'All mailboxes of this plan are in use. Add one more first.'
  });
});

it('gets mail only while its records are there', () => {
  const domain = ownedDomain('corxlabs.ai')!;
  const records = domain.dns.filter(({ type }) => type === 'MX');
  for (const record of records) removeDns(domain.id, record.id);
  expect(boxTrouble(box())).toContain('MX records');
  expect(write('ceo@corxlabs.ai')).toBeNull();
  switchAccount(id);
  // What the world sends without an address goes to a mailbox that works.
  expect(playerEmail()?.email).toBe('alex@gmail.com');
  for (const { type, name, value, ttl } of records) setDns(domain.id, { type, name, value, ttl });
  expect(dig('corxlabs.ai', 'MX')).toHaveLength(2);
  expect(isTrusted('corxlabs.ai')).toBe(true);
  expect(boxTrouble(box())).toBeNull();
  expect(playerEmail()?.email).toBe('ceo@corxlabs.ai');
  expect(write('ceo@corxlabs.ai')).not.toBeNull();
});

it('writes from the address, knows aliases and forwards', () => {
  const sent = sendEmail({
    from: { name: 'Alex', email: 'ceo@corxlabs.ai' },
    accountId: id,
    to: [{ name: '', email: 'x@y.com' }],
    subject: 's',
    text: 't'
  });
  expect(sent).toMatchObject({ from: { email: 'ceo@corxlabs.ai' }, accountId: id, folder: 'sent' });
  expect(addAlias(service, id, 'press')).toBeNull();
  expect(addAlias(service, id, 'ceo')).toContain('exists already');
  editBox(id, { forwardTo: 'alex@gmail.com', keep: true });
  write('press@corxlabs.ai');
  expect(
    mail.get().items.filter((m) => m.subject === 'Hi' && m.to[0].email === 'alex@gmail.com')
  ).toHaveLength(1);
});

it('sends mail back after the trial and works again when it is renewed', () => {
  clock.advance(31 * DAY);
  expect(boxTrouble(box())).toContain('has ended');
  expect(write('ceo@corxlabs.ai')).toBeNull();
  expect(renewMail(service.id, source)).toEqual({ ok: true });
  expect(write('ceo@corxlabs.ai')).not.toBeNull();
  updateAccount(id, { displayName: 'CEO' });
});
