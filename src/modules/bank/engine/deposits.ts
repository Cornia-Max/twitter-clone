import { DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { money, usd } from '@/world/money';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import {
  balanceAt,
  cardsOf,
  dailyBalances,
  depositProduct,
  ending,
  give,
  isDeposit,
  nameOf,
  setAccount,
  setCard,
  take
} from './accounts';
import { addBankingDays, atHour, dayOf, monthsLater } from './calendar';
import { earliest } from './clockwork';
import { sendToCollections } from './collections';
import { chaseText, secureMessage } from './notice';
import { bank } from './state';
import type { Due } from './clockwork';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';
import type { Statement } from './types';

/** Interest of one day at a time, on what was there that evening. */
export const dailyInterest = (balances: Cents[], rateBps: number): Cents =>
  Math.round(balances.reduce((sum, b) => sum + Math.max(0, b), 0) * (rateBps / 10_000 / 365));

export const OVERDRAFT_FEE: Cents = 3_400;
/** Overdraft Assist: nothing is charged up to here. */
export const OVERDRAFT_FREE: Cents = 5_000;

const HOLDS = ['chase', 'mercury'];
const holdsMoney = (a: MoneyAccount): boolean =>
  HOLDS.includes(a.institution) && isDeposit(a) && a.status !== 'closed' && a.status !== 'pending';

export const firstCycle = (openedAt: Ms): { from: Ms; nextAt: Ms; day: number } => {
  const day = Math.min(28, dayOf(openedAt).day);
  return { from: openedAt - 1, nextAt: monthsLater(openedAt, 1, day), day };
};
export const cycleOf = (account: MoneyAccount) =>
  bank.get().cycles[account.id] ?? firstCycle(account.openedAt);

/** Money that came from outside, not from another account of the player. */
const electronicDeposits = (accountId: Id, from: Ms, to: Ms): Cents =>
  money
    .get()
    .txns.filter(
      (t) =>
        t.accountId === accountId &&
        t.at > from &&
        t.at <= to &&
        t.amountCents > 0 &&
        t.status !== 'declined' &&
        !['refund', 'interest'].includes(t.category) &&
        !t.merchant.startsWith('Transfer from')
    )
    .reduce((sum, t) => sum + t.amountCents, 0);

function closeMonth(account: MoneyAccount): void {
  const { from, nextAt: at, day } = cycleOf(account);
  const product = depositProduct(account);
  const daily = dailyBalances(account.id, from, at);
  const opening =
    bank.get().statements.find((s) => s.accountId === account.id)?.closingCents ??
    balanceAt(account.id, from);

  const interest = dailyInterest(daily, account.kind === 'savings' ? (account.aprBps ?? 0) : 0);
  const waived =
    !product ||
    (product.waiverDailyCents !== undefined && Math.min(...daily) >= product.waiverDailyCents) ||
    (product.waiverDepositsCents !== undefined &&
      electronicDeposits(account.id, from, at) >= product.waiverDepositsCents);
  const fee = product && !waived ? product.monthlyFeeCents : 0;

  const moves = money
    .get()
    .txns.filter((t) => t.accountId === account.id && t.at > from && t.at <= at && t.status !== 'declined');
  if (interest)
    give(account.id, { amountCents: interest, merchant: 'INTEREST PAYMENT', category: 'interest', at });
  if (fee) take(account.id, { amountCents: fee, merchant: 'MONTHLY SERVICE FEE', category: 'fees', at });

  const sum = (test: (amount: Cents) => boolean): Cents =>
    moves.reduce((total, t) => (test(t.amountCents) ? total + t.amountCents : total), 0);
  const statement: Statement = {
    id: newId('stm'),
    accountId: account.id,
    kind: 'deposit',
    from,
    to: at,
    openingCents: opening,
    closingCents: balanceAt(account.id, at),
    inCents: sum((a) => a > 0) + interest,
    outCents: -sum((a) => a < 0) + fee,
    feesCents:
      fee + moves.reduce((t, m) => (m.category === 'fees' && m.amountCents < 0 ? t - m.amountCents : t), 0),
    interestCents: interest
  };
  bank.set((s) => {
    s.statements.unshift(statement);
    s.cycles[account.id] = { from: at, nextAt: monthsLater(at, 1, day), day };
  });
}

/* ---------------------------------------------------- overdrafts ------------------------------------------------- */

/** When the account went below zero, looking back from now. */
function wentUnderAt(accountId: Id): Ms {
  const state = money.get();
  let balance = state.accounts[accountId].balanceCents;
  let since = 0;
  const moves = state.txns
    .filter((t) => t.accountId === accountId && t.status !== 'declined')
    .sort((a, b) => b.at - a.at);
  for (const t of moves) {
    since = t.at;
    balance -= t.amountCents;
    if (balance >= 0) break;
  }
  return since;
}

const STEPS = [
  // The end of the next banking day: whoever is back above -$50 by then pays nothing.
  (since: Ms) => addBankingDays(since, 1, 23),
  (since: Ms) => since + 10 * DAY,
  (since: Ms) => since + 30 * DAY,
  (since: Ms) => since + 60 * DAY
];

function overdraftStep(account: MoneyAccount, step: number, at: Ms): void {
  const owed = -balanceAt(account.id, at);
  const name = `${nameOf(account)} ${ending(account)}`;
  const since = bank.get().overdrafts[account.id].since;
  if (step === 0) {
    const free = depositProduct(account)?.noOverdraft || account.institution !== 'chase';
    if (owed <= OVERDRAFT_FREE || free) return;
    const day = atHour(since, 0);
    const items = money
      .get()
      .txns.filter(
        (t) =>
          t.accountId === account.id &&
          t.amountCents < -500 &&
          t.at >= day &&
          t.at < day + DAY &&
          t.status !== 'declined' &&
          t.category !== 'fees'
      ).length;
    const fee = OVERDRAFT_FEE * Math.min(3, Math.max(1, items));
    take(account.id, { amountCents: fee, merchant: 'OVERDRAFT FEE', category: 'fees', at });
    chaseText(
      `Chase: Your ${nameOf(account)} account ending in ${account.number.slice(-4)} is overdrawn by ${usd(owed + fee)}, including ${usd(fee)} in overdraft fees. Please make a deposit.`,
      at
    );
    return;
  }
  if (step < 3)
    return secureMessage({
      subject: step === 1 ? 'Your account is overdrawn' : 'Final notice: your account will be closed',
      text: `${name} has been overdrawn since ${new Date(since).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}. The balance is ${usd(-owed)}.\n\n${
        step === 1
          ? 'Please bring the balance to zero or above. Payments that arrive may be returned until then.'
          : 'If the balance is not brought to zero within 30 days, we will close the account, report it to Early Warning Services and turn the debt over to a collection agency.'
      }`,
      at,
      mail: true,
      important: step === 2
    });
  // A bank does not write off what the same customer has with it in another account.
  const other = Object.values(money.get().accounts).find(
    (a) =>
      isDeposit(a) &&
      a.id !== account.id &&
      a.owner === account.owner &&
      a.institution === account.institution &&
      a.status === 'active' &&
      balanceAt(a.id, at) >= owed
  );
  if (other) {
    const memo = `For ${name}`;
    take(other.id, { amountCents: owed, merchant: 'RIGHT OF SETOFF', memo, category: 'transfer', at });
    give(account.id, { amountCents: owed, merchant: 'RIGHT OF SETOFF', category: 'transfer', at });
    return secureMessage({
      subject: 'We covered your overdraft from another account',
      text: `${name} was overdrawn for 60 days. As your account agreement allows, we took the ${usd(owed)} from ${nameOf(other)} ${ending(other)}. The account stays open.`,
      at,
      mail: true,
      important: true
    });
  }
  give(account.id, { amountCents: owed, merchant: 'ACCOUNT CHARGED OFF', category: 'other', at });
  setAccount(account.id, { status: 'closed' });
  for (const card of cardsOf(account.id)) setCard(card.id, { frozen: true });
  bank.set((s) => void delete s.overdrafts[account.id]);
  sendToCollections({
    original: account.institution === 'chase' ? 'JPMorgan Chase Bank, N.A.' : 'Mercury',
    reference: `${nameOf(account)} ${ending(account)}`,
    owner: account.owner,
    amountCents: owed,
    at
  });
  secureMessage({
    subject: 'We closed your account',
    text: `We closed ${name} because it was overdrawn for 60 days. The balance of ${usd(owed)} was charged off and assigned to a collection agency.`,
    at,
    mail: true,
    important: true
  });
  record({
    text: `Chase closed ${playerName()}'s account ${ending(account)}, overdrawn by ${usd(owed)}, and sent the debt to collections.`,
    weight: 0.5,
    at
  });
}

export function overdraftDue(account: MoneyAccount): Due | null {
  if (account.balanceCents >= 0) return null;
  const known = bank.get().overdrafts[account.id];
  const since = known?.since ?? wentUnderAt(account.id);
  const step = known?.step ?? 0;
  if (step >= STEPS.length) return null;
  const at = STEPS[step](since);
  return {
    at,
    run: () => {
      if (balanceAt(account.id, at) >= 0) {
        // It was covered in time and went under again later: that is a new overdraft.
        bank.set((s) => void delete s.overdrafts[account.id]);
        const again = wentUnderAt(account.id);
        bank.set((s) => void (s.overdrafts[account.id] = { since: Math.max(again, at + 1), step: 0 }));
        return;
      }
      bank.set((s) => void (s.overdrafts[account.id] = { since, step }));
      overdraftStep(account, step, at);
      bank.set((s) => {
        if (s.overdrafts[account.id]) s.overdrafts[account.id].step = step + 1;
      });
    }
  };
}

/** Forget overdrafts that were covered. */
export function clearOverdrafts(): void {
  const { accounts } = money.get();
  const covered = Object.keys(bank.get().overdrafts).filter((id) => (accounts[id]?.balanceCents ?? 0) >= 0);
  if (covered.length)
    bank.set((s) => {
      for (const id of covered) delete s.overdrafts[id];
    });
}

export function depositsPart(): Due | null {
  const accounts = Object.values(money.get().accounts).filter(holdsMoney);
  return earliest(
    accounts.flatMap((account) => [
      { at: cycleOf(account).nextAt, run: () => closeMonth(account) },
      overdraftDue(account)
    ])
  );
}
