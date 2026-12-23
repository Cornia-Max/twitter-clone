import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { accountsState, createAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { deskBehind } from '@/world/desks';
import { credit, money, openAccount } from '@/world/money';
import { accountLabel } from '@/world/pay/wallets';
import { player } from '@/world/player';
import { startBank } from './index';
import { bank } from './state';
import type { Ability } from '@/contracts/actors';

vi.mock('@/brain', () => ({
  brain: { json: vi.fn() },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

let stops: (() => void)[] = [];
beforeEach(async () => {
  for (const slice of [money, bank, mail, player, accountsState]) slice.reset();
  slices.importAll({ scheduler: { tasks: {} } });
  vi.useFakeTimers({ now: Date.UTC(2026, 5, 1, 16), toFake: ['Date'] });
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '1996-02-02',
      phone: '(876) 555-0142',
      carrier: 'Digicel',
      home: {
        lat: 17.98,
        lon: -76.79,
        city: 'Kingston',
        region: 'Surrey',
        country: 'Jamaica',
        countryCode: 'JM',
        timezone: 'America/Jamaica'
      },
      startingCapitalCents: 0,
      createdAt: Date.now(),
      setupComplete: true
    } as never;
  });
  await createAccount({ service: 'google', displayName: 'Alex', email: 'alex@gmail.com' });
  stops = startBank();
});
afterEach(() => {
  for (const stop of stops) stop();
  vi.useRealTimers();
});

const at = (name: string) => deskBehind({ name, kind: 'bank' })!;
const can = (name: string, id: string): Ability | undefined =>
  at(name).abilities!().find((one) => one.id === id);
const accounts = () => Object.values(money.get().accounts);

it('opens an account at the counter of a bank of the town, with a card, and sends money home', async () => {
  const chase = openAccount({ kind: 'checking', institution: 'chase', name: 'Chase Total Checking' });
  const sign = 'National Commercial Bank';
  expect(at(sign).facts!()).toMatch(/no account at this bank yet[\s\S]*photo ID/);
  expect(can(sign, 'send_money_home')).toBeUndefined();

  expect(await can(sign, 'open_bank_account')!.run({ text: 'checking' })).toContain(
    'opened a checking account'
  );
  const account = accounts().find(({ institution }) => institution === 'ncb')!;
  expect(mail.get().items[0].text).toContain(account.number);
  // The same house under its short name.
  expect(at('NCB').facts!()).toContain('is a customer');
  expect(can('NCB', 'open_bank_account')!.what).toContain('text: savings');

  await can(sign, 'give_bank_card')!.run({});
  expect(can(sign, 'give_bank_card')).toBeUndefined();
  // Both in one step.
  expect(await can(sign, 'open_bank_account')!.run({ text: 'savings with card' })).toContain('handed out');
  expect(Object.values(money.get().cards)).toHaveLength(2);
  const second = accounts().find(({ institution, kind }) => institution === 'ncb' && kind === 'savings')!;
  await can(sign, 'close_bank_account')!.run({ text: second.number.slice(-4) });
  const card = Object.values(money.get().cards).find(({ accountId }) => accountId === account.id)!;
  expect(card.label).toBe('NCB Debit');
  await can(sign, 'replace_bank_card')!.run({ text: card.last4 });
  expect(Object.values(money.get().cards).filter(({ frozen }) => !frozen)).toHaveLength(1);

  credit({ accountId: account.id, amountCents: 90_000, merchant: 'Transfer', category: 'transfer' });
  const send = can(sign, 'send_money_home')!;
  expect(send.allow!({ amount: 5000 })).toContain('does not hold');
  await send.run({ amount: 400, text: chase.number.slice(-4) });
  vi.setSystemTime(clock.now() + 6 * DAY);
  runDueTasks(clock.now());
  expect(money.get().accounts[account.id].balanceCents).toBe(50_000);
  expect(money.get().accounts[chase.id].balanceCents).toBe(40_000);
});

it('takes the first payment at once from another bank, and says so when that bank declines it', async () => {
  const chase = openAccount({ kind: 'checking', institution: 'chase', name: 'Chase Total Checking' });
  credit({ accountId: chase.id, amountCents: 50_000, merchant: 'Deposit', category: 'transfer' });
  const open = can('NCB', 'open_bank_account')!;
  expect(open.what).toMatch(/At least J\$10,000 \(about \$\d\d\)/);
  expect(at('NCB').facts!()).toMatch(/first payment into it is at least J\$10,000/);
  expect(await open.run({ text: 'savings with card', amount: 200 })).toMatch(/\$200.* came in from/);
  const balance = (kind: string) =>
    accounts().find((one) => one.institution === 'ncb' && one.kind === kind)!.balanceCents;
  expect(balance('savings')).toBe(20_000);
  expect(money.get().accounts[chase.id].balanceCents).toBe(30_000);
  expect(mail.get().items[0].text).toMatch(/First payment: \$200/);

  expect(await can('NCB', 'open_bank_account')!.run({ text: 'checking', amount: 9000 })).toContain(
    'declined'
  );
  expect(balance('checking')).toBe(0);
  expect(mail.get().items[0].text).not.toContain('First payment');
});

it('names a bank by its sign, closes only what is empty, and leaves Chase to its own people', async () => {
  await can('Sagicor Bank', 'open_bank_account')!.run({ text: 'savings' });
  const [account] = accounts();
  expect(account).toMatchObject({ institution: 'sagicor-bank', kind: 'savings' });
  expect(accountLabel(account)).toMatch(/^Sagicor bank savings account/i);
  // Sent by post it is really there some days later, and nobody sends a second one.
  await can('Sagicor Bank', 'give_bank_card')!.run({ text: `${account.number.slice(-4)}, by post` });
  expect(Object.values(money.get().cards)).toHaveLength(0);
  expect(can('Sagicor Bank', 'give_bank_card')).toBeUndefined();
  expect(at('Sagicor Bank').facts!()).toContain('A card is on its way');
  vi.setSystemTime(clock.now() + 14 * DAY);
  runDueTasks(clock.now());
  expect(mail.get().items[0].text).toContain('came with the post today');
  expect(Object.values(money.get().cards)).toMatchObject([
    { accountId: account.id, label: 'Sagicor Bank Debit' }
  ]);
  await can('Sagicor Bank', 'close_bank_account')!.run({ text: account.number.slice(-4) });
  expect(accounts()[0].status).toBe('closed');
  expect(Object.values(money.get().cards)[0].frozen).toBe(true);
  expect(at('Chase Bank').id).toBe('chase.service');
  expect(deskBehind({ name: 'Corner Shop', kind: 'shop' })).toBeUndefined();
});
