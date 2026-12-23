import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { cancelTask, onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { agreements, isOpen, payClaim } from '@/world/agreements';
import { charge, credit, debit, looksLikeRealCard, money, usd } from '@/world/money';
import { record } from '@/world/journal';
import {
  isKnownAccount,
  isKnownCode,
  paid,
  passesAba,
  passesIban,
  REAL_NUMBER_WARNING,
  sent,
  unsent
} from '@/world/pay';
import { bankName } from '@/world/pay/total';
import { playerName } from '@/world/player';
import { accountOf, ending, give, nameOf } from './accounts';
import { addBankingDays, atHour, isBankingDay, monthsLater, wireLeavesAt } from './calendar';
import { isWithAgency, openDebts, payDebt } from './collections';
import { payCard } from './credit-card';
import { askAbout, doubtAbout, noLongerAsked } from './hold';
import { loanOf, payLoan } from './loans';
import { chaseMail, chasePush, longDate, midDate, secureMessage } from './notice';
import { isEnrolled } from './people';
import { bank } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Transit } from '@/world/pay';
import type { Payment, PaymentRepeat } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.pay': { paymentId: Id };
    'bank.deliver': { paymentId: Id };
  }
}

export const WIRE_FEES = { domestic: 2_500, international: 5_000 } as const;
export const LIMITS = {
  zelle: { personal: 350_000, business: 500_000 },
  /** Online, per banking day. In a branch there is none. */
  wire: { personal: 25_000_000, business: 100_000_000 },
  external: { personal: 10_000_000, business: 25_000_000 }
} as const;

/** What this account may send in a day, with what the bank granted it. */
export function dailyLimit(kind: keyof typeof LIMITS, account: MoneyAccount, now: Ms = clock.now()): Cents {
  const usual = LIMITS[kind][account.owner];
  const raised = kind === 'wire' ? bank.get().wireLimits[account.id] : undefined;
  return raised && (!raised.until || raised.until > now) ? Math.max(usual, raised.cents) : usual;
}

/** The last payment to somebody of this name that went to other details, as long as nothing went to these yet. */
export function paidElsewhere({
  kind,
  payee,
  detail,
  actorId
}: Pick<Payment, 'kind' | 'payee' | 'detail' | 'actorId'>): Payment | undefined {
  const named = payee.trim().toLowerCase();
  const before = bank
    .get()
    .payments.filter(
      (p) =>
        p.kind === kind &&
        p.status !== 'failed' &&
        p.status !== 'canceled' &&
        ((!!actorId && p.actorId === actorId) || p.payee.trim().toLowerCase() === named)
    );
  if (before.some((p) => p.detail === detail)) return undefined;
  return before.sort((a, b) => b.createdAt - a.createdAt)[0];
}

/** Banks are known by the accounts people here have. A number that checks out and belongs to nobody here is a real one. */
export const isRoutingNumber = (text: string): boolean =>
  /^\d{9}$/.test(text) &&
  (isKnownCode(text) || Object.values(money.get().accounts).some((a) => a.routing === text));

/** Why a wire cannot go to these details. What looks real is refused in plain words, and nothing of it is kept. */
export function wireProblem(form: { country: string; routing: string; number: string }): string | null {
  const number = form.number.replace(/[\s-]/g, '');
  if (passesIban(number) && !isKnownAccount(number)) return REAL_NUMBER_WARNING.iban;
  if (looksLikeRealCard(number) && !isKnownAccount(number)) return REAL_NUMBER_WARNING.card;
  if (form.country === 'United States' && !isRoutingNumber(form.routing))
    return passesAba(form.routing)
      ? REAL_NUMBER_WARNING.routing
      : 'We cannot find a bank with this routing number. It has 9 digits. Ask the person you want to pay for it.';
  if (form.country !== 'United States' && !/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/i.test(form.routing))
    return 'A SWIFT code has 8 or 11 letters and digits.';
  return number.length < 5 ? 'Enter the whole account number.' : null;
}

/** The money is there: whoever got it finds out now, and not a minute earlier. */
function tellPayee(p: Payment, at: Ms): void {
  const money = toPerson(p, at);
  if (money) paid({ ...money, note: p.memo, business: accountOf(p.fromId)?.owner === 'business' });
}
const railId = (id: Id): string => `payment:${id}`;
const toPerson = ({ id, kind, actorId, amountCents, ask }: Payment, at: Ms) =>
  actorId && (kind === 'zelle' || kind === 'wire')
    ? {
        id: railId(id),
        actorId,
        cents: amountCents,
        way: kind === 'wire' ? ('bank' as const) : ('zelle' as const),
        key: ask,
        at
      }
    : undefined;
/** The card in the chat that asked for it stops asking. */
function markSent(p: Payment, at: Ms, leavesAt?: Ms): void {
  const money = toPerson(p, at);
  if (money) sent({ ...money, leavesAt });
}

const change = (id: Id, patch: Partial<Payment>): void =>
  bank.set((s) => {
    const target = s.payments.find((p) => p.id === id);
    if (target) Object.assign(target, patch);
  });
export const paymentOf = (id: Id): Payment | undefined => bank.get().payments.find((p) => p.id === id);

/** Sent on that banking day by one rail, for the daily limits. */
export function sentToday(kind: Payment['kind'], fromId: Id, now: Ms = clock.now()): Cents {
  const since = atHour(now, 0);
  return bank
    .get()
    .payments.filter(
      (p) =>
        p.kind === kind &&
        p.fromId === fromId &&
        ((p.status === 'scheduled' && p.sendAt < since + DAY) ||
          (['sent', 'delivered'].includes(p.status) && p.sendAt >= since))
    )
    .reduce((sum, p) => sum + p.amountCents, 0);
}

export type PaymentInput = Omit<Payment, 'id' | 'createdAt' | 'status' | 'feeCents' | 'sendAt'> & {
  feeCents?: Cents;
  /** Default: now, or when the rail opens again. */
  sendAt?: Ms;
};

/** Why it cannot be sent, before anything is booked. */
export function checkPayment(input: PaymentInput, now: Ms = clock.now()): string | null {
  const from = accountOf(input.fromId);
  if (!from || from.status === 'closed') return 'Choose an account to pay from.';
  if (from.status === 'frozen') return 'This account is restricted. Please call us.';
  if (!(input.amountCents > 0)) return 'Enter an amount.';
  if (input.kind in LIMITS) {
    const limit = dailyLimit(input.kind as keyof typeof LIMITS, from, now);
    if (sentToday(input.kind, input.fromId, now) + input.amountCents > limit)
      return `This is over your daily limit of ${usd(limit)}.`;
  }
  const today = !input.sendAt || input.sendAt <= now + MINUTE;
  const total = input.amountCents + (input.feeCents ?? 0);
  if (today && from.balanceCents + (from.creditLimitCents ?? 0) < total)
    return 'The amount is more than your available balance.';
  return null;
}

export function submitPayment(input: PaymentInput): Payment | string {
  const now = clock.now();
  const problem = checkPayment(input, now);
  if (problem) return problem;
  const wanted = Math.max(now, input.sendAt ?? now);
  const sendAt = input.kind === 'wire' ? wireLeavesAt(wanted) : wanted;
  const payment: Payment = {
    ...input,
    id: newId('pay'),
    feeCents: input.feeCents ?? 0,
    createdAt: now,
    sendAt,
    status: 'scheduled'
  };
  const held = doubtAbout(payment);
  if (held) payment.held = { at: now, why: held };
  bank.set((s) => void s.payments.unshift(payment));
  if (held) askAbout(payment);
  else if (sendAt <= now) execute(payment.id, now);
  else {
    schedule('bank.pay', { paymentId: payment.id }, { at: sendAt, key: `pay:${payment.id}` });
    markSent(payment, now, sendAt);
  }
  return paymentOf(payment.id)!;
}

export function cancelPayment(id: Id): boolean {
  if (paymentOf(id)?.status !== 'scheduled') return false;
  cancelTask(`pay:${id}`);
  if (paymentOf(id)?.held) noLongerAsked(id);
  change(id, { status: 'canceled', held: undefined });
  unsent(railId(id));
  return true;
}

/** The account holder has said that it is theirs: it takes the way it would have taken. */
export function releasePayment(id: Id): boolean {
  const payment = paymentOf(id);
  if (payment?.status !== 'scheduled' || !payment.held) return false;
  noLongerAsked(id);
  const now = clock.now();
  const sendAt =
    payment.kind === 'wire' ? wireLeavesAt(Math.max(now, payment.sendAt)) : Math.max(now, payment.sendAt);
  change(id, { held: undefined, sendAt });
  if (sendAt <= now) execute(id, now);
  else {
    schedule('bank.pay', { paymentId: id }, { at: sendAt, key: `pay:${id}` });
    markSent(payment, now, sendAt);
  }
  return true;
}

onTask('bank.pay', ({ paymentId }, task) => {
  if (paymentOf(paymentId)?.status === 'scheduled') execute(paymentId, task.at);
});

const nextOf = (at: Ms, repeat: PaymentRepeat): Ms =>
  repeat === 'monthly' ? monthsLater(at, 1, undefined, 9) : at + (repeat === 'weekly' ? 7 : 14) * DAY;

/** Moves the money of one payment, whatever it is for. */
function book(p: Payment, at: Ms): { ok: true; txnId?: Id } | { ok: false; message: string } {
  const source = { accountId: p.fromId };
  const [what, ref] = (p.settles ?? '').split(/:(.+)/);
  if (what === 'card') {
    const r = payCard(ref, p.fromId, p.amountCents, at);
    return r.ok ? { ok: true, txnId: r.txn.id } : r;
  }
  if (what === 'loan') {
    const loan = loanOf(ref);
    const r = loan ? payLoan(loan.id, p.fromId, p.amountCents, at) : null;
    return r?.ok
      ? { ok: true, txnId: r.txn.id }
      : { ok: false, message: r?.message ?? 'This loan is closed.' };
  }
  if (what === 'debt') {
    const r = payDebt(ref, source, at);
    return r.ok ? { ok: true, txnId: r.txn.id } : r;
  }
  if (what === 'claim') {
    const r = payClaim(ref, source);
    return r.ok ? { ok: true, txnId: r.txn.id } : r;
  }
  if (what === 'bill') {
    const r = tryService('local')?.pay(ref, source);
    return r?.ok
      ? { ok: true, txnId: r.txn.id }
      : { ok: false, message: r?.message ?? 'This bill cannot be paid right now.' };
  }
  const own = accountOf(p.toId);
  const merchant =
    p.kind === 'zelle'
      ? `Zelle payment to ${p.payee}`
      : p.kind === 'wire'
        ? `${p.feeCents > WIRE_FEES.domestic ? 'INTERNATIONAL' : 'DOMESTIC'} WIRE TRANSFER to ${p.payee}`
        : own
          ? `Transfer to ${nameOf(own)} ${ending(own)}`
          : `Payment to ${p.payee}`;
  const paid = charge({
    source,
    amountCents: p.amountCents,
    merchant,
    memo: p.memo || undefined,
    category: own ? 'transfer' : 'other',
    ref: `payment:${p.id}`,
    at
  });
  if (!paid.ok) return paid;
  if (p.feeCents)
    debit({
      accountId: p.fromId,
      amountCents: p.feeCents,
      merchant: 'WIRE TRANSFER FEE',
      category: 'fees',
      ref: `payment:${p.id}`,
      at
    });
  if (own && p.kind === 'transfer') {
    const from = accountOf(p.fromId)!;
    credit({
      accountId: own.id,
      amountCents: p.amountCents,
      merchant: `Transfer from ${nameOf(from)} ${ending(from)}`,
      memo: p.memo,
      category: 'transfer',
      ref: `payment:${p.id}`,
      at
    });
  }
  return { ok: true, txnId: paid.txn.id };
}

function execute(id: Id, at: Ms): void {
  const p = paymentOf(id);
  if (!p) return;
  const done = book(p, at);
  if (p.repeat) {
    const { txnId: _txn, problem: _problem, ask: _ask, ...again } = p;
    const next: Payment = {
      ...again,
      id: newId('pay'),
      createdAt: at,
      sendAt: nextOf(p.sendAt, p.repeat),
      status: 'scheduled'
    };
    bank.set((s) => void s.payments.unshift(next));
    schedule('bank.pay', { paymentId: next.id }, { at: next.sendAt, key: `pay:${next.id}` });
  }
  if (!done.ok) {
    change(id, { status: 'failed', problem: done.message, sendAt: at });
    unsent(railId(id));
    if (p.createdAt < at - MINUTE)
      secureMessage({
        subject: 'A scheduled payment was not made',
        text: `Your payment of ${usd(p.amountCents)} to ${p.payee}, scheduled for ${longDate(p.sendAt)}, was not made. ${done.message}`,
        at,
        mail: true,
        important: true
      });
    return;
  }
  const arrivesAt =
    p.kind === 'transfer' || p.settles
      ? at
      : p.kind === 'zelle'
        ? at + MINUTE
        : p.kind === 'wire'
          ? p.feeCents > WIRE_FEES.domestic
            ? addBankingDays(at, 2, 12)
            : isBankingDay(at)
              ? at + 90 * MINUTE
              : addBankingDays(at, 0, 12)
          : addBankingDays(at, p.kind === 'external' ? 2 : 1, 9);
  change(id, { status: 'sent', txnId: done.txnId, sendAt: at, arrivesAt });
  markSent(p, at);
  if (arrivesAt <= at) change(id, { status: 'delivered' });
  else schedule('bank.deliver', { paymentId: id }, { at: arrivesAt, key: `deliver:${id}` });
  if (p.kind === 'wire') {
    chaseMail({
      subject: 'Your wire transfer was sent',
      text: `We sent your wire of ${usd(p.amountCents)} to ${p.payee}${p.detail ? ` (${p.detail})` : ''} on ${midDate(at)}. The fee was ${usd(p.feeCents)}. A wire cannot be called back once it was accepted.`,
      at
    });
    record({
      text: `${playerName()} wired ${usd(p.amountCents)} to ${p.payee}${p.memo ? ` for "${p.memo}"` : ''}.`,
      // Whoever gets it learns of it when it is there, not from the bank of the player.
      weight: 0.3,
      at
    });
  }
}

onTask('bank.deliver', ({ paymentId }, task) => {
  const p = paymentOf(paymentId);
  if (p?.status !== 'sent') return;
  const actor = p.actorId ? getActor(p.actorId) : undefined;
  if (p.kind === 'zelle' && actor && !isEnrolled(actor) && task.at - p.sendAt < DAY) {
    // They get a message how to enroll and have two weeks for it. Most people who see it do not bother.
    change(paymentId, { problem: `${p.payee} has to enroll with Zelle to get this money.` });
    schedule('bank.deliver', { paymentId }, { at: p.sendAt + 14 * DAY, key: `deliver:${paymentId}` });
    return;
  }
  if (p.kind === 'zelle' && actor && !isEnrolled(actor)) {
    give(p.fromId, {
      amountCents: p.amountCents,
      merchant: `Zelle payment to ${p.payee} returned`,
      category: 'refund',
      ref: `payment:${p.id}`,
      at: task.at
    });
    unsent(railId(paymentId));
    return change(paymentId, {
      status: 'returned',
      problem: `${p.payee} did not enroll within 14 days. The money is back in your account.`
    });
  }
  const own = accountOf(p.toId);
  if (own && p.kind === 'external') {
    const from = bankName(accountOf(p.fromId)?.institution ?? 'chase');
    credit({
      accountId: own.id,
      amountCents: p.amountCents,
      merchant: `EXTERNAL TRANSFER FROM ${from.toUpperCase()}`,
      memo: p.memo,
      category: 'transfer',
      ref: `payment:${p.id}`,
      at: task.at
    });
    chasePush(
      'Transfer complete',
      `${usd(p.amountCents)} from ${from} arrived in ${nameOf(own)} ${ending(own)}.`,
      '/transfer/activity',
      task.at
    );
  }
  change(paymentId, { status: 'delivered', problem: undefined });
  tellPayee(p, task.at);
});

/** Money between the player's own accounts that both banks are still busy with. */
export const underway = (): Transit[] => [
  ...bank
    .get()
    .payments.filter((p) => p.kind === 'external' && p.status === 'sent' && accountOf(p.toId))
    .map((p) => ({
      accountId: p.toId!,
      cents: p.amountCents,
      arrivesAt: p.arrivesAt ?? p.sendAt,
      from: nameOf(accountOf(p.fromId)!)
    })),
  ...pendingTasks('bank.arrive').map(({ payload, at }) => ({
    accountId: payload.accountId,
    cents: payload.amountCents,
    arrivesAt: at,
    from:
      payload.from ??
      (money.get().accounts[payload.accountId]?.institution === 'paypal' ? 'your bank' : 'PayPal')
  }))
];

/* ------------------------------------------------------ bills ----------------------------------------------------- */

export interface OpenBill {
  settles: string;
  name: string;
  detail: string;
  amountCents: Cents;
  /** Anything else would not be accepted. */
  exact: boolean;
  dueAt?: Ms;
  overdue: boolean;
}

/** Bills the bank already knows about: cards and loans here, household bills, demands under contracts, collectors. */
export function openBills(now: Ms = clock.now()): OpenBill[] {
  const local = (tryService('local')?.bills() ?? []).filter(
    (b) => b.status !== 'paid' && !isWithAgency(b.id)
  );
  const claims = Object.values(agreements.get().items).filter((a) => a.claim && isOpen(a.claim));
  const bills: OpenBill[] = [
    ...openDebts().map((d) => ({
      settles: `debt:${d.id}`,
      name: d.collector,
      detail: `${d.original}, ${d.reference}`,
      amountCents: d.settleForCents ?? d.amountCents,
      exact: true,
      overdue: true
    })),
    ...claims.map((a) => ({
      settles: `claim:${a.id}`,
      name: a.counterpartyName,
      detail: a.title,
      amountCents: a.claim!.settleForCents ?? a.claim!.amountCents,
      exact: true,
      dueAt: a.claim!.dueAt,
      overdue: a.claim!.dueAt < now
    })),
    ...local.map((b) => ({
      settles: `bill:${b.id}`,
      name: b.issuer,
      detail: `Account ${b.account}`,
      amountCents: b.amountCents,
      exact: true,
      dueAt: b.dueAt,
      overdue: b.dueAt < now
    }))
  ];
  return bills.sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
}

export const isExternal = (a: MoneyAccount): boolean => a.institution !== 'chase';
