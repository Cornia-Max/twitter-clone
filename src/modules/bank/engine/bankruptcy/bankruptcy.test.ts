import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY } from '@/kernel/clock';
import { provide, tryService } from '@/kernel/services';
import { runDueTasks } from '@/kernel/scheduler';
import { slices } from '@/kernel/slice';
import { actors } from '@/world/actors';
import { agreements } from '@/world/agreements';
import { companies, currentCompany, saveCompany } from '@/world/company';
import { mail } from '@/world/comms';
import { headlines } from '@/world/headlines';
import { holdings, setHolding } from '@/world/holdings';
import { journal } from '@/world/journal';
import { charge, credit, money } from '@/world/money';
import { player } from '@/world/player';
import { CARD_PRODUCTS, DEPOSIT_PRODUCTS, openCardAccount, openDeposit } from '../accounts';
import { eastern } from '../calendar';
import { openDebts, sendToCollections } from '../collections';
import { settleBank, startBank } from '../index';
import { creditScore } from '../score';
import { bank } from '../state';
import { attorneysFor, courtFor } from './cast';
import { submitPlan } from './course';
import { changePetition, filePetition, obstacles, startCounseling } from './petition';
import {
  confirmation,
  distribute,
  FILING_FEE,
  liquidationPercent,
  meansTest,
  monthlyPlanPayment,
  trusteeFee
} from './rules';
import { court } from './state';
import type { Ability } from '@/contracts/actors';
import type { Visit } from '@/contracts/outside';
import type { MoneyAccount } from '@/contracts/money';
import type { BankruptcyCase, Creditor, Schedules, Vote } from './types';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const creditor = (id: string, cents: number, rank: Creditor['rank'] = 'unsecured'): Creditor => ({
  id,
  name: id,
  kind: 'debt',
  ref: id,
  basis: '',
  cents,
  rank,
  receivedCents: 0
});

describe('the rules', () => {
  it('pays class after class and pro rata within one', () => {
    const { feeCents, paid, leftCents } = distribute(1_000_000, [
      creditor('irs', 300_000, 'priority'),
      creditor('a', 1_000_000),
      creditor('b', 500_000)
    ]);
    expect(feeCents).toBe(175_000);
    expect(paid.get('irs')).toBe(300_000);
    expect(paid.get('a')).toBe(350_000);
    expect(paid.get('b')).toBe(175_000);
    expect(leftCents).toBeLessThan(3);
  });
  it('returns what is left when everybody is paid', () => {
    expect(distribute(1_000_000, [creditor('a', 100_000)]).leftCents).toBe(725_000);
    expect(trusteeFee(0)).toBe(0);
  });
  it('tests the means of people above the median', () => {
    const creditors = [creditor('a', 4_000_000)];
    expect(meansTest({ incomeCents: 300_000, expensesCents: 0, creditors }).passed).toBe(true);
    expect(meansTest({ incomeCents: 1_000_000, expensesCents: 995_000, creditors }).passed).toBe(true);
    expect(meansTest({ incomeCents: 1_000_000, expensesCents: 500_000, creditors }).passed).toBe(false);
  });
  it('confirms a plan only when it is fair, possible and accepted', () => {
    const schedules: Schedules = {
      assets: [{ id: 'x', kind: 'cash', name: 'Cash', cents: 1_000_000, exemptCents: 0, ref: 'x' }],
      creditors: [creditor('a', 2_000_000), creditor('b', 1_000_000), creditor('c', 1_000_000)],
      incomeCents: 0,
      expensesCents: 0
    };
    expect(liquidationPercent(schedules)).toBeCloseTo(20.6, 0);
    const plan = {
      submittedAt: 0,
      percent: 40,
      months: 24,
      text: '',
      monthlyCents: monthlyPlanPayment(schedules.creditors, 40, 24)
    };
    expect(plan.monthlyCents).toBe(66_667);
    const votes = (...yes: boolean[]): Vote[] =>
      schedules.creditors.map((c, i) => ({
        creditorId: c.id,
        name: c.id,
        cents: c.cents,
        accepts: yes[i],
        reason: ''
      }));
    const base = { plan, schedules, freeCashCents: 100_000 };
    expect(confirmation({ ...base, votes: votes(true, true, false) })).toBeNull();
    expect(confirmation({ ...base, votes: votes(true, false, false) })).toBe('rejected');
    expect(confirmation({ ...base, votes: votes(false, true, true) })).toBe('rejected');
    expect(confirmation({ ...base, votes: votes(true, true, true), freeCashCents: 10_000 })).toBe(
      'not_feasible'
    );
    expect(confirmation({ ...base, plan: { ...plan, percent: 10 }, votes: votes(true, true, true) })).toBe(
      'too_little'
    );
  });
});

describe('a case', () => {
  let checking: MoneyAccount;
  let abilities: (visit: Visit) => Ability[];
  let visits: Visit[];
  let stops: (() => void)[] = [];
  const tick = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const live = async (days: number): Promise<void> => {
    for (let d = 0; d < days; d++) {
      clock.advance(DAY);
      settleBank();
      for (let i = 0; i < 40; i++) {
        const ran = runDueTasks(clock.now());
        await tick();
        if (!ran) break;
      }
    }
  };
  const attend = (ability = 'conclude_meeting', text?: string): void => {
    const visit = visits.at(-1)!;
    const act = abilities(visit).find((a) => a.id === ability)!;
    expect(act.allow?.({ text }) ?? true).toBe(true);
    void act.run({ text });
    visit.status = 'done';
  };
  const theCase = (): BankruptcyCase => court.get().cases[0];

  beforeEach(async () => {
    for (const slice of [
      money,
      bank,
      mail,
      player,
      actors,
      companies,
      journal,
      agreements,
      court,
      holdings,
      headlines
    ])
      slice.reset();
    slices.importAll({ scheduler: { tasks: {} } });
    clock.resetOffset();
    vi.useFakeTimers({ now: eastern(2026, 5, 1, 9), toFake: ['Date'] });
    json.mockReset();
    player.set((s) => {
      s.me = {
        firstName: 'Alex',
        lastName: 'Rivera',
        birthday: '1996-02-02',
        phone: '(415) 555-0142',
        carrier: 'T-Mobile',
        home: {
          lat: 37.77,
          lon: -122.42,
          city: 'San Francisco',
          region: 'California',
          country: 'United States',
          countryCode: 'US',
          timezone: 'America/Los_Angeles'
        },
        startingCapitalCents: 0,
        createdAt: Date.now(),
        setupComplete: true
      };
    });
    visits = [];
    provide('outside', {
      arrange: (visit) => {
        const made: Visit = { ...visit, id: `v${visits.length}`, status: 'open' };
        visits.push(made);
        return made;
      },
      visits: () => visits,
      nearest: async () => ({
        id: 'court',
        name: 'Court',
        kind: 'court',
        lat: 0,
        lon: 0,
        city: '',
        region: '',
        country: '',
        countryCode: '',
        timezone: 'UTC'
      }),
      outcomes: (_kind, build) => {
        abilities = build;
        return () => undefined;
      }
    } as Partial<Parameters<typeof provide<'outside'>>[1]> as Parameters<typeof provide<'outside'>>[1]);
    checking = openDeposit(DEPOSIT_PRODUCTS[0]);
    credit({ accountId: checking.id, amountCents: 3_000_000, merchant: 'Seed', category: 'transfer' });
    stops = startBank();
    await tick();
  });
  afterEach(() => {
    stops.forEach((stop) => stop());
    vi.useRealTimers();
  });

  async function fileAsPerson(): Promise<void> {
    const card = openCardAccount(CARD_PRODUCTS[0], { limitCents: 5_000_000, aprBps: 2400 });
    charge({
      source: { accountId: card.id },
      amountCents: 4_000_000,
      merchant: 'GPU rental',
      category: 'compute'
    });
    sendToCollections({
      original: 'Acme',
      reference: 'A-1',
      owner: 'personal',
      amountCents: 1_000_000,
      at: clock.now()
    });
    changePetition({
      debtor: 'person',
      chapter: 7,
      reason: 'I rented more GPUs than anybody wanted to pay for.'
    });
    expect((await obstacles(court.get().petition!))[0]).toMatch(/counseling/);
    startCounseling({ accountId: checking.id });
    await live(1);
    expect(await obstacles(court.get().petition!)).toEqual([]);
    const filed = await filePetition({ accountId: checking.id });
    if (typeof filed === 'string') throw new Error(filed);
  }

  it('may do without the fee for somebody poor who files alone', async () => {
    changePetition({ debtor: 'person', chapter: 7, reason: 'The rent and the card were more than I had.' });
    startCounseling({ accountId: checking.id });
    await live(1);
    expect(await filePetition(null)).toMatch(/filing fee/);
    changePetition({ waiveFee: true });
    const filed = await filePetition(null);
    if (typeof filed === 'string') throw new Error(filed);
    expect(
      theCase()
        .docket.map(({ title }) => title)
        .join()
    ).toContain('Waive the Chapter 7 Filing Fee');
  });

  it('discharges a person who tells the truth', async () => {
    const before = creditScore();
    const owedSince = clock.now();
    clock.advance(DAY);
    const shield = (since: number): string | undefined => tryService('insolvency')!.shield('person', since);
    await fileAsPerson();
    expect(shield(owedSince)).toBe('stayed');
    const cash = (): number => money.get().accounts[checking.id].balanceCents;
    expect(cash()).toBeLessThan(1_800_000);
    expect(cash()).toBeGreaterThan(1_700_000);
    expect(theCase().estateCents).toBeGreaterThan(1_100_000);
    expect(openDebts()).toHaveLength(0);
    expect(creditScore()).toBeLessThan(before - 90);
    expect(headlines.get().items[0].kind).toBe('bankruptcy');
    await live(30);
    attend();
    expect(theCase().stage).toBe('liquidation');
    await live(95);
    expect(theCase().stage).toBe('discharged');
    expect(shield(owedSince)).toBe('discharged');
    expect(shield(clock.now())).toBeUndefined();
    expect(theCase().estateCents).toBe(0);
    expect(theCase().schedules.creditors.every((c) => c.receivedCents > 0)).toBe(true);
    expect(Object.values(bank.get().debts)[0].stage).toBe('discharged');
    changePetition({ debtor: 'person', chapter: 7, reason: 'Once more, because it went so well.' });
    expect((await obstacles(court.get().petition!)).join(' ')).toMatch(/eight years/);
  });

  it('sells what turns up at the meeting beyond what the law leaves', async () => {
    await fileAsPerson();
    await live(30);
    const before = theCase().estateCents;
    const add = abilities(visits.at(-1)!).find((a) => a.id === 'add_property')!;
    expect(add.allow!({ text: 'Two workstations' })).toMatch(/value/);
    expect(await add.run({ text: 'Two workstations', amount: 9_000 })).toMatch(/goes to the creditors/);
    attend();
    await live(40);
    expect(theCase().docket.find((d) => d.title === 'Report of Sale by Trustee')?.text).toMatch(
      /workstations/
    );
    expect(before).toBeGreaterThan(0);
  });

  it('gives no discharge to somebody who hides something', async () => {
    await fileAsPerson();
    await live(30);
    attend('object_to_discharge', 'The debtor moved money to a friend before filing.');
    await live(95);
    expect(theCase().stage).toBe('dismissed');
    expect(openDebts().length).toBeGreaterThan(0);
  });

  it('is thrown out when the debtor does not come twice', async () => {
    await fileAsPerson();
    await live(75);
    expect(theCase().meetings).toBe(1);
    expect(theCase().stage).toBe('dismissed');
    expect(openDebts().length).toBe(2);
  });

  async function fileAsCompany(): Promise<MoneyAccount> {
    saveCompany({
      id: 'c1',
      name: 'Tide',
      legalName: 'Tide, Inc.',
      type: 'C Corporation',
      state: 'Delaware',
      status: 'active',
      sector: 'Software',
      description: '',
      ein: '88-1',
      filedAt: 0,
      incorporatedAt: 0,
      sharesAuthorized: 1,
      holders: []
    });
    const business = openDeposit(DEPOSIT_PRODUCTS[3]);
    credit({ accountId: business.id, amountCents: 5_000_000, merchant: 'Stripe', category: 'sales' });
    sendToCollections({
      original: 'CloudCo',
      reference: 'Invoice 7',
      owner: 'business',
      amountCents: 9_000_000,
      at: clock.now()
    });
    changePetition({
      debtor: 'company',
      chapter: 11,
      reason: 'Our largest customer left and the cloud bill stayed.'
    });
    expect((await obstacles(court.get().petition!))[0]).toMatch(/attorney/);
    changePetition({ attorneyId: attorneysFor(courtFor('company'))[0].id });
    const filed = await filePetition({ accountId: business.id });
    if (typeof filed === 'string') throw new Error(filed);
    expect(currentCompany()?.status).toBe('chapter11');
    expect(money.get().accounts[business.id].balanceCents).toBe(5_000_000 - FILING_FEE[11] - 1_500_000);
    await live(31);
    attend();
    return business;
  }

  it('lets a company come back with a plan its creditors accept', async () => {
    const business = await fileAsCompany();
    expect(submitPlan(theCase().id, { percent: 60, months: 12, text: 'Short.' })).toMatch(/Explain/);
    credit({ accountId: business.id, amountCents: 20_000_000, merchant: 'New customer', category: 'sales' });
    json.mockResolvedValue({ votes: [{ ref: 'c1', accepts: true, reason: 'Better than nothing.' }] });
    expect(
      submitPlan(theCase().id, {
        percent: 60,
        months: 12,
        text: 'A new customer pays every month and we cut the cloud bill in half.'
      })
    ).toBeNull();
    await live(32);
    expect(theCase().stage).toBe('confirmed');
    expect(currentCompany()?.status).toBe('active');
    await live(370);
    expect(theCase().stage).toBe('completed');
    expect(theCase().schedules.creditors[0].receivedCents).toBeGreaterThan(5_399_000);
    expect(openDebts()).toHaveLength(0);
  });

  it('liquidates a company that has no plan', async () => {
    const business = await fileAsCompany();
    setHolding({
      companyId: 'org:nvidia.com',
      name: 'NVIDIA',
      ticker: 'NVDA',
      share: 0.0001,
      shares: 10,
      costCents: 100_000,
      since: 0,
      control: false
    });
    await live(100);
    expect(theCase().chapter).toBe(7);
    expect(currentCompany()?.status).toBe('chapter7');
    await live(100);
    expect(theCase().stage).toBe('closed');
    expect(currentCompany()?.status).toBe('dissolved');
    expect(money.get().accounts[business.id].status).toBe('closed');
    // What belongs to the owner stays with the owner.
    expect(Object.keys(holdings.get().items)).toHaveLength(1);
  });
});
