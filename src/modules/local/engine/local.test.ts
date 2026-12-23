import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide, service } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { getAgreement, payObligation, signAgreement } from '@/world/agreements';
import { createAccount } from '@/world/accounts';
import { mail, sms } from '@/world/comms';
import { money, openAccount } from '@/world/money';
import { player, playerName } from '@/world/player';
import { arrange, correct, editAccount, pay } from './billing';
import { complain, levy } from './civic';
import { moveOut, settleIn } from './dwelling';
import { startLocal } from './index';
import { cash, currencyOf, toCents } from './money';
import { cutOff } from './power';
import { listings, offerLease } from './property';
import { hallAt, PROVIDERS, suppliersAt } from './providers';
import { billsOf, dateAt, homeAccount, local, owedOn } from './state';
import { sum, tariffOf } from './tariffs';
import type { GeoPlace } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Account, LocalBill } from './state';
import type { Listing } from './property';

vi.mock('@/brain', () => ({
  brain: {
    json: vi.fn(() => Promise.reject(new Error('no key'))),
    research: vi.fn(() => Promise.resolve(null))
  },
  brainAvailable: () => false,
  BrainError: class extends Error {}
}));
vi.mock('@/mirror', () => ({
  mirror: {
    raw: () => Promise.resolve(null),
    weather: () => Promise.resolve(null),
    hazards: () => Promise.resolve([]),
    domain: () => Promise.resolve(null)
  }
}));

const NEW_YORK: GeoPlace = {
  lat: 40.71,
  lon: -74,
  city: 'New York',
  region: 'New York',
  country: 'United States',
  countryCode: 'US',
  timezone: 'America/New_York'
};
const KINGSTON: GeoPlace = {
  lat: 18,
  lon: -76.79,
  city: 'Kingston',
  region: 'Kingston',
  country: 'Jamaica',
  countryCode: 'JM',
  timezone: 'America/Jamaica'
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
/** The world is closed for a while and opened again. */
async function away(ms: number): Promise<void> {
  clock.advance(ms);
  for (let i = 0; i < 200; i++) {
    const ran = runDueTasks(clock.now());
    await flush();
    if (!ran) break;
  }
}

const blank = structuredClone(slices.exportAll());
let source: PaySource;
let started = false;
async function moveInto(home: GeoPlace, cents = 5_000_000): Promise<void> {
  slices.importAll(structuredClone(blank));
  vi.stubGlobal('fetch', () => Promise.resolve({ ok: false }));
  if (!started) startLocal();
  started = true;
  player.set((s) => {
    s.me = {
      firstName: 'Alex',
      lastName: 'Rivera',
      birthday: '2001-04-12',
      phone: '+1 212 555 0123',
      home,
      createdAt: clock.now(),
      setupComplete: true
    } as typeof s.me;
  });
  await createAccount({ service: 'google', displayName: 'Alex Rivera', email: 'alex@gmail.com' });
  const account = openAccount({
    institution: 'chase',
    kind: 'checking',
    name: 'Checking',
    balanceCents: cents
  } as Parameters<typeof openAccount>[0]);
  source = { accountId: account.id };
  await settleIn();
  await flush();
}
const electricity = (): Account => homeAccount('electricity') as Account;
const newest = (account: Account): LocalBill => billsOf(account.id)[0];
const spentOn = (bill: LocalBill): number =>
  money.get().txns.filter(({ ref }) => ref === `bill:${bill.id}`).length;

describe('who supplies the home', () => {
  it('knows the companies of Kingston and New York', () => {
    expect(suppliersAt(KINGSTON)).toMatchObject({
      electricity: 'jps',
      water: 'nwc',
      internet: 'flow',
      mobile: 'digicel'
    });
    expect(suppliersAt(NEW_YORK)).toMatchObject({ electricity: 'coned', water: 'nyc-water' });
    expect(PROVIDERS.jps.phone).toMatch(/^1-800-555-01\d\d$/);
  });
  it('knows nothing about places outside the table and never sends anybody to a made-up website', () => {
    const nowhere = { ...KINGSTON, city: 'Nuuk', country: 'Greenland', countryCode: 'GL' };
    expect(suppliersAt(nowhere)).toEqual({});
    expect(hallAt(nowhere).portal).toMatch(/\.example$/);
  });
});

describe('tariffs', () => {
  it('adds up the sample bill of Con Edison to the cent', () => {
    const lines = tariffOf('coned', 'electricity', 'US')?.lines({ quantity: 280, days: 30, perUsd: 1 }) ?? [];
    expect(sum(lines, 'USD')).toBeCloseTo(116.77, 2);
  });
  it('adds up the sample bill of JPS', () => {
    const lines =
      tariffOf('jps', 'electricity', 'JM')?.lines({
        quantity: 205.04,
        days: 31,
        perUsd: 161.25,
        fees: [{ label: 'Late Payment Fee', amount: 250 }]
      }) ?? [];
    expect(Math.abs(sum(lines, 'JMD') - 11_140.64)).toBeLessThan(2);
  });
  it('prints local money and charges dollars', async () => {
    await moveInto(KINGSTON);
    expect(currencyOf('JM')).toBe('JMD');
    expect(cash(1234.5, 'JMD')).toContain('1,234.50');
    const bill = newest(electricity());
    expect(bill.local?.currency).toBe('JMD');
    expect(bill.amountCents).toBe(toCents(bill.local?.amount ?? 0, 'JMD', bill.perUsd));
    expect(bill.amountCents).toBeLessThan((bill.local?.amount ?? 0) * 2);
  });
});

describe('the first days', () => {
  beforeEach(() => moveInto(NEW_YORK));

  it('has one open electricity bill from before the game, and tells about it once', async () => {
    const bill = newest(electricity());
    expect(bill.status).toBe('open');
    expect(bill.issuedAt).toBeLessThan(clock.now());
    expect(bill.dueAt).toBeGreaterThan(clock.now());
    expect(bill.before?.paid).toBe(bill.before?.total);
    await away(HOUR);
    expect(mail.get().items.filter(({ from }) => from.email.endsWith('coned.com'))).toHaveLength(1);
    expect(sms.get().messages.filter(({ body }) => body.includes('Con Edison'))).toHaveLength(1);
    expect(mail.get().items[0].attachments?.[0].mime).toBe('image/svg+xml');
  });
  it('keeps every subtotal equal to what is charged', () => {
    for (const bill of local.get().bills)
      expect(sum(bill.lines, bill.currency)).toBeCloseTo(bill.local?.amount ?? 0, 2);
  });
});

describe('billing cycles', () => {
  beforeEach(() => moveInto(NEW_YORK));

  it('issues one bill a month on the billing day, however long the player was away', async () => {
    const account = electricity();
    const before = billsOf(account.id).length;
    editAccount(account.id, (draft) => void (draft.autopay = source));
    await away(95 * DAY);
    const fresh = billsOf(account.id).slice(0, -before);
    expect(fresh.length).toBeGreaterThanOrEqual(3);
    expect(fresh.length).toBeLessThanOrEqual(4);
    for (const bill of fresh) expect(dateAt(bill.issuedAt).day).toBe(account.day);
    // Periods follow each other without gap or overlap, and so does the meter.
    const all = [...billsOf(account.id)].reverse();
    all.slice(1).forEach((bill, i) => {
      expect(bill.from).toBe(all[i].to);
      expect(bill.usage?.previous).toBeCloseTo(all[i].usage?.current ?? 0, 1);
    });
  });
  it('charges autopay once per bill', async () => {
    const account = electricity();
    editAccount(account.id, (draft) => void (draft.autopay = source));
    await away(70 * DAY);
    const paid = billsOf(account.id).filter(
      ({ status, paidAt, dueAt }) => status === 'paid' && paidAt === dueAt
    );
    expect(paid.length).toBeGreaterThanOrEqual(2);
    for (const bill of paid) expect(spentOn(bill)).toBe(1);
  });
  it('knows what a month will cost, and pays all of it once it is told to', async () => {
    const until = clock.now() + 62 * DAY;
    const { coming, payByItself, arrears } = service('local');
    const ahead = coming(until);
    expect(ahead.filter(({ kind }) => kind === 'rent').length).toBeGreaterThanOrEqual(1);
    for (const { kind } of ahead) expect(ahead.filter((b) => b.kind === kind).length).toBeLessThanOrEqual(3);
    expect(ahead.every(({ autopay, dueAt }) => !autopay && dueAt <= until)).toBe(true);
    payByItself(source);
    expect(coming(until).every(({ autopay }) => autopay)).toBe(true);
    await away(62 * DAY);
    expect(arrears()).toEqual([]);
    const paid = local.get().bills.filter(({ id }) => spentOn({ id } as LocalBill));
    // Everything that was foretold was printed and paid, on its day and at about that price.
    expect(paid.map(({ kind, dueAt }) => `${kind} ${dueAt}`).sort()).toEqual(
      ahead.map(({ kind, dueAt }) => `${kind} ${dueAt}`).sort()
    );
  });
  it('tells how far an unpaid bill has gone, and payment by itself settles that too', async () => {
    const { arrears, payByItself, cutOff: dead } = service('local');
    await away(40 * DAY);
    const late = arrears();
    expect(late.length).toBeGreaterThan(1);
    expect(late.find(({ kind }) => kind === 'rent')?.stage).toMatch(/late|final/);
    expect(late.find(({ kind }) => kind === 'electricity')?.stage).toMatch(/final|cut/);
    await away(20 * DAY);
    expect(arrears().find(({ kind }) => kind === 'electricity')).toMatchObject({ stage: 'cut' });
    payByItself(source);
    expect(arrears()).toEqual([]);
    await away(5 * DAY);
    expect(dead()).toEqual([]);
  });
  it('takes the money for a bill only once', () => {
    const bill = newest(electricity());
    expect(pay(bill.id, source).ok).toBe(true);
    expect(pay(bill.id, source).ok).toBe(false);
    expect(spentOn(bill)).toBe(1);
  });
  it('asks for the rent before the month begins', async () => {
    await away(40 * DAY);
    const home = homeAccount('rent') as Account;
    const bill = billsOf(home.id).at(-1);
    expect(bill?.kind).toBe('rent');
    expect(dateAt(bill?.dueAt ?? 0).day).toBe(1);
    expect(dateAt(bill?.issuedAt ?? 0).day).toBe(25);
  });
});

describe('not paying', () => {
  beforeEach(() => moveInto(NEW_YORK));

  it('ends in the dark and comes back after payment, hours later and for a fee', async () => {
    const account = electricity();
    const bill = newest(account);
    await away(bill.dueAt + 2 * DAY - clock.now());
    expect(
      newest(account).status === 'overdue' || owedOn(account.id).some(({ status }) => status === 'overdue')
    ).toBe(true);
    expect(cutOff()).toEqual([]);
    await away(bill.dueAt + 25 * DAY - clock.now());
    expect(electricity().status).toBe('cut');
    expect(service('local').cutOff()).toEqual(expect.arrayContaining(['electricity', 'internet']));
    for (const open of owedOn(account.id)) pay(open.id, source);
    expect(electricity().status).toBe('reconnecting');
    expect(cutOff()).toContain('electricity');
    expect(electricity().fees.some(({ label }) => label === 'Reconnection fee')).toBe(true);
    await away(4 * DAY);
    expect(electricity().status).toBe('active');
    expect(cutOff()).not.toContain('electricity');
  });
  it('lets instalments replace what was owed without charging twice', async () => {
    const account = electricity();
    const bill = newest(account);
    await away(bill.dueAt + 2 * DAY - clock.now());
    const owed = owedOn(account.id).reduce((total, { local: printed }) => total + (printed?.amount ?? 0), 0);
    const parts = arrange(account.id, 4) as LocalBill[];
    expect(parts).toHaveLength(4);
    expect(parts.reduce((total, part) => total + (part.local?.amount ?? 0), 0)).toBeCloseTo(owed, 2);
    expect(pay(bill.id, source).ok).toBe(false);
    expect(typeof arrange(account.id, 4)).toBe('string');
  });
  it('replaces a wrong bill by a corrected one', () => {
    const bill = newest(electricity());
    const next = correct(bill.id, 50, 'Misread meter');
    expect(next?.local?.amount).toBeCloseTo(50, 2);
    expect(
      service('local')
        .bills()
        .some(({ id }) => id === bill.id)
    ).toBe(false);
  });
});

describe('leases', () => {
  const hall = (): Listing => ({
    id: '7812345678',
    city: 'newyork',
    section: 'off',
    kind: 'hall',
    title: 'Hall',
    body: '',
    address: '12 Meadow Street',
    area: 'Brooklyn',
    place: NEW_YORK,
    squareFeet: 1800,
    rent: 3600,
    currency: 'USD',
    powerKw: 60,
    facts: ['roller door'],
    pictures: [],
    ownerId: 'p_owner',
    postedAt: 0
  });

  it('turns a signed lease into premises and one bill per month, settled with the contract', async () => {
    await moveInto(NEW_YORK);
    const one = hall();
    listings.set((s) => void (s.items[one.id] = one));
    const id = offerLease(one, 3500, 12);
    signAgreement(id, playerName());
    const deposit = getAgreement(id)?.obligations.find(({ everyMs }) => !everyMs)?.id ?? '';
    expect(payObligation(id, deposit, source).ok).toBe(true);
    expect(service('local').premises()).toMatchObject([{ powerKw: 60, rentCents: 350_000, agreementId: id }]);
    const account = Object.values(local.get().accounts).find(
      ({ agreementId }) => agreementId === id
    ) as Account;
    await away(24 * DAY);
    const [bill] = billsOf(account.id);
    expect(bill.dueAt).toBe(getAgreement(id)?.obligations.find(({ everyMs }) => everyMs)?.dueAt);
    const spent = (): number => money.get().txns.filter(({ amountCents }) => amountCents === -350_000).length;
    expect(pay(bill.id, source)).toMatchObject({ ok: true });
    expect(spent()).toBe(1);
    expect(billsOf(account.id)[0].status).toBe('paid');
    expect(pay(bill.id, source).ok).toBe(false);
    await away(30 * DAY);
    expect(billsOf(account.id)).toHaveLength(2);
  });
});

describe('the city', () => {
  it('sends its penalties like any other bill and finds nothing where nothing is', async () => {
    await moveInto(KINGSTON);
    complain('p_neighbour', 'The servers hum all night.');
    await away(9 * DAY);
    expect(local.get().bills.some(({ kind }) => kind === 'fine')).toBe(false);
    const bill = levy('fine', 'Noise at night', 350, clock.now());
    expect(bill).toMatchObject({ kind: 'fine', status: 'open', currency: 'JMD' });
    expect(service('local').bills()[0].id).toBe(bill?.id);
  });
});

it('puts servers at home on the household bill, at the price of the real tariff', async () => {
  await moveInto(KINGSTON);
  const node = { id: 'n1', status: 'running', watts: 1000, energyKwh: 0, name: 'box' };
  provide('datacenter', {
    sites: () => [{ id: 'home', kind: 'home', kwhCents: 19, generatorHours: 0, upsMinutes: 0 }],
    nodes: () => [node],
    power: () => ({ ok: true })
  } as unknown as Parameters<typeof provide<'datacenter'>>[1]);
  const account = electricity();
  await away(2 * HOUR);
  await away(newest(account).issuedAt + 31 * DAY - clock.now());
  const before = newest(account);
  node.energyKwh = 700;
  await away(31 * DAY);
  const bill = newest(account);
  expect(bill.id).not.toBe(before.id);
  expect(bill.usage?.servers).toBeGreaterThan(600);
  const price = service('locality').homePower?.();
  expect(price?.supplier).toBe('JPS');
  // The energy charge above 100 kWh, fuel and the independent producers.
  expect(price?.kwhCents).toBeGreaterThan(30);
  expect(price?.kwhCents).toBeLessThan(42);
});

it('switches home servers off with the power and on again', async () => {
  await moveInto(NEW_YORK);
  const node = { id: 'n1', status: 'running', watts: 400, energyKwh: 0, name: 'box' };
  const power = vi.fn((id: string, action: string) => {
    node.status = action === 'off' ? 'stopped' : 'running';
    return { ok: true, id };
  });
  provide('datacenter', {
    sites: () => [{ id: 'home', kind: 'home', kwhCents: 0, generatorHours: 0, upsMinutes: 5 }],
    nodes: () => [node],
    power
  } as unknown as Parameters<typeof provide<'datacenter'>>[1]);
  const account = electricity();
  await away(newest(account).dueAt + 25 * DAY - clock.now());
  expect(node.status).toBe('stopped');
  for (const open of owedOn(account.id)) pay(open.id, source);
  await away(4 * DAY);
  expect(node.status).toBe('running');
});

describe('a home one has just moved to', () => {
  it('is the one in the new town when the old one was still being furnished', async () => {
    await moveInto(KINGSTON);
    local.set((s) => void (s.dwelling = null));
    const settling = settleIn();
    player.set((s) => void (s.me!.home = NEW_YORK));
    await settling;
    expect(local.get().dwelling?.place.city).toBe(NEW_YORK.city);
  });

  it('has no bills from the time before', async () => {
    await moveInto(KINGSTON);
    moveOut();
    const at = clock.now();
    const before = new Set(local.get().bills.map(({ id }) => id));
    player.set((s) => void (s.me!.home = NEW_YORK));
    await vi.waitFor(() => expect(local.get().dwelling?.place.city).toBe(NEW_YORK.city));
    expect(local.get().dwelling!.since).toBeGreaterThan(at - HOUR);
    expect(local.get().bills.filter(({ id }) => !before.has(id))).toEqual([]);
    expect(electricity().openedAt).toBeGreaterThan(at - HOUR);
  });
});
