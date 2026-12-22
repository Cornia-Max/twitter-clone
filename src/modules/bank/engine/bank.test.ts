import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { provide } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { actors, rememberActor } from '@/world/actors';
import { accountsState } from '@/world/accounts-state';
import { agreements } from '@/world/agreements';
import { companies, saveCompany } from '@/world/company';
import { mail, sendSms, sms } from '@/world/comms';
import { journal } from '@/world/journal';
import { charge, credit, debit, money } from '@/world/money';
import { askForMoney, pay, payDetails, waysOf } from '@/world/pay';
import { player } from '@/world/player';
import { DEPOSIT_PRODUCTS, openCardAccount, CARD_PRODUCTS, openDeposit } from './accounts';
import { affordablePrincipal, amortization, monthlyPayment } from './amortize';
import { code128 } from './barcode';
import { eastern, isBankingDay, wireLeavesAt } from './calendar';
import { payDebt, sendToCollections } from './collections';
import { amountDue, cardStatements, minimumPayment, payCard } from './credit-card';
import { openDispute, canDispute } from './disputes';
import { settleBank, startBank } from './index';
import { distress } from './insolvency';
import { onFraudReply } from './fraud';
import { acceptOffer, applyForLoan, hardStops, lendingLimit, payLoan } from './loans';
import {
  cancelPayment,
  checkPayment,
  isRoutingNumber,
  paidElsewhere,
  paymentOf,
  submitPayment,
  underway
} from './payments';
import { openPayPal, PAYPAL_FEES, topUp } from './paypal';
import { personBehind, requestMoney } from './people';
import { creditScore } from './score';
import { bank } from './state';
import { corporateTax, incomeTax, personalTax } from './tax-math';
import { computeTax, fileReturn, payTax, quarters, taxBooks, taxPosition } from './taxes';
import type { MoneyAccount } from '@/contracts/money';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({
  brain: { json },
  brainAvailable: () => true,
  BrainError: class extends Error {}
}));

const tick = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};
async function away(ms: number): Promise<void> {
  clock.advance(ms);
  settleBank();
  for (let i = 0; i < 60; i++) {
    const ran = runDueTasks(clock.now());
    await tick();
    if (!ran) break;
  }
}
const live = async (days: number): Promise<void> => {
  for (let i = 0; i < days; i++) await away(DAY);
};
const balance = (a: MoneyAccount): number => money.get().accounts[a.id].balanceCents;
const checkingProduct = DEPOSIT_PRODUCTS[0];
let checking: MoneyAccount;
let stops: (() => void)[] = [];

beforeEach(() => {
  for (const slice of [money, bank, sms, mail, player, actors, companies, journal, agreements, pay])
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
  checking = openDeposit(checkingProduct);
  stops = startBank();
});
afterEach(() => {
  stops.forEach((stop) => stop());
  vi.useRealTimers();
});
const fund = (cents: number): void =>
  void credit({ accountId: checking.id, amountCents: cents, merchant: 'Seed', category: 'transfer' });

describe('settlement', () => {
  it('posts card charges after one or two banking days, once', async () => {
    fund(100_000);
    const card = Object.values(money.get().cards)[0];
    const paid = charge({
      source: { cardId: card.id },
      amountCents: 1_200,
      merchant: 'Blue Bottle',
      category: 'shopping'
    });
    expect(paid.ok && paid.txn.status).toBe('pending');
    settleBank();
    expect(money.get().txns.find((t) => t.merchant === 'Blue Bottle')?.status).toBe('pending');
    await live(4);
    expect(money.get().txns.find((t) => t.merchant === 'Blue Bottle')?.status).toBe('posted');
    expect(balance(checking)).toBe(98_800);
  });

  it('books the same months whether the world was open or closed', async () => {
    fund(100_000);
    await live(95);
    const open = {
      cents: balance(checking),
      txns: money.get().txns.map((t) => [t.at, t.amountCents, t.merchant])
    };
    expect(open.txns.filter(([, , m]) => String(m).includes('SERVICE FEE'))).toHaveLength(2);
    for (const slice of [money, bank]) slice.reset();
    clock.resetOffset();
    checking = openDeposit(checkingProduct);
    fund(100_000);
    await away(95 * DAY);
    settleBank();
    expect(balance(checking)).toBe(open.cents);
    expect(money.get().txns).toHaveLength(open.txns.length);
  });

  it('knows holidays, weekends and the wire cut-off', () => {
    expect(isBankingDay(eastern(2026, 6, 3, 12))).toBe(true);
    expect(isBankingDay(eastern(2026, 10, 26, 12))).toBe(false);
    expect(isBankingDay(eastern(2026, 5, 6, 12))).toBe(false);
    const friday = eastern(2026, 5, 5, 17);
    expect(wireLeavesAt(friday)).toBeGreaterThan(eastern(2026, 5, 8, 0));
    expect(wireLeavesAt(eastern(2026, 5, 5, 11))).toBe(eastern(2026, 5, 5, 11));
  });
});

describe('credit cards', () => {
  const card = () => openCardAccount(CARD_PRODUCTS[0], { limitCents: 500_000, aprBps: 2000 });
  const spend = (account: MoneyAccount, cents: number): void => {
    const plastic = Object.values(money.get().cards).find((c) => c.accountId === account.id)!;
    charge({ source: { cardId: plastic.id }, amountCents: cents, merchant: 'Store', category: 'shopping' });
  };

  it('charges no interest when the statement is paid in full', async () => {
    fund(1_000_000);
    const account = card();
    spend(account, 100_000);
    await live(33);
    const [statement] = cardStatements(account.id);
    expect(statement.closingCents).toBe(100_000);
    expect(payCard(account.id, checking.id, 100_000).ok).toBe(true);
    await live(40);
    expect(balance(account)).toBe(0);
  });

  it('charges interest and a late fee when nothing is paid, and tells the credit bureau', async () => {
    fund(1_000_000);
    const account = card();
    spend(account, 100_000);
    const before = creditScore();
    await live(100);
    const names = money
      .get()
      .txns.filter((t) => t.accountId === account.id)
      .map((t) => t.category);
    expect(names).toContain('interest');
    expect(names).toContain('fees');
    expect(balance(account)).toBeLessThan(-104_000);
    expect(amountDue(money.get().accounts[account.id]).minimumCents).toBeGreaterThan(4_000);
    expect(creditScore()).toBeLessThan(before - 40);
  });

  it('pays by itself with autopay', async () => {
    fund(1_000_000);
    const account = card();
    bank.set(
      (s) => void Object.assign(s.cards[account.id], { autopay: 'statement', autopayFrom: checking.id })
    );
    spend(account, 50_000);
    await live(62);
    expect(balance(account)).toBe(0);
    expect(money.get().txns.some((t) => t.category === 'interest' && t.accountId === account.id)).toBe(false);
  });

  it('asks for one percent plus interest and fees, or a floor', () => {
    expect(minimumPayment(3_000, 0, 0)).toBe(3_000);
    expect(minimumPayment(1_000_000, 15_000, 4_000)).toBe(29_000);
  });
});

describe('loans', () => {
  it('amortises to zero', () => {
    const payment = monthlyPayment(10_000_000, 900, 36);
    const rows = amortization(10_000_000, 900, 36);
    expect(payment).toBe(317_998);
    expect(rows).toHaveLength(36);
    expect(rows.at(-1)!.balance).toBe(0);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBe(10_000_000);
    expect(affordablePrincipal(payment, 900, 36) / 10_000_000).toBeCloseTo(1, 3);
  });

  it('lends only what cash flow or collateral carries', () => {
    const books = {
      monthsInBusiness: 14,
      revenueCents: 2_000_000,
      costCents: 1_500_000,
      cashCents: 0,
      debtServiceCents: 0,
      owedCents: 0,
      score: 720,
      bankrupt: false
    };
    expect(lendingLimit(books, 36, 1100, 0)).toBeGreaterThan(11_000_000);
    expect(lendingLimit({ ...books, revenueCents: 0 }, 36, 1100, 0)).toBe(0);
    expect(lendingLimit({ ...books, revenueCents: 0 }, 36, 1100, 1_000_000)).toBe(900_000);
    expect(hardStops(books, false)).toMatch(/registered/);
    expect(hardStops({ ...books, bankrupt: true }, true)).toMatch(/bankruptcy/);
    expect(hardStops(books, true)).toBeNull();
  });

  it('runs from the application to the last payment, and to default', async () => {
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
      filedAt: clock.now() - 400 * DAY,
      incorporatedAt: clock.now() - 400 * DAY,
      sharesAuthorized: 1,
      holders: []
    });
    const business = openDeposit(DEPOSIT_PRODUCTS[3]);
    credit({ accountId: business.id, amountCents: 30_000_000, merchant: 'Stripe', category: 'sales' });
    json.mockResolvedValue({
      decision: 'offer',
      amountDollars: 20_000,
      aprPercent: 11,
      minimumCashDollars: 0,
      guarantee: true,
      letter: 'We can lend you this.'
    });
    const { id } = applyForLoan({
      kind: 'term',
      amountCents: 2_000_000,
      months: 12,
      purpose: 'Buy servers',
      collateral: ''
    });
    await live(2);
    expect(bank.get().applications[0].status).toBe('offer');
    const loan = acceptOffer(id, business.id)!;
    expect(balance(business)).toBe(32_000_000);
    await live(32);
    const owed = -money.get().accounts[loan.accountId].balanceCents;
    expect(owed).toBeLessThan(1_850_000);
    debit({ accountId: business.id, amountCents: balance(business), merchant: 'Gone', category: 'other' });
    await live(95);
    expect(bank.get().loans[loan.id].status).toBe('charged_off');
    expect(Object.values(bank.get().debts)[0]).toMatchObject({ owner: 'personal', stage: 'collections' });
    expect(payLoan(loan.id, business.id, 100).ok).toBe(false);
  });
});

describe('household bills nobody paid', () => {
  it('goes to one agency, and paying it closes the bill', () => {
    fund(1_000_000);
    const close = vi.fn();
    provide('local', { bills: () => [], close } as never);
    const bill = {
      id: 'bill_1',
      issuer: 'Island Power',
      kind: 'electricity' as const,
      account: '4411',
      from: 0,
      to: 0,
      amountCents: 9_849,
      issuedAt: 0,
      dueAt: 0,
      status: 'collections' as const
    };
    bus.emit('bill.changed', { bill });
    bus.emit('bill.changed', { bill });
    const debts = Object.values(bank.get().debts);
    expect(debts).toHaveLength(1);
    expect(debts[0]).toMatchObject({ original: 'Island Power', amountCents: 9_849, billId: 'bill_1' });
    expect(payDebt(debts[0].id, { accountId: checking.id }).ok).toBe(true);
    expect(close).toHaveBeenCalledWith('bill_1', 'paid', expect.any(Number));
  });
});

describe('payments', () => {
  it('sends on the chosen day, repeats, and can be canceled', async () => {
    fund(1_000_000);
    const savings = openDeposit(DEPOSIT_PRODUCTS[2]);
    const made = submitPayment({
      kind: 'transfer',
      fromId: checking.id,
      toId: savings.id,
      payee: 'Savings',
      amountCents: 10_000,
      sendAt: clock.now() + 2 * DAY,
      repeat: 'weekly'
    });
    if (typeof made === 'string') throw new Error(made);
    expect(made.status).toBe('scheduled');
    await live(10);
    expect(balance(savings)).toBe(20_000);
    const waiting = bank.get().payments.find((p) => p.status === 'scheduled')!;
    expect(cancelPayment(waiting.id)).toBe(true);
    await live(10);
    expect(balance(savings)).toBe(20_000);
  });

  it('refuses what is not there and what is over the limit', () => {
    fund(500_000);
    const to = { kind: 'zelle' as const, fromId: checking.id, payee: 'Maya' };
    expect(submitPayment({ ...to, amountCents: 600_000 })).toMatch(/daily limit/);
    expect(submitPayment({ ...to, kind: 'bill', amountCents: 600_000 })).toMatch(/available balance/);
    const first = submitPayment({ ...to, amountCents: 300_000 });
    expect(typeof first).toBe('object');
    expect(submitPayment({ ...to, amountCents: 100_000 })).toMatch(/daily limit/);
  });

  it('holds a wire until the bank opens and takes the fee', async () => {
    fund(1_000_000);
    vi.setSystemTime(eastern(2026, 5, 5, 18));
    const wire = submitPayment({
      kind: 'wire',
      fromId: checking.id,
      payee: 'Northwind GmbH',
      amountCents: 500_000,
      feeCents: 5_000
    });
    if (typeof wire === 'string') throw new Error(wire);
    expect(balance(checking)).toBe(1_000_000);
    await live(4);
    expect(paymentOf(wire.id)?.status).toMatch(/sent|delivered/);
    expect(balance(checking)).toBe(495_000);
  });

  it('takes routing numbers of this world only', () => {
    expect(isRoutingNumber(checking.routing)).toBe(true);
    expect(isRoutingNumber('021000021')).toBe(false);
  });
});

describe('people', () => {
  it('knows who can get money, and lets them decide about requests', async () => {
    expect(personBehind('abc', '')).toMatch(/valid/);
    expect(personBehind('(415) 555-0142', '')).toMatch(/yourself/);
    const maya = personBehind('maya@northwind.studio', 'Maya Lindqvist');
    if (typeof maya === 'string') throw new Error(maya);
    expect(personBehind('Maya@northwind.studio', '')).toMatchObject({ id: maya.id });
    requestMoney({
      rail: 'zelle',
      actorId: maya.id,
      handle: 'maya@northwind.studio',
      amountCents: 4_000,
      note: 'Dinner'
    });
    json.mockResolvedValue({ answers: [{ ref: 'r1', do: 'pay', amountDollars: 9_999, note: 'Thanks!' }] });
    await away(6 * HOUR);
    expect(bank.get().requests[0]).toMatchObject({ status: 'paid', paidCents: 4_000 });
    expect(balance(checking)).toBe(4_000);
  });
  it('takes the published PayPal fees', () => {
    expect(PAYPAL_FEES.invoice(100_000)).toBe(3_539);
    expect(PAYPAL_FEES.instant(100)).toBe(25);
    expect(PAYPAL_FEES.instant(1_000_000)).toBe(2_500);
  });
});

describe('fraud and disputes', () => {
  const buy = (cents: number, merchant: string) => {
    const card = Object.values(money.get().cards).find((c) => c.accountId === checking.id && !c.frozen)!;
    return charge({ source: { cardId: card.id }, amountCents: cents, merchant, category: 'shopping' });
  };
  it('asks about an unusual charge and replaces the card after NO', async () => {
    fund(5_000_000);
    buy(2_000, 'Cafe');
    buy(400_000, 'GPU Barn');
    expect(sms.get().messages.at(-1)?.body ?? sms.get().messages[0].body).toMatch(/GPU BARN/);
    const old = Object.values(money.get().cards)[0];
    onFraudReply(sendSms('28107', 'NO'));
    await tick();
    expect(money.get().cards[old.id].frozen).toBe(true);
    expect(Object.values(money.get().cards)).toHaveLength(2);
    expect(bank.get().disputes[0]).toMatchObject({ merchant: 'GPU Barn', provisional: true });
    expect(balance(checking)).toBe(4_998_000);
  });
  it('takes the credit back when the merchant wins', async () => {
    fund(100_000);
    const paid = buy(20_000, 'Shoe Shop');
    if (!paid.ok) throw new Error();
    openDispute({ txnId: paid.txn.id, rail: 'chase', reason: 'I did not receive what I paid for', text: '' });
    expect(canDispute(paid.txn.id)).toMatch(/already/);
    expect(balance(checking)).toBe(100_000);
    json.mockResolvedValue({
      merchantAnswer: 'Delivered.',
      winner: 'merchant',
      letter: 'The shop showed proof of delivery.'
    });
    await live(15);
    expect(bank.get().disputes[0].status).toBe('lost');
    expect(balance(checking)).toBe(80_000);
  });
});

describe('money to people', () => {
  const robin = () =>
    Array.from({ length: 40 }, (_, i) =>
      rememberActor({
        id: `robin${i}`,
        kind: 'persona',
        name: `Robin Vale ${i}`,
        location: 'Austin, Texas, United States',
        real: false,
        simulatable: true,
        handles: { email: `robin${i}@mail.example` },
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
      })
    ).find((actor) => waysOf(actor).includes('zelle'))!;
  const zelle = (sendAt?: number) => {
    const actor = robin();
    askForMoney(actor.id, { way: 'zelle', amountCents: 40_000, what: 'the logo' });
    const [ask] = Object.values(pay.get().asks);
    const payment = submitPayment({
      kind: 'zelle',
      fromId: checking.id,
      payee: actor.name,
      detail: payDetails(actor).zelle,
      actorId: actor.id,
      ask: ask.key,
      amountCents: 40_000,
      sendAt
    });
    if (typeof payment === 'string') throw new Error(payment);
    return { actor, payment, ask: () => pay.get().asks[ask.key] };
  };

  it('the card that asked knows that it is on its way, and then that it is there', async () => {
    fund(100_000);
    const { payment, ask } = zelle();
    expect(ask().sent?.id).toBe(`payment:${payment.id}`);
    expect(ask().paid).toBeUndefined();
    await away(HOUR);
    expect(ask()).toMatchObject({ paid: { cents: 40_000 } });
    expect(ask().sent).toBeUndefined();
  });
  it('a planned payment that is called off frees the card', () => {
    fund(100_000);
    const { payment, ask } = zelle(clock.now() + 3 * DAY);
    expect(ask().sent?.leavesAt).toBe(payment.sendAt);
    cancelPayment(payment.id);
    expect(ask().sent).toBeUndefined();
  });
  it('the bank notices when somebody it paid before has other details now', () => {
    fund(100_000);
    const { payment, actor } = zelle();
    const next = { kind: 'zelle' as const, payee: actor.name, actorId: actor.id };
    expect(paidElsewhere({ ...next, detail: payment.detail })).toBeUndefined();
    expect(paidElsewhere({ ...next, detail: '(786) 555-0177' })?.id).toBe(payment.id);
    expect(paidElsewhere({ ...next, payee: 'Somebody Else', actorId: 'other', detail: 'x' })).toBeUndefined();
  });
  it('is no card purchase: nothing is credited until the bank of the other side has answered', async () => {
    fund(100_000);
    const { payment, actor } = zelle();
    await away(HOUR);
    const { txnId } = paymentOf(payment.id)!;
    openDispute({ txnId: txnId!, rail: 'chase', reason: 'I was scammed', text: 'No logo ever came.' });
    expect(bank.get().disputes[0]).toMatchObject({
      merchant: actor.name,
      transfer: 'zelle',
      provisional: false
    });
    expect(balance(checking)).toBe(60_000);
    json.mockResolvedValue({ recipientAnswer: 'Mine.', givesBack: false, bankPays: false, letter: 'Final.' });
    await live(15);
    expect(bank.get().disputes[0].status).toBe('lost');
    expect(balance(checking)).toBe(60_000);
  });
  it('comes back once when the recipient returns it', async () => {
    fund(100_000);
    const { payment, actor } = zelle();
    await away(HOUR);
    openDispute({
      txnId: paymentOf(payment.id)!.txnId!,
      rail: 'chase',
      reason: 'I sent the wrong amount',
      text: ''
    });
    json.mockResolvedValue({ recipientAnswer: 'Sure.', givesBack: true, bankPays: false, letter: 'Back.' });
    await live(15);
    expect(balance(checking)).toBe(100_000);
    expect(pay.get().got[actor.id].cents).toBe(0);
  });
  it('names the account that money on its way comes out of', () => {
    accountsState.set((s) => {
      s.accounts.me = { id: 'me', service: 'paypal' } as (typeof s.accounts)[string];
      s.current.paypal = 'me';
    });
    openPayPal();
    fund(100_000);
    expect(topUp(checking.id, 5_000)).toMatchObject({ ok: true });
    expect(underway()[0]).toMatchObject({ cents: 5_000, from: checking.name });
  });
  it('says that a restricted account is restricted', () => {
    fund(100_000);
    money.set((s) => void (s.accounts[checking.id].status = 'frozen'));
    expect(checkPayment({ kind: 'zelle', fromId: checking.id, payee: 'Maya', amountCents: 100 })).toMatch(
      /restricted/
    );
  });
});

describe('trouble', () => {
  it('charges for an overdraft that stays and closes the account in the end', async () => {
    fund(10_000);
    debit({ accountId: checking.id, amountCents: 30_000, merchant: 'Levy', category: 'other' });
    await live(3);
    expect(balance(checking)).toBe(-23_400);
    await live(65);
    expect(money.get().accounts[checking.id].status).toBe('closed');
    expect(Object.values(bank.get().debts)).toHaveLength(1);
  });
  it('covers an old overdraft from the savings of the same customer', async () => {
    fund(10_000);
    const savings = openDeposit(
      DEPOSIT_PRODUCTS.find((x) => x.kind === 'savings' && x.owner === 'personal')!
    );
    credit({ accountId: savings.id, amountCents: 5_000_000, merchant: 'Seed', category: 'transfer' });
    debit({ accountId: checking.id, amountCents: 30_000, merchant: 'Levy', category: 'other' });
    await live(68);
    expect(money.get().accounts[checking.id].status).toBe('active');
    expect(Object.values(bank.get().debts)).toHaveLength(0);
    expect(money.get().txns.filter((t) => t.merchant === 'RIGHT OF SETOFF')).toHaveLength(2);
  });
  it('goes on with a debt until it is paid', async () => {
    fund(1_000_000);
    const debt = sendToCollections({
      original: 'Acme',
      reference: 'A-1',
      owner: 'personal',
      amountCents: 50_000,
      at: clock.now()
    });
    await live(30);
    expect(bank.get().debts[debt.id].step).toBeGreaterThan(1);
    expect(payDebt(debt.id, { accountId: checking.id }).ok).toBe(true);
    expect(bank.get().debts[debt.id].stage).toBe('paid');
    expect(balance(checking)).toBe(950_000);
  });
  it('rates how serious things are', () => {
    const base = {
      liquidCents: 1_000_000,
      owedCents: 0,
      burnCents: 0,
      runwayDays: Infinity,
      overdue: [],
      upcoming: []
    };
    const o = (cents: number) => [{ name: 'x', cents, dueAt: 0 }];
    expect(distress(base)).toBe(0);
    expect(distress({ ...base, runwayDays: 45 })).toBe(1);
    expect(distress({ ...base, upcoming: o(1_200_000) })).toBe(2);
    expect(distress({ ...base, overdue: o(500_000) })).toBe(0);
    expect(distress({ ...base, overdue: o(1_200_000) })).toBe(3);
  });
});

describe('taxes', () => {
  it('follows the brackets', () => {
    expect(incomeTax(1_240_000)).toBe(124_000);
    expect(incomeTax(5_040_000)).toBe(124_000 + 456_000);
    expect(personalTax(0).totalCents).toBe(0);
    expect(personalTax(10_000_000).selfEmploymentCents).toBe(1_412_955);
    expect(corporateTax(-5).totalCents).toBe(0);
    expect(corporateTax(10_000_000).totalCents).toBe(2_100_000);
    // Losses of the years before may take away 80% of the profit.
    expect(corporateTax(10_000_000, 50_000_000)).toMatchObject({
      lossUsedCents: 8_000_000,
      totalCents: 420_000
    });
  });
  it('counts income and deductible costs only', () => {
    credit({ accountId: checking.id, amountCents: 5_000_000, merchant: 'Client', category: 'income' });
    credit({ accountId: checking.id, amountCents: 9_000_000, merchant: 'Loan', category: 'loan' });
    debit({ accountId: checking.id, amountCents: 1_000_000, merchant: 'RunPod', category: 'compute' });
    debit({ accountId: checking.id, amountCents: 300_000, merchant: 'Shoes', category: 'shopping' });
    expect(taxBooks('person', 0, clock.now() + 1)).toEqual({
      incomeCents: 5_000_000,
      deductionsCents: 1_000_000
    });
  });
  it('levies the account of whoever ignores every notice', async () => {
    credit({ accountId: checking.id, amountCents: 10_000_000, merchant: 'Client', category: 'income' });
    const tax = computeTax('person', { incomeCents: 10_000_000, deductionsCents: 0 }).totalCents;
    await away(460 * DAY);
    const levy = money.get().txns.find((t) => t.merchant === 'IRS LEVY');
    expect(-(levy?.amountCents ?? 0)).toBeGreaterThan(tax);
    expect(taxPosition('person', 2026).owedCents).toBe(0);
  });
  it('gives back what was paid too much after filing', async () => {
    credit({ accountId: checking.id, amountCents: 5_000_000, merchant: 'Client', category: 'income' });
    payTax({
      entity: 'person',
      year: 2026,
      kind: 'estimated',
      amountCents: 3_000_000,
      accountId: checking.id
    });
    expect(fileReturn('person', 2026)).toBeNull();
    await away(230 * DAY);
    const filed = fileReturn('person', 2026)!;
    await live(25);
    const refund = money.get().txns.find((t) => t.merchant.startsWith('IRS TREAS'));
    expect(refund?.amountCents).toBe(3_000_000 - filed.taxCents);
    expect(quarters(2026, 'person')[0].dueAt).toBe(eastern(2026, 3, 15, 23, 59));
  });
});

it('writes scannable Code 128', () => {
  const { bars, width } = code128('AB12');
  expect(width).toBe(11 * 6 + 13);
  expect(bars[0]).toEqual([0, 2]);
});
