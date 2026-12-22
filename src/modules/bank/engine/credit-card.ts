import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { availableCents, charge, money, usd } from '@/world/money';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import {
  accountOf,
  balanceAt,
  cardsOf,
  dailyBalances,
  ending,
  give,
  mainAccount,
  nameOf,
  productOf,
  setAccount,
  setCard,
  take
} from './accounts';
import { atHour, dayOf, monthsLater } from './calendar';
import { cycleOf } from './deposits';
import { earliest } from './clockwork';
import { sendToCollections } from './collections';
import { chaseMail, chasePush, longDate, midDate, secureMessage } from './notice';
import { addScoreEvent } from './score';
import { bank } from './state';
import type { Due } from './clockwork';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { ChargeResult, MoneyAccount } from '@/contracts/money';
import type { CardSettings, Statement } from './types';

/** Chase's rule: 1% of the balance plus interest and late fees, at least $40, never more than what is owed. */
export function minimumPayment(balance: Cents, interest: Cents, lateFees: Cents): Cents {
  if (balance <= 0) return 0;
  return Math.min(balance, Math.max(4_000, Math.round(balance / 100) + interest + lateFees));
}

/** By balance, as in the cardmember agreement. */
export const lateFee = (balance: Cents): Cents => (balance < 10_000 ? 0 : balance < 25_000 ? 2_900 : 4_000);

/** Purchases bear interest from the first day once a statement was not paid in full. */
export const purchaseInterest = (dailyOwed: Cents[], aprBps: number): Cents =>
  Math.round(dailyOwed.reduce((sum, owed) => sum + Math.max(0, owed), 0) * (aprBps / 10_000 / 365));

/** Points earned by purchases: refunds take them back, fees and interest earn none. */
export function pointsEarned(account: MoneyAccount): number {
  const bps = productOf(account)?.rewardBps ?? 0;
  if (!bps) return 0;
  const spent = money
    .get()
    .txns.filter(
      (t) =>
        t.accountId === account.id &&
        t.status !== 'declined' &&
        t.status !== 'pending' &&
        (t.cardId || t.category === 'refund')
    )
    .reduce((sum, t) => sum - t.amountCents, 0);
  return Math.max(0, Math.floor((spent * bps) / 10_000));
}
export const settingsOf = (accountId: Id): CardSettings =>
  bank.get().cards[accountId] ?? { autopay: 'off', product: '', redeemedPoints: 0 };
export const pointsLeft = (account: MoneyAccount): number =>
  Math.max(0, pointsEarned(account) - settingsOf(account.id).redeemedPoints);

export function redeemPoints(accountId: Id, points: number, toAccountId: Id): boolean {
  const account = accountOf(accountId);
  if (!account || points <= 0 || points > pointsLeft(account)) return false;
  const paid = give(toAccountId, {
    amountCents: points,
    merchant: toAccountId === accountId ? 'STATEMENT CREDIT' : 'CHASE CREDIT CRD CASHBACK',
    memo: `${points.toLocaleString('en-US')} points redeemed`,
    category: 'income',
    ref: `points:${accountId}`
  });
  if (!paid) return false;
  bank.set((s) => {
    s.cards[accountId] = {
      ...settingsOf(accountId),
      redeemedPoints: settingsOf(accountId).redeemedPoints + points
    };
  });
  return true;
}

export const cardStatements = (accountId: Id): Statement[] =>
  bank.get().statements.filter((s) => s.accountId === accountId && s.kind === 'credit');

/** What was paid towards the card in a stretch of time. */
export const paidBetween = (accountId: Id, from: Ms, to: Ms): Cents =>
  money
    .get()
    .txns.filter(
      (t) =>
        t.accountId === accountId &&
        t.at > from &&
        t.at <= to &&
        t.amountCents > 0 &&
        t.category !== 'refund' &&
        t.status !== 'declined'
    )
    .reduce((sum, t) => sum + t.amountCents, 0);

/** What is still open of the last bill, for the card tile and the payment screen. */
export function amountDue(account: MoneyAccount, now: Ms = clock.now()) {
  const last = cardStatements(account.id)[0];
  const paid = last ? paidBetween(account.id, last.to, now) : 0;
  const owed = Math.max(0, -account.balanceCents);
  const left = (cents: Cents): Cents => Math.max(0, Math.min(owed, cents - paid));
  return {
    statement: last,
    owedCents: owed,
    statementCents: left(last?.closingCents ?? 0),
    minimumCents: left(last?.minimumCents ?? 0),
    dueAt: last?.dueAt,
    overdue: !!last?.dueAt && last.dueAt < now && left(last.minimumCents ?? 0) > 0
  };
}

/** Pays a card bill from a deposit account. */
export function payCard(accountId: Id, fromId: Id, amountCents: Cents, at: Ms = clock.now()): ChargeResult {
  const card = accountOf(accountId);
  const from = accountOf(fromId);
  if (!card || !from)
    return { ok: false, reason: 'not_found', message: 'This account is no longer available.' };
  const result = charge({
    source: { accountId: fromId },
    amountCents,
    merchant: `Payment to Chase card ending in ${card.number.slice(-4)}`,
    category: 'transfer',
    ref: `card:${accountId}`,
    at
  });
  if (result.ok)
    give(accountId, {
      amountCents,
      merchant: 'Payment Thank You - Web',
      memo: `From ${nameOf(from)} ${ending(from)}`,
      category: 'transfer',
      ref: `card:${accountId}`,
      at
    });
  return result;
}

/* ----------------------------------------------------- the cycle -------------------------------------------------- */

function closeStatement(account: MoneyAccount): void {
  const { from, nextAt: at, day } = cycleOf(account);
  const before = cardStatements(account.id)[0];
  const opening = before?.closingCents ?? Math.max(0, -balanceAt(account.id, from));
  const moves = money
    .get()
    .txns.filter((t) => t.accountId === account.id && t.at > from && t.at <= at && t.status !== 'declined');

  // The grace period holds while the bill before was paid in full by its due date.
  const grace =
    !before ||
    before.closingCents <= 0 ||
    paidBetween(account.id, before.to, before.dueAt ?? at) >= before.closingCents;
  const interest = grace
    ? 0
    : purchaseInterest(
        dailyBalances(account.id, from, at).map((b) => -b),
        account.aprBps ?? 0
      );
  if (interest)
    take(account.id, {
      amountCents: interest,
      merchant: 'PURCHASE INTEREST CHARGE',
      category: 'interest',
      at
    });

  const fees = moves.reduce(
    (s, m) => (m.category === 'fees' && m.amountCents < 0 ? s - m.amountCents : s),
    0
  );
  const late = moves.reduce((s, m) => (m.merchant === 'LATE FEE' ? s - m.amountCents : s), 0);
  const closing = -balanceAt(account.id, at);
  const { month, year } = dayOf(at);
  const dueDay = monthsLater(at, 0, day) + 25 * DAY;
  const statement: Statement = {
    id: newId('stm'),
    accountId: account.id,
    kind: 'credit',
    from,
    to: at,
    openingCents: opening,
    closingCents: closing,
    inCents: moves.reduce((s, m) => (m.amountCents > 0 ? s + m.amountCents : s), 0),
    outCents: moves.reduce(
      (s, m) =>
        m.amountCents < 0 && m.category !== 'fees' && m.category !== 'interest' ? s - m.amountCents : s,
      0
    ),
    feesCents: fees,
    interestCents: interest,
    minimumCents: minimumPayment(closing, interest, late),
    dueAt: atHour(dueDay, 23, 59),
    dueHandled: closing <= 0
  };
  bank.set((s) => {
    s.statements.unshift(statement);
    s.cycles[account.id] = { from: at, nextAt: monthsLater(at, 1, day), day };
  });
  if (closing > 0) {
    chaseMail({
      subject: 'Your credit card statement is available',
      text: `Your ${new Date(year, month).toLocaleDateString('en-US', { month: 'long' })} statement for ${nameOf(account)} ${ending(account)} is ready.\n\nStatement balance: ${usd(closing)}\nMinimum payment due: ${usd(statement.minimumCents ?? 0)}\nPayment due date: ${longDate(statement.dueAt!)}`,
      at
    });
    chasePush(
      'Your statement is ready',
      `${nameOf(account)} ${ending(account)}: ${usd(closing)} due ${midDate(statement.dueAt!)}`,
      `/account/${account.id}`,
      at
    );
  }
}

/** Autopay takes the money on the morning of the due date. */
function autopay(account: MoneyAccount, statement: Statement): void {
  const settings = settingsOf(account.id);
  const at = statement.dueAt!;
  if (settings.autopay === 'off') return;
  const paid = paidBetween(account.id, statement.to, at);
  const wanted = settings.autopay === 'minimum' ? statement.minimumCents! : statement.closingCents;
  const amount = Math.min(wanted - paid, Math.max(0, -account.balanceCents));
  const from = accountOf(settings.autopayFrom) ?? mainAccount(account.owner);
  if (amount <= 0 || !from) return;
  const result = payCard(account.id, from.id, amount, at);
  if (!result.ok)
    secureMessage({
      subject: 'Your automatic payment did not go through',
      text: `We could not take the automatic payment of ${usd(amount)} for ${nameOf(account)} ${ending(account)} from ${nameOf(from)} ${ending(from)}. ${result.message}\n\nPlease make a payment today to avoid a late fee.`,
      at,
      mail: true,
      important: true
    });
}

const patch = (id: Id, change: Partial<Statement>): void =>
  bank.set((s) => {
    const target = s.statements.find((other) => other.id === id);
    if (target) Object.assign(target, change);
  });

function handleDueDate(account: MoneyAccount, statement: Statement): void {
  const at = statement.dueAt!;
  autopay(account, statement);
  const paid = paidBetween(account.id, statement.to, at);
  const late = paid < statement.minimumCents! && balanceAt(account.id, at) < 0;
  patch(statement.id, { dueHandled: true, late, lateStep: 0 });
  if (!late) return;
  const fee = lateFee(statement.closingCents);
  if (fee) take(account.id, { amountCents: fee, merchant: 'LATE FEE', category: 'fees', at });
  secureMessage({
    subject: 'We did not receive your payment',
    text: `The minimum payment of ${usd(statement.minimumCents! - paid)} for ${nameOf(account)} ${ending(account)} was due on ${longDate(at)}. ${fee ? `We added a late fee of ${usd(fee)}. ` : ''}Please pay as soon as you can. A payment that is 30 days late is reported to the credit bureaus.`,
    at,
    mail: true,
    important: true
  });
}

const LATE_STEPS = [30, 60, 90, 180];

function latePayment(account: MoneyAccount, statement: Statement, step: number, at: Ms): void {
  patch(statement.id, { lateStep: step + 1 });
  const name = `${nameOf(account)} ${ending(account)}`;
  if (paidBetween(account.id, statement.to, at) >= statement.minimumCents! || balanceAt(account.id, at) >= 0)
    return patch(statement.id, { late: false });
  const days = LATE_STEPS[step];
  if (days < 180)
    addScoreEvent({
      at,
      kind: days === 30 ? 'late30' : days === 60 ? 'late60' : 'late90',
      text: `Chase reported a payment ${days} days late`
    });
  if (days === 60) {
    for (const card of cardsOf(account.id)) setCard(card.id, { frozen: true });
    setAccount(account.id, { status: 'frozen' });
    return secureMessage({
      subject: 'Your card is suspended',
      text: `Your payment for ${name} is 60 days past due. The card cannot be used until the past due amount is paid.`,
      at,
      mail: true,
      important: true
    });
  }
  if (days < 180) return;
  const owed = -balanceAt(account.id, at);
  give(account.id, { amountCents: owed, merchant: 'CHARGED OFF', category: 'other', at });
  setAccount(account.id, { status: 'closed' });
  addScoreEvent({ at, kind: 'chargeoff', text: `Chase charged off ${usd(owed)}` });
  sendToCollections({
    original: 'JPMorgan Chase Bank, N.A.',
    reference: name,
    owner: account.owner,
    amountCents: owed,
    at
  });
  secureMessage({
    subject: 'Your account was charged off',
    text: `${name} is 180 days past due. We closed the account, charged off ${usd(owed)} and assigned it to a collection agency.`,
    at,
    mail: true,
    important: true
  });
  record({
    text: `Chase charged off ${playerName()}'s card debt of ${usd(owed)} and assigned it to a collection agency.`,
    weight: 0.6,
    at
  });
}

export const isCreditCard = (a: MoneyAccount): boolean =>
  a.kind === 'credit' && a.institution === 'chase' && a.status !== 'closed';

/** A frozen card works again once the past due amount is paid. */
export function liftSuspensions(): void {
  for (const account of Object.values(money.get().accounts)) {
    if (!isCreditCard(account) || account.status !== 'frozen') continue;
    const late = cardStatements(account.id).filter((s) => s.late);
    if (!late.length || amountDue(account).minimumCents > 0) continue;
    setAccount(account.id, { status: 'active' });
    for (const card of cardsOf(account.id)) setCard(card.id, { frozen: false });
    for (const s of late) patch(s.id, { late: false });
    secureMessage({
      subject: 'Your card works again',
      text: `Thank you for your payment. ${nameOf(account)} ${ending(account)} can be used again.`
    });
  }
}

export function creditPart(): Due | null {
  const accounts = Object.values(money.get().accounts).filter(isCreditCard);
  const statements = bank.get().statements;
  return earliest(
    accounts.flatMap((account): (Due | null)[] => {
      const own = statements.filter((s) => s.accountId === account.id && s.kind === 'credit');
      return [
        { at: cycleOf(account).nextAt, run: () => closeStatement(account) },
        ...own
          .filter((s) => !s.dueHandled && s.dueAt)
          .map((s) => ({ at: s.dueAt!, run: () => handleDueDate(accountOf(account.id)!, s) })),
        ...own.flatMap((s) => {
          const step = s.lateStep ?? 0;
          if (!s.late || step >= LATE_STEPS.length) return [];
          const at = s.dueAt! + LATE_STEPS[step] * DAY;
          return [{ at, run: () => latePayment(accountOf(account.id)!, s, step, at) }];
        })
      ];
    })
  );
}

/** Reminds three days before a bill is due, when nothing takes care of it. */
export function dueSoon(account: MoneyAccount, now: Ms): Statement | undefined {
  const { statement, minimumCents, dueAt } = amountDue(account, now);
  return dueAt &&
    minimumCents > 0 &&
    settingsOf(account.id).autopay === 'off' &&
    dueAt > now &&
    dueAt - now < 3 * DAY
    ? statement
    : undefined;
}

export const creditLeft = (account: MoneyAccount): Cents => Math.max(0, availableCents(account));
