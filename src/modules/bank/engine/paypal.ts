import { clock, DAY, MINUTE } from '@/kernel/clock';
import { clamp } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { currentAccount, restrictionOf } from '@/world/accounts';
import { notify } from '@/world/comms';
import { availableCents, charge, credit, debit, money, openAccount, resolveSource, usd } from '@/world/money';
import { paid as arrived } from '@/world/pay';
import { playerName } from '@/world/player';
import { ending, isDeposit, nameOf } from './accounts';
import { addBankingDays } from './calendar';
import { longDate } from './notice';
import { payPalMail } from './paypal-mail';
import { bank } from './state';
import type { Actor } from '@/contracts/actors';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { MoneyAccount, PaySource, Txn } from '@/contracts/money';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.arrive': {
      accountId: Id;
      amountCents: Cents;
      merchant: string;
      memo?: string;
      ref?: string;
      /** The account it comes out of, as the player calls it. */
      from?: string;
    };
  }
}

/** PayPal's public US fees. */
export const PAYPAL_FEES = {
  /** Goods and services, paid by the seller. */
  goods: (cents: Cents): Cents => Math.round(cents * 0.0299) + 49,
  invoice: (cents: Cents): Cents => Math.round(cents * 0.0349) + 49,
  /** Friends and family out of a card; balance and bank account are free. */
  card: (cents: Cents): Cents => Math.round(cents * 0.029) + 30,
  instant: (cents: Cents): Cents => clamp(Math.round(cents * 0.0175), 25, 2_500)
};

export const payPalAccount = (): MoneyAccount | undefined =>
  currentAccount('paypal')
    ? Object.values(money.get().accounts).find((a) => a.institution === 'paypal' && a.status !== 'closed')
    : undefined;

export function openPayPal(): MoneyAccount {
  return (
    payPalAccount() ??
    openAccount({ kind: 'wallet', institution: 'paypal', name: 'PayPal Balance', holder: playerName() })
  );
}

const keyOf = (source: PaySource): string => ('cardId' in source ? source.cardId : source.accountId);
export const sameMethod = (a: PaySource, b: PaySource): boolean => keyOf(a) === keyOf(b);
export const isLinked = (source: PaySource): boolean =>
  bank.get().paypal.linked.some((l) => sameMethod(l, source));

export function linkMethod(source: PaySource): void {
  if (isLinked(source)) return;
  bank.set((s) => void s.paypal.linked.push(source));
  const { account, card } = resolveSource(source);
  if (account)
    payPalMail({
      subject: card ? 'You linked a card to your account' : 'You linked a bank account',
      text: `${card ? `${card.network === 'visa' ? 'Visa' : card.network === 'mastercard' ? 'Mastercard' : 'American Express'} ending in ${card.last4}` : `${nameOf(account)} ${ending(account)}`} can now be used with PayPal. If this was not you, tell us right away.`
    });
}
export const unlinkMethod = (source: PaySource): void =>
  bank.set((s) => {
    s.paypal.linked = s.paypal.linked.filter((l) => !sameMethod(l, source));
    if (s.paypal.preferred && sameMethod(s.paypal.preferred, source)) s.paypal.preferred = undefined;
  });
export const preferMethod = (source: PaySource | undefined): void =>
  bank.set((s) => void (s.paypal.preferred = source));

export type SendResult = { ok: true; txn: Txn; feeCents: Cents } | { ok: false; message: string };

/** Fee and total before pressing send. */
export function quoteSend(input: { amountCents: Cents; source: PaySource }): {
  feeCents: Cents;
  totalCents: Cents;
} {
  const { card } = resolveSource(input.source);
  const feeCents = card ? PAYPAL_FEES.card(input.amountCents) : 0;
  return { feeCents, totalCents: input.amountCents + feeCents };
}

export const PAYPAL_SEND_LIMIT: Cents = 6_000_000;

export function sendOnPayPal(input: {
  to: Actor;
  amountCents: Cents;
  source: PaySource;
  note: string;
  commercial: boolean;
  /** The request of theirs it answers. */
  ask?: string;
}): SendResult {
  if (restrictionOf('paypal'))
    return { ok: false, message: 'Your account is limited. You cannot send money right now.' };
  if (input.amountCents > PAYPAL_SEND_LIMIT)
    return { ok: false, message: `You can send up to ${usd(PAYPAL_SEND_LIMIT)} in one payment.` };
  const quote = input.commercial ? { feeCents: 0, totalCents: input.amountCents } : quoteSend(input);
  const wallet = payPalAccount();
  const fromBalance = 'accountId' in input.source && input.source.accountId === wallet?.id;
  const paid = charge({
    source: input.source,
    amountCents: quote.totalCents,
    merchant: `PayPal *${input.to.name}`,
    memo: input.note || undefined,
    category: 'other',
    ref: `paypal:${input.commercial ? 'goods' : 'friends'}`
  });
  if (!paid.ok)
    return {
      ok: false,
      message: fromBalance
        ? 'Your PayPal balance is too low for this payment.'
        : 'Your bank or card issuer declined this payment. Try another way to pay.'
    };
  payPalMail({
    subject: `You sent ${usd(input.amountCents)} to ${input.to.name}`,
    text: `You sent ${usd(input.amountCents)} USD to ${input.to.name}.${input.note ? `\n\nYour note: ${input.note}` : ''}\n\nTransaction ID: ${payPalId(paid.txn.id)}\nDate: ${longDate(paid.txn.at)}\nFee: ${usd(quote.feeCents)}\nTotal: ${usd(quote.totalCents)}`
  });
  arrived({
    id: `paypal:${paid.txn.id}`,
    actorId: input.to.id,
    cents: input.amountCents,
    way: 'paypal',
    note: input.note,
    key: input.ask,
    at: paid.txn.at
  });
  return { ok: true, txn: paid.txn, feeCents: quote.feeCents };
}

/** '7XK41052LR338941T': stable per transaction. */
export function payPalId(seed: string): string {
  const letters = '0123456789ABCDEFGHJKLMNPRSTUVWXY';
  let h = 5381;
  return Array.from({ length: 17 }, (_, i) => {
    h = (Math.imul(h, 33) ^ (seed.charCodeAt(i % seed.length) + i * 7)) >>> 0;
    return letters[h % letters.length];
  }).join('');
}

export function receiveOnPayPal(input: {
  from: string;
  amountCents: Cents;
  note: string;
  commercial: boolean;
  ref?: string;
  at?: Ms;
}): void {
  const account = payPalAccount();
  if (!account) return;
  const at = input.at ?? clock.now();
  credit({
    accountId: account.id,
    amountCents: input.amountCents,
    merchant: `Payment from ${input.from}`,
    memo: input.note || undefined,
    category: input.commercial ? 'sales' : 'income',
    ref: input.ref,
    at
  });
  const fee = input.commercial ? PAYPAL_FEES.invoice(input.amountCents) : 0;
  if (fee)
    debit({
      accountId: account.id,
      amountCents: fee,
      merchant: 'PayPal fee',
      memo: `Payment from ${input.from}`,
      category: 'fees',
      ref: input.ref,
      at
    });
  notify({
    appId: 'paypal',
    title: 'PayPal',
    body: `${input.from} sent you ${usd(input.amountCents)}`,
    path: '/activity',
    group: 'paypal',
    at
  });
  payPalMail({
    subject: `You've got money: ${usd(input.amountCents)} from ${input.from}`,
    text: `${input.from} sent you ${usd(input.amountCents)} USD.${input.note ? `\n\nNote: ${input.note}` : ''}${fee ? `\n\nFee: ${usd(fee)}` : ''}\n\nThe money is in your PayPal balance.`,
    at
  });
  if (bank.get().paypal.autoTransfer) {
    const to = bank.get().paypal.linked.find((l) => 'accountId' in l);
    if (to) withdraw({ amountCents: availableCents(money.get().accounts[account.id]), to, instant: false });
  }
}

/** From the balance to a linked bank account (free, one to three banking days) or in minutes for a fee. */
export function withdraw(input: { amountCents: Cents; to: PaySource; instant: boolean }): SendResult {
  const account = payPalAccount();
  const target = resolveSource(input.to).account;
  if (!account || !target) return { ok: false, message: 'Choose where the money should go.' };
  if (restrictionOf('paypal'))
    return { ok: false, message: 'Your account is limited. You cannot withdraw money right now.' };
  const feeCents = input.instant ? PAYPAL_FEES.instant(input.amountCents) : 0;
  if (input.amountCents <= feeCents) return { ok: false, message: 'Enter an amount above the fee.' };
  const taken = charge({
    source: { accountId: account.id },
    amountCents: input.amountCents - feeCents,
    merchant: `Transfer to ${nameOf(target)} ••${target.number.slice(-4)}`,
    memo: input.instant ? 'Instant transfer' : 'Standard transfer',
    category: 'transfer'
  });
  if (!taken.ok) return { ok: false, message: 'Your PayPal balance is too low for this transfer.' };
  if (feeCents)
    debit({
      accountId: account.id,
      amountCents: feeCents,
      merchant: 'Instant transfer fee',
      category: 'fees'
    });
  const now = clock.now();
  schedule(
    'bank.arrive',
    {
      accountId: target.id,
      amountCents: input.amountCents - feeCents,
      merchant: input.instant ? 'PAYPAL INST XFER' : 'PAYPAL TRANSFER',
      ref: `paypal:${taken.txn.id}`
    },
    { at: input.instant ? now + 12 * MINUTE : addBankingDays(now, now % (2 * DAY) < DAY ? 1 : 2, 6) }
  );
  return { ok: true, txn: taken.txn, feeCents };
}

/** Adds money from a linked bank account; it takes three to five banking days. */
export function topUp(fromId: Id, amountCents: Cents): SendResult {
  const account = payPalAccount();
  if (!account) return { ok: false, message: 'You need a PayPal account first.' };
  const paid = charge({
    source: { accountId: fromId },
    amountCents,
    merchant: 'PAYPAL ADD TO BALANCE',
    category: 'transfer'
  });
  if (!paid.ok) return { ok: false, message: 'Your bank did not approve this transfer.' };
  schedule(
    'bank.arrive',
    {
      accountId: account.id,
      amountCents,
      merchant: 'Bank transfer to PayPal balance',
      from: nameOf(money.get().accounts[fromId])
    },
    { at: addBankingDays(clock.now(), 3, 9) }
  );
  return { ok: true, txn: paid.txn, feeCents: 0 };
}

onTask('bank.arrive', ({ from: _from, ...payload }, task) => {
  const account = money.get().accounts[payload.accountId];
  if (!account || account.status === 'closed') {
    // The account is gone: the money goes to whatever deposit account the player has left.
    const other = Object.values(money.get().accounts).find((a) => isDeposit(a) && a.status === 'active');
    if (other) credit({ ...payload, accountId: other.id, category: 'transfer', at: task.at });
    return;
  }
  credit({ ...payload, category: 'transfer', at: task.at });
});
