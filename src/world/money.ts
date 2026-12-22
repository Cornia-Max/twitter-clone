import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { rng } from '@/kernel/rng';
import { onTask, schedule, cancelTask } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { playerName } from './player';
import type {
  AccountKind,
  ChargeRequest,
  ChargeResult,
  DeclineReason,
  MoneyAccount,
  PaymentCard,
  PaySource,
  Subscription,
  Txn,
  TxnCategory
} from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';

declare module '@/kernel/bus' {
  interface WorldEvents {
    'money.txn': Txn;
    'money.declined': { request: ChargeRequest; reason: DeclineReason; message: string };
    'money.subscription': {
      subscription: Subscription;
      event: 'started' | 'renewed' | 'failed' | 'canceled';
    };
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'money.renew': { subscriptionId: Id };
  }
}

export const money = createSlice(
  'money',
  () => ({
    accounts: {} as Record<Id, MoneyAccount>,
    cards: {} as Record<Id, PaymentCard>,
    /** Newest first. */
    txns: [] as Txn[],
    subscriptions: {} as Record<Id, Subscription>
  }),
  { compact: (s) => ({ ...s, txns: s.txns.slice(0, 12_000) }) }
);

export const usd = (cents: Cents, options: { compact?: boolean; sign?: boolean } = {}): string => {
  // Without it nothing taken away is printed as -$0.00.
  const value = cents / 100 + 0;
  const text =
    options.compact && Math.abs(value) >= 10_000
      ? new Intl.NumberFormat('en-US', {
          style: 'currency',
          currency: 'USD',
          notation: 'compact',
          maximumFractionDigits: 2
        }).format(value)
      : new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
  return options.sign && cents > 0 ? `+${text}` : text;
};

/* ------------------------------------------------ accounts & cards ----------------------------------------------- */

export function openAccount(input: {
  kind: AccountKind;
  institution: string;
  name: string;
  owner?: 'personal' | 'business';
  holder?: string;
  balanceCents?: Cents;
  creditLimitCents?: Cents;
  aprBps?: number;
  status?: MoneyAccount['status'];
}): MoneyAccount {
  const id = newId('acct');
  const r = rng(id);
  const account: MoneyAccount = {
    id,
    owner: 'personal',
    holder: playerName(),
    number: Array.from({ length: 12 }, () => r.int(0, 9)).join(''),
    routing: `0${r.int(10000000, 99999999)}`,
    openedAt: clock.now(),
    status: 'active',
    ...input,
    balanceCents: input.balanceCents ?? 0
  };
  money.set((s) => void (s.accounts[id] = account));
  return account;
}

const luhnSum = (digits: string): number =>
  [...digits].reverse().reduce((sum, char, i) => {
    let n = Number(char);
    if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
    return sum + n;
  }, 0);

/**
 * Real card numbers always pass the Luhn check; every card issued in this world deliberately fails it. That makes the
 * two impossible to confuse: anything that passes is a real card and must be refused and forgotten.
 */
export function looksLikeRealCard(pan: string): boolean {
  const digits = pan.replace(/\D/g, '');
  return digits.length >= 13 && digits.length <= 19 && luhnSum(digits) % 10 === 0;
}
export const REAL_CARD_WARNING =
  'That looks like a real card. Mirrorworld only takes cards issued inside the simulation. Nothing was saved; never enter real payment details here.';

export function issueCard(input: {
  accountId: Id;
  kind: PaymentCard['kind'];
  label: string;
  network?: PaymentCard['network'];
  holder?: string;
  zip?: string;
  monthlyLimitCents?: Cents;
}): PaymentCard {
  const id = newId('card');
  const r = rng(id);
  const network = input.network ?? 'visa';
  const length = network === 'amex' ? 15 : 16;
  const body =
    (network === 'amex' ? '37' : network === 'mastercard' ? '5555' : '4147') +
    Array.from({ length }, () => r.int(0, 9)).join('');
  let pan = body.slice(0, length);
  if (looksLikeRealCard(pan)) pan = pan.slice(0, -1) + String((Number(pan.at(-1)) + 3) % 10);
  const card: PaymentCard = {
    id,
    accountId: input.accountId,
    network,
    pan,
    last4: pan.slice(-4),
    expMonth: r.int(1, 12),
    expYear: new Date(clock.now()).getFullYear() + r.int(3, 5),
    cvc: Array.from({ length: network === 'amex' ? 4 : 3 }, () => r.int(0, 9)).join(''),
    holder: input.holder ?? playerName(),
    zip: input.zip ?? String(r.int(10001, 99950)),
    kind: input.kind,
    label: input.label,
    frozen: false,
    monthlyLimitCents: input.monthlyLimitCents,
    createdAt: clock.now()
  };
  money.set((s) => {
    const account = s.accounts[input.accountId];
    const first = !Object.values(s.cards).some((c) => c.accountId === input.accountId && !c.frozen);
    // A credit card account goes by the number on its card.
    if (account?.kind === 'credit' && first) account.number = pan;
    s.cards[id] = card;
  });
  return card;
}

/** Matches typed card details against cards issued in this world. */
export function findCard(input: {
  pan: string;
  expMonth: number;
  expYear: number;
  cvc: string;
}): PaymentCard | undefined {
  const pan = input.pan.replace(/\D/g, '');
  const year = input.expYear < 100 ? 2000 + input.expYear : input.expYear;
  return Object.values(money.get().cards).find(
    (c) => c.pan === pan && c.expMonth === input.expMonth && c.expYear === year && c.cvc === input.cvc
  );
}

/* ---------------------------------------------------- movement --------------------------------------------------- */

function post(entry: Omit<Txn, 'id'>): Txn {
  const txn: Txn = { ...entry, id: newId('txn') };
  money.set((s) => {
    if (txn.status !== 'declined') s.accounts[txn.accountId].balanceCents += txn.amountCents;
    s.txns.unshift(txn);
  });
  bus.emit('money.txn', txn);
  return txn;
}

/** What could be spent from an account right now, including unused credit. */
export function availableCents(account: MoneyAccount): Cents {
  return account.status === 'active' ? account.balanceCents + (account.creditLimitCents ?? 0) : 0;
}

export function resolveSource(source: PaySource): { account?: MoneyAccount; card?: PaymentCard } {
  const { accounts, cards } = money.get();
  if ('cardId' in source) {
    const card = cards[source.cardId];
    return { card, account: card && accounts[card.accountId] };
  }
  return { account: accounts[source.accountId] };
}

/** Takes money. The only way anything in the world gets paid for. */
export function charge(request: ChargeRequest): ChargeResult {
  const { account, card } = resolveSource(request.source);
  const at = request.at ?? clock.now();
  const amount = Math.round(request.amountCents);

  const decline = (reason: DeclineReason, message: string): ChargeResult => {
    if (account)
      post({
        accountId: account.id,
        at,
        amountCents: -amount,
        merchant: request.merchant,
        memo: message,
        category: request.category,
        status: 'declined',
        cardId: card?.id,
        ref: request.ref
      });
    bus.emit('money.declined', { request, reason, message });
    return { ok: false, reason, message };
  };

  if (!Number.isFinite(amount) || amount < 0) return decline('invalid_amount', 'Invalid amount.');
  if (!account || account.status === 'closed')
    return decline('not_found', 'This payment method is no longer valid.');
  if (card?.frozen)
    return decline('card_frozen', 'Your card is locked. Unlock it in your bank app and try again.');
  if (account.status !== 'active') return decline('account_frozen', 'Your bank has restricted this account.');
  if (card?.monthlyLimitCents) {
    const spent = money
      .get()
      .txns.filter((t) => t.cardId === card.id && t.status !== 'declined' && at - t.at < 30 * DAY)
      .reduce((sum, t) => sum - Math.min(0, t.amountCents), 0);
    if (spent + amount > card.monthlyLimitCents)
      return decline('limit_exceeded', 'This charge is over the limit set for this card.');
  }
  if (availableCents(account) < amount)
    return decline(
      'insufficient_funds',
      card ? 'Your card has insufficient funds.' : `There is not enough money in ${account.name}.`
    );

  return {
    ok: true,
    txn: post({
      accountId: account.id,
      at,
      amountCents: -amount,
      merchant: request.merchant,
      memo: request.memo,
      category: request.category,
      status: card ? 'pending' : 'posted',
      cardId: card?.id,
      ref: request.ref
    })
  };
}

export function credit(input: {
  accountId: Id;
  amountCents: Cents;
  merchant: string;
  memo?: string;
  category: TxnCategory;
  ref?: string;
  at?: Ms;
}): Txn | null {
  const account = money.get().accounts[input.accountId];
  if (!account || account.status === 'closed') return null;
  return post({
    ...input,
    amountCents: Math.abs(Math.round(input.amountCents)),
    at: input.at ?? clock.now(),
    status: 'posted'
  });
}

/** Force a debit even below zero: bank fees, chargebacks, court-ordered levies, usage already consumed. */
export function debit(input: {
  accountId: Id;
  amountCents: Cents;
  merchant: string;
  memo?: string;
  category: TxnCategory;
  ref?: string;
  at?: Ms;
}): Txn | null {
  if (!money.get().accounts[input.accountId]) return null;
  return post({
    ...input,
    amountCents: -Math.abs(Math.round(input.amountCents)),
    at: input.at ?? clock.now(),
    status: 'posted'
  });
}

export function transfer(fromId: Id, toId: Id, amountCents: Cents, memo = 'Transfer'): ChargeResult {
  const { accounts } = money.get();
  const to = accounts[toId];
  if (!to) return { ok: false, reason: 'not_found', message: 'Destination account not found.' };
  const out = charge({
    source: { accountId: fromId },
    amountCents,
    merchant: `Transfer to ${to.name}`,
    memo,
    category: 'transfer'
  });
  if (out.ok)
    credit({
      accountId: toId,
      amountCents,
      merchant: `Transfer from ${accounts[fromId].name}`,
      memo,
      category: 'transfer'
    });
  return out;
}

export function refund(txnId: Id, amountCents?: Cents): Txn | null {
  const original = money.get().txns.find(({ id }) => id === txnId);
  if (
    !original ||
    original.amountCents >= 0 ||
    original.status === 'refunded' ||
    original.status === 'declined'
  )
    return null;
  if (!amountCents || amountCents >= -original.amountCents)
    money.set((s) => {
      const target = s.txns.find(({ id }) => id === txnId);
      if (target) target.status = 'refunded';
    });
  return credit({
    accountId: original.accountId,
    amountCents: amountCents ?? -original.amountCents,
    merchant: original.merchant,
    memo: 'Refund',
    category: 'refund',
    ref: original.ref
  });
}

/* -------------------------------------------------- subscriptions ------------------------------------------------- */

const lastDayOf = (year: number, month: number): number => new Date(year, month + 1, 0).getDate();

/**
 * The same day one interval later, or the last day of a month that is too short for it. `since` is when the first period
 * began: it brings a plan from the 31st back to the 31st after a February.
 */
export function nextRenewal(from: Ms, interval: Subscription['interval'], since: Ms = from): Ms {
  if (interval === 'day') return from + DAY;
  if (interval === 'week') return from + 7 * DAY;
  const date = new Date(from);
  const [year, month] = [date.getFullYear(), date.getMonth()];
  const cutShort = date.getDate() === lastDayOf(year, month);
  const day = cutShort ? Math.max(date.getDate(), new Date(since).getDate()) : date.getDate();
  const next = new Date(year, month + (interval === 'month' ? 1 : 12));
  date.setFullYear(
    next.getFullYear(),
    next.getMonth(),
    Math.min(day, lastDayOf(next.getFullYear(), next.getMonth()))
  );
  return date.getTime();
}

/** Charges the first period immediately, or after the trial, and renews by itself until cancelled or unpayable. */
export function subscribe(
  plan: Omit<Subscription, 'id' | 'startedAt' | 'nextAt' | 'status' | 'failedAttempts'>
): { ok: true; subscription: Subscription } | { ok: false; message: string } {
  const now = clock.now();
  if (!plan.trialUntil) {
    const first = charge({
      source: plan.source,
      amountCents: plan.amountCents,
      merchant: plan.merchant,
      memo: plan.plan,
      category: plan.category,
      ref: plan.ref
    });
    if (!first.ok) return first;
  }
  const subscription: Subscription = {
    ...plan,
    id: newId('sub'),
    startedAt: now,
    nextAt: plan.trialUntil ?? nextRenewal(now, plan.interval),
    status: 'active',
    failedAttempts: 0
  };
  money.set((s) => void (s.subscriptions[subscription.id] = subscription));
  schedule(
    'money.renew',
    { subscriptionId: subscription.id },
    { at: subscription.nextAt, key: `renew:${subscription.id}` }
  );
  bus.emit('money.subscription', { subscription, event: 'started' });
  return { ok: true, subscription };
}

export function cancelSubscription(id: Id): void {
  cancelTask(`renew:${id}`);
  money.set((s) => {
    if (s.subscriptions[id]) s.subscriptions[id].status = 'canceled';
  });
  const subscription = money.get().subscriptions[id];
  if (subscription) bus.emit('money.subscription', { subscription, event: 'canceled' });
}

const RETRY_DAYS = [1, 2, 4, 7];

onTask('money.renew', ({ subscriptionId }, task) => {
  const sub = money.get().subscriptions[subscriptionId];
  if (!sub || sub.status === 'canceled') return;
  const result = charge({
    source: sub.source,
    amountCents: sub.amountCents,
    merchant: sub.merchant,
    memo: sub.plan,
    category: sub.category,
    ref: sub.ref,
    at: task.at
  });
  const since = sub.trialUntil ?? sub.startedAt;
  money.set((s) => {
    const target = s.subscriptions[subscriptionId];
    if (result.ok) {
      target.status = 'active';
      target.failedAttempts = 0;
      target.nextAt = nextRenewal(sub.failedAttempts ? task.at : sub.nextAt, sub.interval, since);
    } else if (target.failedAttempts >= RETRY_DAYS.length) target.status = 'canceled';
    else {
      target.status = 'past_due';
      target.nextAt = task.at + RETRY_DAYS[target.failedAttempts] * DAY;
      target.failedAttempts++;
    }
  });
  const updated = money.get().subscriptions[subscriptionId];
  if (updated.status !== 'canceled')
    schedule('money.renew', { subscriptionId }, { at: updated.nextAt, key: `renew:${subscriptionId}` });
  bus.emit('money.subscription', {
    subscription: updated,
    event: result.ok ? 'renewed' : updated.status === 'canceled' ? 'canceled' : 'failed'
  });
});

/* ----------------------------------------------------- overview --------------------------------------------------- */

const LIQUID: AccountKind[] = ['checking', 'savings', 'wallet', 'merchant'];

/** Cash the player can actually get at, across every institution. */
export const liquidCents = (): Cents =>
  Object.values(money.get().accounts)
    .filter((a) => a.status !== 'closed' && LIQUID.includes(a.kind))
    .reduce((sum, a) => sum + a.balanceCents, 0);

export const owedCents = (): Cents =>
  Object.values(money.get().accounts)
    .filter((a) => a.status !== 'closed' && a.balanceCents < 0)
    .reduce((sum, a) => sum - a.balanceCents, 0);

/** Net flow over a window, ignoring internal transfers. */
export function cashflow(sinceMs: Ms): { inCents: Cents; outCents: Cents } {
  let inCents = 0;
  let outCents = 0;
  for (const txn of money.get().txns) {
    if (txn.at < sinceMs) break;
    if (txn.category === 'transfer' || txn.status === 'declined') continue;
    if (txn.amountCents > 0) inCents += txn.amountCents;
    else outCents -= txn.amountCents;
  }
  return { inCents, outCents };
}
