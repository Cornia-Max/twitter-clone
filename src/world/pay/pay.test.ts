import { beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { actors, rememberActor } from '../actors';
import { charge, money, openAccount } from '../money';
import { askForMoney, withoutCommand } from './asks';
import { keepDetails, payDetails, waysOf } from './accounts';
import { openPayRoom, paid, rememberPlace, sent, startReactions, unsent } from './arrive';
import { keepMeans, meansOf } from './means';
import { failingAba, harmless, passesAba, passesIban, realNumbers } from './numbers';
import { askOnCard, isSettled } from './requests';
import { showBalance } from './shown';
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

it.each([
  ['021000021 / 1234567890', 'routing'],
  ['0210-0002-1 is my routing', 'routing'],
  ['021 000 021', 'routing'],
  ['de89370400440532013000 thanks', 'iban'],
  ['DE89.3704.0044.0532.0130.00', 'iban'],
  ['4242.4242.4242.4242', 'card'],
  ['4111 1111 1111 1111 12/27 123', 'card'],
  ['card:378282246310005', 'card']
])('knows %s for a real number', (text, kind) => {
  expect(realNumbers(text).map((hit) => hit.kind)).toEqual([kind]);
  expect(realNumbers(harmless(text))).toEqual([]);
});

it('lets links, posts, orders, phone numbers and ZIP codes through', () => {
  for (let i = 0; i < 2000; i++) {
    const id = `18934${String(56789012345603 + i * 7919).slice(-14)}`;
    expect(realNumbers(`look at this https://x.com/AnthropicAI/status/${id} and ${id}`)).toEqual([]);
  }
  for (const text of [
    'Your order 1234567890128 shipped',
    'https://discord.com/channels/4242424242424242/4111111111111111',
    'call me at (512) 555-0177 or ship to 10001-1234',
    'tax number 12-3456789, my bank wants it',
    'gb29 is the bus to the bank'
  ])
    expect(realNumbers(text)).toEqual([]);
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

/** The first of many who can be paid all of these ways. */
const payee = (...ways: PayWay[]): Actor =>
  Array.from({ length: 60 }, (_, i) =>
    person(`p${i}`, `Robin Vale ${i}`, 'Austin, Texas, United States', 'Freelance designer')
  ).find((actor) => ways.every((way) => waysOf(actor).includes(way)))!;
const askOf = (actor: Actor, way: PayWay) =>
  Object.values(pay.get().asks).filter((ask) => ask.actorId === actor.id && ask.way === way);

it.each([
  "don't zelle me at robin@mail.example, that one got hacked",
  'my email is robin@mail.example and I never use zelle',
  'somebody asked me to zelle 5125550142, total scam',
  'write to robin@mail.example. zelle is fine for me too'
])('offers no account where none is offered: %s', (text) => {
  expect(findPayables(text, 'dana')).toEqual([]);
});
it.each(['zelle me at robin@mail.example, $40', '$40 to robin@mail.example on zelle please'])(
  'finds the account in: %s',
  (text) => {
    expect(findPayables(text)).toMatchObject([
      { way: 'zelle', handle: 'robin@mail.example', amountCents: 4_000 }
    ]);
  }
);

it('leaves a command out of what somebody says, but no link', () => {
  expect(withoutCommand('sure thing\npaypal: concert ticket, 40 usd')).toBe('sure thing');
  expect(withoutCommand('here: https://paypal.me/robin')).toBe('here: https://paypal.me/robin');
});

it('a page on Stripe is only paid through that page', () => {
  const robin = payee('zelle', 'link');
  askForMoney(robin.id, { way: 'link', amountCents: 12_000, what: 'the logo' });
  paid({ id: 'payment:1', actorId: robin.id, cents: 5_000, way: 'zelle', at: clock.now() });
  paid({ id: 'payment:2', actorId: robin.id, cents: 12_000, way: 'zelle', at: clock.now() });
  const [link] = askOf(robin, 'link');
  expect(link.paid).toBeUndefined();
  paid({ id: 'stripe:1', actorId: robin.id, cents: 12_000, way: 'link', key: link.key, at: clock.now() });
  expect(isSettled(askOf(robin, 'link')[0])).toBe(true);
});

it('every card knows its own payment, also the second one through the same account', () => {
  const robin = payee('zelle');
  const first = askForMoney(robin.id, { way: 'zelle', amountCents: 4_000, what: 'the ticket' })!;
  const then = clock.now();
  const [ticket] = askOf(robin, 'zelle');
  sent({ id: 'payment:1', actorId: robin.id, cents: 4_000, way: 'zelle', key: ticket.key, at: then });
  expect(askOf(robin, 'zelle')[0].sent?.cents).toBe(4_000);
  paid({ id: 'payment:1', actorId: robin.id, cents: 4_000, way: 'zelle', key: ticket.key, at: then });
  expect(askOf(robin, 'zelle')[0].sent).toBeUndefined();
  vi.advanceTimersByTime(HOUR);
  const second = askForMoney(robin.id, { way: 'zelle', amountCents: 4_000, what: 'dinner' })!;
  const [old] = findPayables(first, robin.id, then);
  const [now] = findPayables(second, robin.id, clock.now());
  expect([old.what, now.what]).toEqual(['the ticket', 'dinner']);
  expect(askOnCard(old, then)?.paid?.cents).toBe(4_000);
  expect(askOnCard(now, clock.now())?.paid).toBeUndefined();
});

it('takes a request in parts, and a payment that was called off back', () => {
  const robin = payee('zelle');
  askForMoney(robin.id, { way: 'zelle', amountCents: 12_000, what: 'the logo' });
  const money = { actorId: robin.id, way: 'zelle' as const, at: clock.now() };
  sent({ ...money, id: 'payment:1', cents: 12_000, leavesAt: clock.now() + HOUR });
  unsent('payment:1');
  expect(askOf(robin, 'zelle')[0].sent).toBeUndefined();
  paid({ ...money, id: 'payment:2', cents: 5_000 });
  expect(isSettled(askOf(robin, 'zelle')[0])).toBe(false);
  paid({ ...money, id: 'payment:3', cents: 7_000 });
  expect(isSettled(askOf(robin, 'zelle')[0])).toBe(true);
});

it('keeps an account that was handed out, whatever becomes of the person', () => {
  const robin = payee('zelle', 'paypal');
  askForMoney(robin.id, { way: 'zelle', amountCents: 4_000 });
  const before = payDetails(robin);
  actors.set((s) => {
    s.byId[robin.id].handles = { phone: '+1 305 555 0100', email: 'new@mail.example' };
    s.byId[robin.id].location = 'Hamburg, Germany';
  });
  expect(payDetails(actors.get().byId[robin.id])).toMatchObject({
    zelle: before.zelle,
    payPal: before.payPal,
    bank: before.bank
  });
});

it('gives no two people the same number', () => {
  const numbers = new Set<string>();
  let count = 0;
  for (let i = 0; i < 400; i++) {
    const actor = person(`n${i}`, `Sam Holt ${i}`, 'Austin, Texas, United States');
    keepDetails(actor);
    const { zelle } = payDetails(actor);
    if (!zelle) continue;
    numbers.add(zelle);
    count++;
  }
  expect(count).toBeGreaterThan(200);
  expect(numbers.size).toBe(count);
});

it('shows what somebody really has, the same every time', () => {
  const robin = person('robin', 'Robin Vale', 'Austin, Texas, United States', 'Nurse');
  const has = meansOf('robin');
  expect(has).toBeGreaterThan(0);
  const text = showBalance('robin');
  keepMeans('robin');
  expect(meansOf('robin')).toBe(has);
  expect(readable(text)).toContain('Robin Vale');
  paid({ id: 'payment:1', actorId: robin.id, cents: 5_000, way: 'zelle', at: clock.now() });
  expect(meansOf('robin')).toBe(has + 5_000);
  expect(Object.values(pay.get().shown)[0].cents).toBe(has);
});

it('tells it again when nobody could answer', async () => {
  person('dana', 'Dana Whitlock', 'Austin, Texas, United States');
  rememberPlace('dana', 'test', 'room');
  const told: string[] = [];
  const stops = [
    startReactions(),
    openPayRoom('test', ({ happened }) => {
      told.push(happened);
      return told.length < 3 ? { retryIn: MINUTE } : undefined;
    })
  ];
  paid({ id: 'payment:1', actorId: 'dana', cents: 5_000, way: 'zelle', at: clock.now() });
  for (let i = 0; i < 8; i++) {
    vi.advanceTimersByTime(MINUTE);
    runDueTasks(clock.now());
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(10);
  }
  expect(told).toHaveLength(3);
  expect(new Set(told).size).toBe(1);
  stops.forEach((stop) => stop());
});

it('says to everybody what a shared wallet is good for, in place of the bare link', () => {
  openAccount({ institution: 'chase', kind: 'checking', name: 'Total Checking', balanceCents: 100_000 });
  const { slug } = shareWallet({ accountIds: [], owner: 'personal', withBalance: false });
  const seen = readable(`here you go ${walletUrl(slug)}`);
  expect(seen).toContain('straight from their own bank app');
  expect(seen).not.toContain('wallet.google.com');
});
