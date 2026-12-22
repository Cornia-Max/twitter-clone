import { beforeEach, expect, it, vi } from 'vitest';
import { actors, rememberActor } from '../actors';
import { charge, money, openAccount } from '../money';
import { askForMoney } from './asks';
import { payDetails, waysOf } from './accounts';
import { paid } from './arrive';
import { failingAba, harmless, passesAba, passesIban, realNumbers } from './numbers';
import { pay } from './state';
import { findPayables, saysOnly } from './text';
import { cashOf, reportTransit } from './total';
import { endWallet, noticeWallets, readable, shareWallet, walletCents, walletUrl } from './wallets';
import type { Actor } from '@/contracts/actors';
import type { PayWay } from '@/contracts/pay';

const person = (id: string, name: string, location: string, occupation?: string): Actor =>
  rememberActor({
    id,
    kind: 'persona',
    name,
    location,
    occupation,
    real: false,
    simulatable: true,
    handles: { email: `${id}@mail.example` },
    interests: [],
    voice: 'dry',
    traits: {
      warmth: 0.5,
      skepticism: 0.5,
      humor: 0.5,
      generosity: 0.5,
      techSavvy: 0.5,
      temper: 0.5,
      activity: 0.5
    },
    reach: 100,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 4, 5, 15), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  for (const slice of [pay, money, actors]) slice.reset();
});

it('gives everybody the same details every time, and none that would work in reality', () => {
  const places = [
    'Austin, Texas, United States',
    'Hamburg, Germany',
    'Kingston, Jamaica',
    'Leeds, United Kingdom'
  ];
  for (const [i, place] of places.entries()) {
    const actor = person(`a${i}`, `Person ${i}`, place);
    const { bank } = payDetails(actor);
    expect(payDetails(actor)).toEqual(payDetails(actor));
    for (const [, value] of bank!.lines) {
      expect(passesAba(value.replace(/\D/g, ''))).toBe(false);
      expect(passesIban(value)).toBe(false);
    }
  }
});

it.each<PayWay>(['zelle', 'bank', 'paypal', 'link', 'invoice'])(
  'reads back what somebody wrote: %s',
  (way) => {
    // Only some people take cards, and always the same ones: one of these does.
    const dana = ['dana', 'dana2', 'dana3', 'dana4', 'dana5', 'dana6', 'dana7', 'dana8', 'dana9']
      .map((id) => person(id, 'Dana Whitlock', 'Austin, Texas, United States', 'Freelance designer'))
      .find((actor) => waysOf(actor).includes(way))!;
    const text = askForMoney(dana.id, { way, amountCents: 45_050, what: 'the logo' });
    expect(text).toBeTruthy();
    const [found, ...more] = findPayables(`Here you go\n${text}`);
    expect(more).toEqual([]);
    expect(found).toMatchObject({ way, actorId: dana.id, name: 'Dana Whitlock', amountCents: 45_050 });
    expect(saysOnly(text!, findPayables(text!))).toBe(way === 'zelle' || way === 'bank');
  }
);

it('finds nothing to pay in ordinary words', () => {
  expect(findPayables('I use zelle sometimes, or paypal. $40?')).toEqual([]);
});

it('keeps real numbers out, and leaves those of this world alone', () => {
  const real = 'my iban is DE89 3704 0044 0532 0130 00, card 4111 1111 1111 1111';
  expect(realNumbers(real).map(({ kind }) => kind)).toEqual(['iban', 'card']);
  expect(realNumbers('routing number 021000021')).toHaveLength(1);
  expect(realNumbers('routing number 021000021', (digits) => digits === '021000021')).toEqual([]);
  expect(realNumbers(harmless(real))).toEqual([]);
  expect(passesAba(failingAba('021000021'))).toBe(false);
});

it('tells somebody once that money arrived', () => {
  person('dana', 'Dana Whitlock', 'Austin, Texas, United States');
  askForMoney('dana', { way: 'zelle', amountCents: 45_000 });
  const arrival = { id: 'payment:1', actorId: 'dana', cents: 45_000, way: 'zelle' as const, at: Date.now() };
  paid(arrival);
  paid(arrival);
  expect(pay.get().got.dana.cents).toBe(45_000);
  expect(Object.values(pay.get().asks)[0].paid?.cents).toBe(45_000);
});

it('counts all cash, also what is between two accounts', () => {
  const chase = openAccount({
    institution: 'chase',
    kind: 'checking',
    name: 'Total Checking',
    balanceCents: 100_000
  });
  openAccount({ institution: 'paypal', kind: 'wallet', name: 'PayPal balance', balanceCents: 2_500 });
  openAccount({ institution: 'chase', kind: 'credit', name: 'Freedom', creditLimitCents: 500_000 });
  expect(cashOf('personal').totalCents).toBe(102_500);
  const stop = reportTransit('test', () => [
    { accountId: chase.id, cents: 1_234, arrivesAt: Date.now() + 1000, from: 'PayPal' }
  ]);
  expect(cashOf('personal').totalCents).toBe(103_734);
  stop?.();
});

it('shows a shared wallet as it is until it ends, then as it was', () => {
  const chase = openAccount({
    institution: 'chase',
    kind: 'checking',
    name: 'Total Checking',
    balanceCents: 100_000
  });
  const quiet = shareWallet({ accountIds: [], owner: 'personal', withBalance: false });
  const open = shareWallet({ accountIds: [chase.id], owner: 'personal', withBalance: true });
  noticeWallets(walletUrl(open.slug), { where: '#general', public: true, actorIds: [] });
  expect(pay.get().wallets[open.slug]).toMatchObject({ where: '#general', public: true });
  charge({ source: { accountId: chase.id }, amountCents: 10_000, merchant: 'Shop', category: 'other' });
  expect(walletCents(pay.get().wallets[open.slug])).toBe(90_000);
  expect(readable(walletUrl(open.slug))).toContain('$900.00');
  expect(readable(walletUrl(quiet.slug))).not.toContain('$900.00');
  endWallet(open.slug);
  charge({ source: { accountId: chase.id }, amountCents: 10_000, merchant: 'Shop', category: 'other' });
  expect(walletCents(pay.get().wallets[open.slug])).toBe(90_000);
});
