import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { accountsState, createAccount, currentAccount, restrictAccount } from '@/world/accounts';
import { mail } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { holdings } from '@/world/holdings';
import { money, openAccount } from '@/world/money';
import { book } from './book';
import { newYorkTime } from './calendar';
import {
  apply,
  broker,
  cancel,
  cashAccount,
  check,
  deposit,
  funds,
  heldShares,
  place,
  processOrders,
  settle,
  startBroker,
  withdraw
} from './broker';
import { companyIdOf } from './register';
import { checkCorporateActions, payTax, startYearly, taxes, yearSoFar } from './yearly';
import type { MarketQuote } from '@/contracts/mirror';

let price: number;
let bank: string;
let now: number;

const quote = (): MarketQuote => ({
  symbol: 'NVDA',
  name: 'NVIDIA Corporation',
  exchange: 'NASDAQ',
  currency: 'USD',
  kind: 'stock',
  price,
  regular: price,
  previousClose: 100,
  at: now,
  volume: 39_000_000,
  day: []
});

const total = (): number =>
  Object.values(money.get().accounts).reduce((sum, a) => sum + a.balanceCents, 0) +
  broker
    .get()
    .transfers.reduce(
      (sum, t) =>
        sum +
        t.feeCents +
        (t.status === 'pending' && (t.method === 'wire' || t.kind === 'withdrawal') ? t.cents : 0),
      0
    );

async function pass(ms: number): Promise<void> {
  now += ms;
  book.reset();
  await runDue();
}
async function runDue(): Promise<void> {
  while (runDueTasks(now)) await new Promise((done) => setTimeout(done, 0));
}
async function trade(): Promise<void> {
  now += 2000;
  book.reset();
  await processOrders(now);
}
/** The quote the app has on screen while the player types. */
async function look(): Promise<void> {
  book.set((s) => void (s.quotes.NVDA = { ...quote(), fetchedAt: Date.now() }));
}

const ticket = { symbol: 'NVDA', name: 'NVIDIA', side: 'buy' as const, type: 'market' as const };

beforeEach(async () => {
  for (const slice of [broker, money, accountsState, mail, book, holdings, headlines, taxes]) slice.reset();
  now = newYorkTime(2026, 12, 22, 11 * 60);
  price = 100;
  vi.spyOn(clock, 'now').mockImplementation(() => now);
  vi.spyOn(mirror, 'quotes').mockImplementation(async () => [quote()]);
  vi.spyOn(mirror, 'priceHistory').mockResolvedValue(null);
  vi.spyOn(mirror, 'listedCompany').mockResolvedValue({ symbol: 'NVDA', sharesOutstanding: 1000 });
  startBroker();
  startYearly();
  await createAccount({ service: 'robinhood', displayName: 'Alex' });
  bank = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: 100_000_000
  }).id;
  apply({
    legalName: 'Alex Rivera',
    phone: '',
    birthday: '1998-04-12',
    address: '',
    taxId: '',
    employment: '',
    experience: '',
    goal: '',
    income: ''
  });
  await pass(5 * MINUTE);
  await look();
});
afterEach(() => {
  vi.restoreAllMocks();
  bus.clear();
});

describe('cash', () => {
  it('lets only part of a fresh deposit be spent and none of it leave', async () => {
    const before = total();
    expect(deposit(bank, 1_000_000, 'ach').ok).toBe(true);
    expect(cashAccount()?.balanceCents).toBe(1_000_000);
    expect(funds()).toMatchObject({ buyingPower: 100_000, withdrawable: 0 });
    expect(total()).toBe(before);
    await pass(7 * DAY);
    expect(funds()).toMatchObject({ buyingPower: 1_000_000, withdrawable: 1_000_000 });
  });

  it('keeps wired money in sight while it travels', async () => {
    const before = total();
    deposit(bank, 30_000_000, 'wire');
    expect(cashAccount()?.balanceCents).toBe(0);
    expect(total()).toBe(before);
    await pass(3 * HOUR);
    expect(funds().buyingPower).toBe(30_000_000);
    expect(total()).toBe(before);
  });

  it('refuses what is not there', () => {
    expect(deposit(bank, 500_000_000, 'wire')).toMatchObject({ ok: false, title: 'Transfer declined' });
    expect(deposit(bank, 6_000_000, 'ach')).toMatchObject({ ok: false, title: 'Daily limit reached' });
    expect(withdraw(bank, 5000, 'ach').ok).toBe(false);
  });

  it('takes a deposit back when the bank account was frozen, and limits the account', () => {
    const result = deposit(bank, 50_000, 'ach');
    money.set((s) => void (s.accounts[bank].status = 'frozen'));
    if (result.ok) settle(result.transfer.id, now);
    expect(cashAccount()?.balanceCents).toBe(0);
    expect(money.get().accounts[bank].balanceCents).toBe(100_000_000);
    expect(currentAccount('robinhood')?.restriction?.kind).toBe('limited');
  });

  it('returns a withdrawal to the bank and charges the instant fee once', async () => {
    deposit(bank, 10_000_000, 'wire');
    await pass(3 * HOUR);
    const before = total();
    expect(withdraw(bank, 1_000_000, 'instant').ok).toBe(true);
    expect(cashAccount()?.balanceCents).toBe(10_000_000 - 1_017_500);
    await pass(HOUR);
    expect(total()).toBe(before);
    expect(money.get().accounts[bank].balanceCents).toBe(100_000_000 - 10_002_500 + 1_000_000);
  });
});

describe('trading', () => {
  beforeEach(async () => {
    deposit(bank, 10_000_000, 'wire');
    await pass(3 * HOUR);
    await look();
  });

  it('buys, sells and accounts for every cent', async () => {
    const start = cashAccount()!.balanceCents;
    expect(place({ ...ticket, shares: 10 }).ok).toBe(true);
    expect(funds().buyingPower).toBe(start - 105_000);
    await trade();
    const [order] = broker.get().orders;
    expect(order.state).toBe('filled');
    expect(heldShares('NVDA')).toBe(10);
    expect(cashAccount()!.balanceCents).toBe(start - order.fills[0].cents);
    expect(funds().inOrders).toBe(0);
    price = 130;
    await look();
    expect(place({ ...ticket, side: 'sell', shares: 4 }).ok).toBe(true);
    await trade();
    expect(heldShares('NVDA')).toBe(6);
    const [gain] = broker.get().gains;
    expect(gain.proceedsCents - gain.costCents).toBeGreaterThan(11_900);
    expect(cashAccount()!.balanceCents).toBe(start - order.fills[0].cents + gain.proceedsCents);
    expect(funds().unsettled).toBe(gain.proceedsCents);
    expect(holdings.get().items[companyIdOf('NVDA')]).toMatchObject({
      shares: 6,
      share: 0.006,
      control: false
    });
  });

  it('checks buying power, shares, prices and hours', () => {
    expect(place({ ...ticket, shares: 5000 })).toMatchObject({ ok: false, title: 'Not Enough Buying Power' });
    expect(place({ ...ticket, side: 'sell', shares: 1 })).toMatchObject({ title: 'Not Enough Shares' });
    expect(check({ ...ticket, type: 'limit', shares: 1.5, limit: 90 })).toMatchObject({
      title: 'Whole shares only'
    });
    expect(check({ ...ticket, side: 'buy', type: 'stop', shares: 1, stop: 90 })).toMatchObject({
      title: 'Check your stop price'
    });
    expect(check({ ...ticket, shares: 1, extended: true })).toMatchObject({ title: 'Limit orders only' });
  });

  it('cannot sell the same shares twice', async () => {
    place({ ...ticket, shares: 5 });
    await trade();
    await look();
    expect(place({ ...ticket, side: 'sell', type: 'limit', limit: 500, shares: 5 }).ok).toBe(true);
    expect(place({ ...ticket, side: 'sell', shares: 1 }).ok).toBe(false);
    expect(cancel(broker.get().orders[1].id)).toBe(true);
    expect(place({ ...ticket, side: 'sell', shares: 1 }).ok).toBe(true);
  });

  it('rejects the fill when the money is gone', async () => {
    place({ ...ticket, shares: 100 });
    money.set((s) => void (s.accounts[cashAccount()!.id].balanceCents = 5));
    await trade();
    expect(broker.get().orders[0].state).toBe('rejected');
    expect(heldShares('NVDA')).toBe(0);
    expect(cashAccount()!.balanceCents).toBe(5);
  });

  it('stops trading when the account is suspended', async () => {
    place({ ...ticket, type: 'limit', limit: 101, shares: 1 });
    restrictAccount(currentAccount('robinhood')!.id, {
      kind: 'suspended',
      reason: 'Review',
      label: 'Robinhood'
    });
    await trade();
    expect(broker.get().orders[0].state).toBe('rejected');
    expect(place({ ...ticket, shares: 1 }).ok).toBe(false);
  });

  it('tells the world above five percent', async () => {
    place({ ...ticket, shares: 60 });
    await trade();
    expect(headlines.get().items[0].title).toContain('6.0% stake in NVIDIA');
  });

  it('pays dividends to whoever held on the day and adjusts splits', async () => {
    place({ ...ticket, shares: 10 });
    await trade();
    const ex = now + DAY;
    vi.spyOn(mirror, 'priceHistory').mockResolvedValue({
      symbol: 'NVDA',
      range: '1Y',
      bars: [],
      dividends: [
        { at: now - 90 * DAY, amount: 5 },
        { at: ex, amount: 0.25 }
      ],
      splits: [{ at: ex + DAY, ratio: 4 }]
    });
    now += 3 * DAY;
    await checkCorporateActions(now);
    await checkCorporateActions(now);
    expect(heldShares('NVDA')).toBe(40);
    expect(broker.get().dividends).toHaveLength(1);
    const cash = cashAccount()!.balanceCents;
    await pass(30 * DAY);
    expect(cashAccount()!.balanceCents - cash).toBe(broker.get().dividends[0].cents);
  });

  it('sends the tax form, takes payment and levies who ignores it', async () => {
    place({ ...ticket, shares: 100 });
    await trade();
    price = 200;
    await look();
    place({ ...ticket, side: 'sell', shares: 100 });
    await trade();
    const due = yearSoFar(2026).estimateCents;
    expect(due).toBeGreaterThan(200_000);
    const { tickYearly } = await import('./yearly');
    await tickYearly(now);
    now = Date.UTC(2027, 2, 1);
    await runDue();
    expect(taxes.get().years[2026]).toMatchObject({ status: 'open', estimateCents: due });
    const before = money.get().accounts[bank].balanceCents;
    now = Date.UTC(2027, 9, 1);
    for (let i = 0; i < 6; i++) await runDue();
    expect(taxes.get().years[2026].status).toBe('levied');
    expect(before - money.get().accounts[bank].balanceCents).toBeGreaterThan(due);
    expect(payTax(2026, { accountId: bank }).ok).toBe(false);
  });
});
