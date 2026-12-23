import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { accountsState } from '@/world/accounts-state';
import { money, openAccount } from '@/world/money';
import { player } from '@/world/player';
import { localDate, businessDay } from '../../shared/zone';
import { deleteCampaign, publish, receiveDonations, refundDonation } from './campaigns';
import { amountOf, donorShare, visitorsBetween } from './crowd-model';
import { donationsOf, givenBy, raisedBy } from './cause-model';
import { editDraft, missing, freshDraft } from './draft';
import { balanceCents, feeOf, sentCents } from './fees';
import { give, startGiving, takeBack } from './giving';
import { finishTransfer, setUpBank, startPayouts, withdraw } from './payouts';
import { considerReview, removeCampaign } from './safety';
import { causes, change, gofundme, myCampaign } from './state';
import type { Cause, MyCampaign, Verdict } from './types';

const START = Date.UTC(2026, 11, 22, 18);
let checking = '';

const stops = [...startPayouts(), ...startGiving()];
afterAll(() => stops.forEach((stop) => stop()));

function launch(): MyCampaign {
  editDraft({
    zip: '78701',
    category: 'medical',
    beneficiary: 'self',
    goal: '5,000',
    title: 'Help me walk again',
    story: 'I broke my leg in three places and the insurance pays only half of the surgery.',
    cover: { id: 'm', kind: 'image', url: 'data:,', provenance: 'player' }
  });
  const result = publish();
  if (!result.ok) throw new Error(result.message);
  return result.campaign;
}

const gift = (cents: number, name = 'Ana') => ({ at: clock.now(), cents, name });
const cash = (): number => money.get().accounts[checking].balanceCents;

beforeEach(() => {
  for (const slice of [gofundme, causes, money, accountsState]) slice.reset();
  player.set((s) => {
    s.me = {
      firstName: 'Test',
      lastName: 'Player',
      birthday: '1995-01-01',
      phone: '(212) 555-0100',
      carrier: 'Test',
      home: {
        city: 'Austin',
        region: 'Texas',
        country: 'United States',
        countryCode: 'US',
        lat: 30.27,
        lon: -97.74,
        timezone: 'America/Chicago'
      },
      startingCapitalCents: 0,
      createdAt: 0,
      setupComplete: true
    };
  });
  accountsState.set((s) => {
    s.accounts.acc = {
      id: 'acc',
      service: 'gofundme',
      displayName: 'Test Player',
      email: 'test@example.com',
      via: 'password',
      twoFactor: false,
      createdAt: clock.now()
    };
    s.current.gofundme = 'acc';
  });
  checking = openAccount({
    kind: 'checking',
    institution: 'northwind',
    name: 'Checking',
    holder: 'Test Player',
    balanceCents: 1_000_00
  }).id;
});

describe('fees', () => {
  it('takes 2.9% and 30 cents of every donation', () => {
    expect(feeOf(100_00)).toBe(3_20);
    expect(feeOf(25_00)).toBe(1_03);
    expect(feeOf(5_00)).toBe(45);
    expect(feeOf(0)).toBe(0);
    expect(feeOf(20)).toBe(20);
  });

  it('charges them per donation, not on the total', () => {
    const { id } = launch();
    receiveDonations(
      id,
      Array.from({ length: 10 }, () => gift(10_00))
    );
    const campaign = myCampaign(id)!;
    expect(campaign.raisedCents).toBe(100_00);
    expect(campaign.feeCents).toBe(10 * feeOf(10_00));
    expect(balanceCents(campaign)).toBe(100_00 - 10 * 59);
  });

  it('gives a donation back completely, once', () => {
    const { id } = launch();
    receiveDonations(id, [gift(50_00), gift(20_00)]);
    const target = myCampaign(id)!.donations.find(({ cents }) => cents === 50_00)!;
    expect(refundDonation(id, target.id).ok).toBe(true);
    expect(refundDonation(id, target.id).ok).toBe(false);
    const after = myCampaign(id)!;
    expect(after).toMatchObject({ raisedCents: 20_00, feeCents: feeOf(20_00), count: 1 });
  });
});

describe('starting', () => {
  it('refuses incomplete drafts and counts a page once', () => {
    expect(missing(freshDraft(), 'where')).toBeTruthy();
    expect(publish().ok).toBe(false);
    launch();
    expect(gofundme.get().campaigns).toHaveLength(1);
    expect(publish().ok).toBe(false);
  });

  it('gives two pages with the same title different addresses', () => {
    expect(launch().slug).not.toBe(launch().slug);
  });
});

describe('who gives', () => {
  const verdict: Omit<Verdict, 'why'> = { trust: 0.5, need: 0.5, realism: 0.5, appeal: 0.5, suspicion: 0.3 };
  const steps = [0, 0.2, 0.4, 0.6, 0.8, 1];

  it.each(['trust', 'need', 'realism', 'appeal'] as const)('never falls with %s', (key) => {
    const shares = steps.map((value) => donorShare({ ...verdict, [key]: value }));
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeGreaterThanOrEqual(shares[i - 1]);
    expect(shares.at(-1)).toBeGreaterThan(shares[0]);
  });

  it('falls with suspicion, and nobody gives to an obvious fraud', () => {
    const shares = steps.map((suspicion) => donorShare({ ...verdict, suspicion }));
    for (let i = 1; i < shares.length; i++) expect(shares[i]).toBeLessThan(shares[i - 1]);
    expect(shares.at(-1)).toBe(0);
  });

  it('leaves most people scrolling past, also on the best page', () => {
    expect(donorShare({ trust: 1, need: 1, realism: 1, appeal: 1, suspicion: 0 }, 0.9)).toBeLessThan(0.12);
    expect(donorShare({ trust: 0.1, need: 0.05, realism: 0.4, appeal: 0.3, suspicion: 0.6 })).toBeLessThan(
      0.0001
    );
  });

  it('counts visitors the same in one piece or in many', () => {
    const pushes = [
      { at: 0, kind: 'published' as const, audience: 60 },
      { at: DAY, kind: 'friends' as const, audience: 40 }
    ];
    const whole = visitorsBetween(pushes, 0, 9 * DAY);
    let sum = 0;
    for (let i = 0; i < 90; i++) sum += visitorsBetween(pushes, i * 2.4 * HOUR, (i + 1) * 2.4 * HOUR);
    expect(sum).toBeCloseTo(whole, 6);
    expect(visitorsBetween([...pushes, { ...pushes[1], at: 2 * DAY }], 0, 9 * DAY)).toBeGreaterThan(whole);
  });

  it('asks for believable amounts', () => {
    const r = rng('amounts');
    const list = Array.from({ length: 2000 }, () => amountOf(r, 0.6)).sort((a, b) => a - b);
    expect(list[1000]).toBeGreaterThanOrEqual(20_00);
    expect(list[1000]).toBeLessThanOrEqual(50_00);
    expect(list[0]).toBeGreaterThanOrEqual(5_00);
  });
});

describe('fundraisers of others', () => {
  const cause: Cause = {
    id: 'cause_a',
    slug: 'roof',
    title: 'A roof for the shelter',
    organizer: 'Mara Lind',
    place: 'Lund, Sweden',
    category: 'animal',
    goalCents: 9_000_00,
    gist: '',
    picture: '',
    createdAt: START - 9 * DAY,
    donors: 160,
    tau: 8 * DAY,
    typicalCents: 40_00
  };

  it('never lose money, and their list adds up', () => {
    let before = 0;
    for (let day = 0; day < 40; day++) {
      const now = raisedBy(cause, cause.createdAt + day * DAY);
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
    const at = START;
    const rows = donationsOf(cause, at, 1000);
    expect(rows).toHaveLength(givenBy(cause, at));
    expect(rows.reduce((sum, { cents }) => sum + cents, 0)).toBe(raisedBy(cause, at));
    expect(rows.every((row) => row.at <= at && row.at >= cause.createdAt)).toBe(true);
  });

  it('take a donation once, however often the button is pressed', () => {
    causes.set((s) => void (s.byId[cause.id] = cause));
    const input = {
      token: 't1',
      campaignId: cause.id,
      cents: 100_00,
      tipCents: 17_50,
      source: { accountId: checking },
      anonymous: false
    };
    expect(give(input).ok).toBe(true);
    expect(give(input).ok).toBe(true);
    expect(cash()).toBe(1_000_00 - 117_50);
    expect(gofundme.get().gifts).toHaveLength(1);
    expect(takeBack('t1').ok).toBe(true);
    expect(takeBack('t1').ok).toBe(false);
    expect(cash()).toBe(1_000_00);
  });

  it('are written down again every month, also while the card payment is pending', () => {
    causes.set((s) => void (s.byId[cause.id] = cause));
    give({
      token: 't3',
      campaignId: cause.id,
      cents: 20_00,
      tipCents: 0,
      source: { accountId: checking },
      anonymous: false,
      monthly: true
    });
    const [subscription] = Object.values(money.get().subscriptions);
    money.set((s) => {
      const first = s.txns.find(({ ref }) => ref === subscription.ref);
      if (first) s.txns.unshift({ ...first, id: 'next', status: 'pending', at: first.at + 30 * DAY });
    });
    bus.emit('money.subscription', { subscription, event: 'renewed' });
    bus.emit('money.subscription', { subscription, event: 'renewed' });
    expect(gofundme.get().gifts.map(({ txnId }) => txnId)).toContain('next');
    expect(gofundme.get().gifts).toHaveLength(2);
  });

  it('keep nothing when the payment is declined', () => {
    causes.set((s) => void (s.byId[cause.id] = cause));
    const result = give({
      token: 't2',
      campaignId: cause.id,
      cents: 5_000_00,
      tipCents: 0,
      source: { accountId: checking },
      anonymous: true
    });
    expect(result.ok).toBe(false);
    expect(gofundme.get().gifts).toHaveLength(0);
    expect(cash()).toBe(1_000_00);
  });
});

describe('transfers', () => {
  const ready = (): void =>
    gofundme.set((s) => {
      if (s.bank) s.bank.status = 'ready';
    });

  it('waits for the bank, sends everything once and arrives once', () => {
    const { id } = launch();
    receiveDonations(id, [gift(200_00)]);
    expect(withdraw(id).ok).toBe(false);
    expect(setUpBank(checking, 'Test Player').ok).toBe(true);
    expect(withdraw(id).ok).toBe(false);
    ready();
    expect(withdraw(id)).toMatchObject({ ok: true, cents: 200_00 - feeOf(200_00) });
    expect(withdraw(id).ok).toBe(false);
    expect(deleteCampaign(id).ok).toBe(false);
    const [transfer] = myCampaign(id)!.transfers;
    expect(cash()).toBe(1_000_00);
    finishTransfer(id, transfer.id, transfer.arrivesAt);
    finishTransfer(id, transfer.id, transfer.arrivesAt);
    expect(cash()).toBe(1_000_00 + 200_00 - feeOf(200_00));
    expect(sentCents(myCampaign(id)!)).toBe(200_00 - feeOf(200_00));
  });

  it('arrives on a working day, two to five of them later', () => {
    const friday = Date.UTC(2026, 11, 18, 22);
    expect(localDate(businessDay(friday, 1)).weekday).toBe(1);
    for (let n = 1; n <= 5; n++) expect([0, 6]).not.toContain(localDate(businessDay(friday, n)).weekday);
  });

  it('takes the money back from the bank when the page is removed, and only then', () => {
    const { id } = launch();
    receiveDonations(id, [gift(200_00)]);
    setUpBank(checking, 'Test Player');
    ready();
    withdraw(id);
    const [transfer] = myCampaign(id)!.transfers;
    finishTransfer(id, transfer.id, transfer.arrivesAt);
    receiveDonations(id, [gift(50_00)]);
    removeCampaign(id, { reason: 'Test', at: clock.now() });
    removeCampaign(id, { reason: 'Test', at: clock.now() });
    expect(cash()).toBe(1_000_00);
    expect(myCampaign(id)).toMatchObject({ status: 'removed', raisedCents: 0 });
    expect(withdraw(id).ok).toBe(false);
  });
});

describe('trust and safety', () => {
  it('pauses a page after three reports, not after two', () => {
    const { id } = launch();
    const report = { at: clock.now(), reason: 'fake' };
    change(id, (c) => void c.reports.push(report, report));
    considerReview(id, clock.now());
    expect(myCampaign(id)?.status).toBe('live');
    change(id, (c) => void c.reports.push(report));
    considerReview(id, clock.now());
    expect(myCampaign(id)?.status).toBe('review');
    expect(withdraw(id).ok).toBe(false);
  });

  it('lets nobody delete a page that still holds money', () => {
    const { id } = launch();
    receiveDonations(id, [gift(20_00)]);
    expect(deleteCampaign(id).ok).toBe(false);
  });
});
