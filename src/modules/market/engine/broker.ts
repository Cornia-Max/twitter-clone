import { clock, DAY, MINUTE, SECOND } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { currentAccount, restrictAccount, restrictionOf, updateAccount } from '@/world/accounts';
import { deliverEmail, notify } from '@/world/comms';
import { record } from '@/world/journal';
import { charge, credit, money, openAccount, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { ageOf, priceNow, printsBetween, quoteNow } from './book';
import { addBusinessDays, nextOpen, sessionAt } from './calendar';
import { costOf, sellFrom, sharesIn } from './lots';
import {
  averagePrice,
  close,
  COLLAR,
  expiryOf,
  filledCents,
  filledShares,
  isLive,
  neededCents,
  round6,
  stateWhenPlaced,
  step
} from './orders';
import { syncShares } from './register';
import type { Gain, Lot } from './lots';
import type { Fill, Order, OrderType } from './orders';
import type { MoneyAccount } from '@/contracts/money';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'market.approve': { accountId: Id };
    'market.settle': { transferId: Id };
    'market.orders': Record<string, never>;
  }
}

/** What the application asked. Never real identity numbers: the simulated one is made up here. */
export interface Application {
  legalName: string;
  phone: string;
  birthday: string;
  address: string;
  taxId: string;
  employment: string;
  experience: string;
  goal: string;
  income: string;
  trusted?: { name: string; email: string };
  submittedAt: Ms;
}

export interface Brokerage {
  /** Login it belongs to. */
  loginId: Id;
  number: string;
  /** Account of the money layer that holds the cash. */
  cashId: Id;
  status: 'review' | 'active' | 'closed';
  application: Application;
  openedAt?: Ms;
}

export interface CashTransfer {
  id: Id;
  kind: 'deposit' | 'withdrawal';
  method: 'ach' | 'wire' | 'instant';
  /** Bank account on the other side. */
  bankId: Id;
  cents: Cents;
  feeCents: Cents;
  at: Ms;
  settlesAt: Ms;
  status: 'pending' | 'completed' | 'reversed';
  note?: string;
}

/** One execution, for history, statements and the portfolio chart. */
export interface Trade {
  id: Id;
  orderId: Id;
  symbol: string;
  side: 'buy' | 'sell';
  at: Ms;
  shares: number;
  cents: Cents;
}

export interface Dividend {
  id: Id;
  symbol: string;
  exAt: Ms;
  payAt: Ms;
  shares: number;
  perShare: number;
  cents: Cents;
  paid: boolean;
}

export interface Watchlist {
  id: Id;
  name: string;
  symbols: string[];
}

export const broker = createSlice(
  'market_broker',
  () => ({
    accounts: {} as Record<Id, Brokerage>,
    /** Bank accounts linked at Robinhood. */
    banks: [] as Id[],
    orders: [] as Order[],
    lots: [] as Lot[],
    gains: [] as Gain[],
    trades: [] as Trade[],
    transfers: [] as CashTransfer[],
    dividends: [] as Dividend[],
    splits: [] as string[],
    lists: [
      {
        id: 'first',
        name: 'My First List',
        symbols: ['AAPL', 'NVDA', 'TSLA', 'AMZN', 'MSFT', 'GOOGL', 'META', 'AMD']
      }
    ] as Watchlist[],
    recent: [] as string[],
    alerts: [] as { id: Id; symbol: string; above: boolean; price: number; at: Ms; firedAt?: Ms }[]
  }),
  {
    compact: (s) => ({
      ...s,
      orders: [...s.orders.filter(isLive), ...s.orders.filter((o) => !isLive(o)).slice(-600)],
      trades: s.trades.slice(-3000),
      gains: s.gains.slice(-3000),
      transfers: s.transfers.slice(-400),
      recent: s.recent.slice(0, 12),
      alerts: s.alerts.slice(-100)
    })
  }
);

export const SERVICE = 'robinhood';
const LABEL = 'Robinhood';
const MAIL = { name: LABEL, email: 'noreply@robinhood.com' };

/* ------------------------------------------------------- account -------------------------------------------------- */

export function brokerage(): Brokerage | null {
  const login = currentAccount(SERVICE);
  return (login && broker.get().accounts[login.id]) ?? null;
}
export const cashAccount = (): MoneyAccount | undefined => money.get().accounts[brokerage()?.cashId ?? ''];

export const useBrokerage = (loginId: Id | undefined): Brokerage | null =>
  broker.use((s) => ({ own: loginId ? s.accounts[loginId] : undefined })).own ?? null;

export function apply(application: Omit<Application, 'submittedAt'>): Brokerage | null {
  const login = currentAccount(SERVICE);
  // One person, one account: positions and orders belong to it.
  if (!login || Object.keys(broker.get().accounts).length) return null;
  const number = String(crypto.getRandomValues(new Uint32Array(1))[0])
    .padStart(9, '7')
    .slice(-9);
  const cash = openAccount({
    kind: 'prepaid',
    institution: SERVICE,
    name: 'Individual investing',
    holder: application.legalName,
    status: 'pending'
  });
  const own: Brokerage = {
    loginId: login.id,
    number,
    cashId: cash.id,
    status: 'review',
    application: { ...application, submittedAt: clock.now() }
  };
  broker.set((s) => void (s.accounts[login.id] = own));
  updateAccount(login.id, { displayName: application.legalName, phone: application.phone });
  schedule('market.approve', { accountId: login.id }, { in: 70 * SECOND + (cash.openedAt % 160) * SECOND });
  return own;
}

function approve(loginId: Id): void {
  const own = broker.get().accounts[loginId];
  if (own?.status !== 'review') return;
  broker.set((s) => {
    s.accounts[loginId].status = 'active';
    s.accounts[loginId].openedAt = clock.now();
  });
  money.set((s) => void (s.accounts[own.cashId].status = 'active'));
  record({ text: `${playerName()} opened a brokerage account at Robinhood.`, weight: 0.05 });
  deliverEmail({
    from: MAIL,
    brand: SERVICE,
    subject: 'Your application was approved',
    text: `Hi ${own.application.legalName.split(' ')[0]},\n\nYour Robinhood individual investing account ending in ${own.number.slice(-4)} is open. Link your bank and make a deposit to place your first order.\n\nAll investments involve risk and loss of principal is possible.\n\nRobinhood Financial LLC`,
    category: 'updates'
  });
  notify({
    appId: 'robinhood',
    title: 'You’re approved',
    body: 'Your account is open. Fund it to start investing.',
    path: '/transfer/deposit'
  });
}

/** Why the account cannot trade right now, in the words of the app. */
export function blockedReason(): string | null {
  const own = brokerage();
  if (!own) return 'You need an account to trade.';
  if (own.status !== 'active') return 'We’re still reviewing your application.';
  const restriction = restrictionOf(SERVICE);
  if (restriction && restriction.kind !== 'limited') return restriction.reason;
  return cashAccount()?.status === 'active' ? null : 'Your account is restricted. Contact us for help.';
}

/* -------------------------------------------------------- funds --------------------------------------------------- */

export const INSTANT_LIMIT: Cents = 100_000;
export const DAILY_DEPOSIT: Cents = 5_000_000;
const DAILY_WITHDRAWAL: Cents = 5_000_000;
/** What a bank asks for sending a wire. */
export const WIRE_FEE: Cents = 2500;
export const INSTANT_FEE = 0.0175;

export interface Funds {
  cash: Cents;
  buyingPower: Cents;
  withdrawable: Cents;
  /** Held by waiting orders. */
  inOrders: Cents;
  /** Deposits not yet arrived for good. */
  pending: Cents;
  /** Sale proceeds that settle on the next business day. */
  unsettled: Cents;
}

export function fundsOf(
  cash: Cents,
  state: Pick<ReturnType<typeof broker.get>, 'orders' | 'transfers' | 'trades'>,
  now: Ms
): Funds {
  const inOrders = state.orders.reduce((sum, o) => (isLive(o) ? sum + o.heldCents : sum), 0);
  const pending = state.transfers.reduce(
    (sum, t) => (t.kind === 'deposit' && t.method === 'ach' && t.status === 'pending' ? sum + t.cents : sum),
    0
  );
  const unsettled = state.trades.reduce(
    (sum, t) =>
      t.side === 'sell' && now - t.at < 6 * DAY && addBusinessDays(t.at, 1) > now ? sum + t.cents : sum,
    0
  );
  const buyingPower = Math.max(0, cash - Math.max(0, pending - INSTANT_LIMIT) - inOrders);
  return {
    cash,
    buyingPower,
    withdrawable: Math.max(0, Math.min(buyingPower, cash - pending - unsettled - inOrders)),
    inOrders,
    pending,
    unsettled
  };
}
export const funds = (): Funds => fundsOf(cashAccount()?.balanceCents ?? 0, broker.get(), clock.now());

export type Result<T = object> = ({ ok: true } & T) | { ok: false; title: string; message: string };
const no = (title: string, message: string): { ok: false; title: string; message: string } => ({
  ok: false,
  title,
  message
});

export function linkBank(accountId: Id): void {
  if (!money.get().accounts[accountId]) return;
  broker.set((s) => void (s.banks.includes(accountId) || s.banks.push(accountId)));
}
export const unlinkBank = (accountId: Id): void =>
  broker.set((s) => void (s.banks = s.banks.filter((id) => id !== accountId)));

const movedToday = (kind: CashTransfer['kind'], method: CashTransfer['method']): Cents =>
  broker
    .get()
    .transfers.filter((t) => t.kind === kind && t.method === method && clock.now() - t.at < DAY)
    .reduce((sum, t) => sum + t.cents, 0);

export function deposit(
  bankId: Id,
  cents: Cents,
  method: 'ach' | 'wire'
): Result<{ transfer: CashTransfer }> {
  const own = brokerage();
  const blocked = own?.status === 'active' ? null : blockedReason();
  if (!own || blocked) return no('Can’t deposit', blocked ?? '');
  if (cents < 100) return no('Enter a larger amount', 'The smallest deposit is $1.');
  if (method === 'ach' && movedToday('deposit', 'ach') + cents > DAILY_DEPOSIT)
    return no(
      'Daily limit reached',
      `You can deposit up to ${usd(DAILY_DEPOSIT)} per day by bank transfer. For larger amounts use a wire.`
    );
  const now = clock.now();
  const transfer: CashTransfer = {
    id: newId('ach'),
    kind: 'deposit',
    method,
    bankId,
    cents,
    feeCents: method === 'wire' ? WIRE_FEE : 0,
    at: now,
    settlesAt: method === 'wire' ? wireArrival(now) : addBusinessDays(now, 4),
    status: 'pending'
  };
  const paid = charge({
    source: { accountId: bankId },
    amountCents: cents + transfer.feeCents,
    merchant: method === 'wire' ? 'Wire to Robinhood Securities LLC' : 'ROBINHOOD DES:Funds',
    memo: transfer.feeCents ? `Includes a wire fee of ${usd(transfer.feeCents)}` : undefined,
    category: 'transfer',
    ref: `broker:${transfer.id}`,
    at: now
  });
  if (!paid.ok)
    return no(
      'Transfer declined',
      paid.reason === 'insufficient_funds'
        ? 'Your bank account doesn’t have enough money for this deposit.'
        : 'Your bank declined this transfer.'
    );
  // Money from the bank is there at once but only partly usable; a wire arrives as a whole, later.
  if (method === 'ach')
    credit({
      accountId: own.cashId,
      amountCents: cents,
      merchant: 'Deposit',
      category: 'transfer',
      ref: `broker:${transfer.id}`,
      at: now
    });
  broker.set((s) => void s.transfers.push(transfer));
  schedule('market.settle', { transferId: transfer.id }, { at: transfer.settlesAt });
  return { ok: true, transfer };
}

/** Wires move on business days until the afternoon; later ones arrive the next morning. */
function wireArrival(now: Ms): Ms {
  const session = sessionAt(now);
  return session === 'regular' || session === 'pre' ? now + 90 * MINUTE : nextOpen(now) + 45 * MINUTE;
}

export function withdraw(
  bankId: Id,
  cents: Cents,
  method: 'ach' | 'instant'
): Result<{ transfer: CashTransfer }> {
  const own = brokerage();
  const blocked = blockedReason();
  if (!own || blocked) return no('Can’t withdraw', blocked ?? '');
  if (cents < 100) return no('Enter a larger amount', 'The smallest withdrawal is $1.');
  const feeCents = method === 'instant' ? Math.max(100, Math.round(cents * INSTANT_FEE)) : 0;
  if (cents + feeCents > funds().withdrawable)
    return no(
      'Not enough withdrawable cash',
      `You can withdraw up to ${usd(funds().withdrawable)} right now. Deposits and sales have to settle first.`
    );
  if (movedToday('withdrawal', method) + cents > DAILY_WITHDRAWAL)
    return no('Daily limit reached', `You can withdraw up to ${usd(DAILY_WITHDRAWAL)} per day.`);
  const now = clock.now();
  const transfer: CashTransfer = {
    id: newId('ach'),
    kind: 'withdrawal',
    method,
    bankId,
    cents,
    feeCents,
    at: now,
    settlesAt: method === 'instant' ? now + 10 * MINUTE : addBusinessDays(now, 2),
    status: 'pending'
  };
  const out = charge({
    source: { accountId: own.cashId },
    amountCents: cents + feeCents,
    merchant: 'Withdrawal',
    category: 'transfer',
    ref: `broker:${transfer.id}`,
    at: now
  });
  if (!out.ok) return no('Can’t withdraw', out.message);
  broker.set((s) => void s.transfers.push(transfer));
  schedule('market.settle', { transferId: transfer.id }, { at: transfer.settlesAt });
  return { ok: true, transfer };
}

export function settle(id: Id, at: Ms): void {
  const transfer = broker.get().transfers.find((t) => t.id === id);
  if (transfer?.status !== 'pending') return;
  const own = Object.values(broker.get().accounts)[0];
  const bank = money.get().accounts[transfer.bankId];
  const ref = `broker:${id}`;
  let status: CashTransfer['status'] = 'completed';
  if (transfer.kind === 'withdrawal') {
    const arrived = credit({
      accountId: transfer.bankId,
      amountCents: transfer.cents,
      merchant: 'ROBINHOOD DES:CREDITS',
      category: 'transfer',
      ref,
      at
    });
    if (!arrived) {
      status = 'reversed';
      credit({
        accountId: own.cashId,
        amountCents: transfer.cents,
        merchant: 'Withdrawal returned',
        category: 'transfer',
        ref,
        at
      });
    }
  } else if (transfer.method === 'wire')
    credit({
      accountId: own.cashId,
      amountCents: transfer.cents,
      merchant: 'Wire received',
      category: 'transfer',
      ref,
      at
    });
  else if (!bank || bank.status !== 'active' || bank.balanceCents < 0) {
    // The bank takes the money back when the account behind it was overdrawn or frozen in the meantime.
    const back = charge({
      source: { accountId: own.cashId },
      amountCents: transfer.cents,
      merchant: 'Deposit reversal',
      category: 'transfer',
      ref,
      at
    });
    if (back.ok && bank) {
      status = 'reversed';
      credit({
        accountId: bank.id,
        amountCents: transfer.cents,
        merchant: 'ROBINHOOD DES:Funds returned',
        category: 'refund',
        ref,
        at
      });
      restrictAccount(own.loginId, {
        kind: 'limited',
        reason: `Your bank returned your deposit of ${usd(transfer.cents)}. Instant deposits are off for 30 days.`,
        until: at + 30 * DAY,
        label: LABEL,
        contact: 'support@robinhood.com'
      });
    }
  }
  broker.set((s) => {
    const target = s.transfers.find((t) => t.id === id);
    if (target) target.status = status;
  });
  if (status === 'completed' && transfer.cents >= INSTANT_LIMIT)
    notify({
      appId: 'robinhood',
      title: transfer.kind === 'deposit' ? 'Deposit completed' : 'Withdrawal completed',
      body: `Your ${transfer.kind} of ${usd(transfer.cents)} has settled.`,
      path: '/history',
      at
    });
}

/* -------------------------------------------------------- orders -------------------------------------------------- */

export interface Ticket {
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  type: OrderType;
  shares?: number;
  cents?: Cents;
  limit?: number;
  stop?: number;
  tif?: 'gfd' | 'gtc';
  extended?: boolean;
}

export const heldShares = (symbol: string): number => sharesIn(broker.get().lots, symbol);
export const sellable = (symbol: string): number =>
  round6(
    heldShares(symbol) -
      broker
        .get()
        .orders.filter((o) => isLive(o) && o.side === 'sell' && o.symbol === symbol)
        .reduce(
          (sum, o) =>
            sum +
            (o.shares !== undefined ? o.shares - filledShares(o) : o.cents! / 100 / (priceNow(symbol) ?? 1)),
          0
        )
  );

/** Everything the app would complain about before the order can be reviewed. */
export function check(ticket: Ticket): { ok: true } | { ok: false; title: string; message: string } {
  const { symbol, side, type, shares, cents } = ticket;
  const blocked = blockedReason();
  if (blocked) return no('Trading is restricted', blocked);
  const price = priceNow(symbol);
  if (!price) return no('No price right now', `We can’t get a quote for ${symbol}. Try again in a moment.`);
  if (cents === undefined && !(shares && shares > 0))
    return no('Enter an amount', 'How much do you want to trade?');
  if (cents !== undefined && cents < 100)
    return no('Enter a larger amount', 'Dollar-based orders start at $1.');
  const fractional = cents !== undefined || !Number.isInteger(shares);
  if (fractional && type !== 'market')
    return no('Whole shares only', 'Limit and stop orders can only be placed for whole shares.');
  if (ticket.extended && type !== 'limit')
    return no('Limit orders only', 'Outside market hours only limit orders can be placed.');
  if ((type === 'limit' || type === 'stop_limit') && !(ticket.limit && ticket.limit > 0))
    return no('Set a limit price', 'What is the most you’d pay, or the least you’d take, per share?');
  if (type === 'stop' || type === 'stop_limit') {
    if (!(ticket.stop && ticket.stop > 0))
      return no('Set a stop price', 'At what price should your order start?');
    if (side === 'sell' ? ticket.stop >= price : ticket.stop <= price)
      return no(
        'Check your stop price',
        `The stop price of a ${side} order has to be ${side === 'sell' ? 'below' : 'above'} the current price.`
      );
  }
  if (side === 'sell') {
    const available = sellable(symbol);
    const wanted = shares ?? cents! / 100 / price;
    if (wanted > available + 1e-6)
      return no(
        'Not Enough Shares',
        `You can sell up to ${available} ${available === 1 ? 'share' : 'shares'} of ${symbol}.`
      );
    return { ok: true };
  }
  const need = neededCents(ticket, price);
  const { buyingPower } = funds();
  if (need > buyingPower) {
    const fits = Math.floor(
      buyingPower / 100 / ((type === 'market' ? price * COLLAR : ticket.limit) ?? price * COLLAR)
    );
    return no(
      'Not Enough Buying Power',
      cents === undefined
        ? `You don’t have enough buying power to buy ${shares} ${shares === 1 ? 'share' : 'shares'} of ${symbol}. ${fits > 0 ? `You can purchase ${fits} ${fits === 1 ? 'share' : 'shares'} with your ${usd(buyingPower)} buying power.` : 'Please deposit funds or place a smaller order.'}`
        : `You have ${usd(buyingPower)} in buying power. Please deposit funds or place a smaller order.`
    );
  }
  return { ok: true };
}

export function place(ticket: Ticket): Result<{ order: Order }> {
  const verdict = check(ticket);
  if (!verdict.ok) return verdict;
  const now = clock.now();
  const price = priceNow(ticket.symbol)!;
  const { tif = 'gfd', extended = false } = ticket;
  const order: Order = {
    id: newId('ord'),
    symbol: ticket.symbol,
    name: ticket.name,
    side: ticket.side,
    type: ticket.type,
    shares: ticket.cents === undefined ? round6(ticket.shares!) : undefined,
    cents: ticket.cents,
    limit:
      ticket.type === 'market' && ticket.side === 'buy' && ticket.cents === undefined
        ? Math.round(price * COLLAR * 100) / 100
        : ticket.limit,
    stop: ticket.stop,
    tif,
    extended,
    state: stateWhenPlaced({ extended }, now),
    placedAt: now,
    settledAt: now,
    expiresAt: expiryOf(ticket.type, tif, extended, now),
    fills: [],
    heldCents: ticket.side === 'buy' ? neededCents(ticket, price) : 0
  };
  broker.set((s) => void s.orders.push(order));
  schedule('market.orders', {}, { in: 1.5 * SECOND, key: 'market.orders' });
  return { ok: true, order };
}

export function cancel(id: Id, note?: string): boolean {
  const order = broker.get().orders.find((o) => o.id === id);
  if (!order || !isLive(order)) return false;
  save({ ...close(order, 'canceled', clock.now()), note });
  return true;
}

const save = (order: Order): void =>
  broker.set((s) => {
    const index = s.orders.findIndex((o) => o.id === order.id);
    if (index >= 0) s.orders[index] = order;
  });

/** Moves money and shares for one execution. False when the cash was gone in the meantime. */
function book(order: Order, fill: Fill): boolean {
  const own = Object.values(broker.get().accounts)[0];
  const trade: Trade = {
    id: newId('trd'),
    orderId: order.id,
    symbol: order.symbol,
    side: order.side,
    at: fill.at,
    shares: fill.shares,
    cents: fill.cents
  };
  const input = {
    amountCents: fill.cents,
    merchant: `${order.name} (${order.symbol})`,
    memo: `${order.side === 'buy' ? 'Bought' : 'Sold'} ${fill.shares} ${fill.shares === 1 ? 'share' : 'shares'} at ${usd(Math.round(fill.price * 100))}`,
    category: 'investment' as const,
    ref: `order:${order.id}`,
    at: fill.at
  };
  if (order.side === 'buy') {
    if (!charge({ ...input, source: { accountId: own.cashId } }).ok) return false;
    broker.set((s) => {
      s.lots.push({
        id: trade.id,
        symbol: order.symbol,
        at: fill.at,
        shares: fill.shares,
        costCents: fill.cents
      });
      s.trades.push(trade);
    });
    return true;
  }
  if (heldShares(order.symbol) + 1e-6 < fill.shares) return false;
  credit({ ...input, accountId: own.cashId });
  const { lots, gains } = sellFrom(broker.get().lots, {
    symbol: order.symbol,
    shares: fill.shares,
    cents: fill.cents,
    at: fill.at
  });
  broker.set((s) => {
    s.lots = lots;
    s.gains.push(...gains);
    s.trades.push(trade);
  });
  return true;
}

const TYPE: Record<OrderType, string> = {
  market: 'market',
  limit: 'limit',
  stop: 'stop',
  stop_limit: 'stop limit'
};
export const orderTitle = (order: Pick<Order, 'type' | 'side'>): string =>
  `${TYPE[order.type]} ${order.side}`.replace(/^./, (c) => c.toUpperCase());

function report(order: Order): void {
  const shares = filledShares(order);
  const at = order.closedAt ?? clock.now();
  const amount = `${shares} ${shares === 1 ? 'share' : 'shares'} of ${order.symbol}`;
  if (order.state === 'filled') {
    const total = filledCents(order);
    const text = `Your ${TYPE[order.type]} order to ${order.side} ${amount} was filled at an average price of ${usd(Math.round(averagePrice(order) * 100))} per share.`;
    notify({ appId: 'robinhood', title: 'Order filled', body: text, path: `/order/${order.id}`, at });
    deliverEmail({
      from: MAIL,
      brand: SERVICE,
      subject: `Your order to ${order.side} ${order.symbol} has been filled`,
      text: `${text}\n\nTotal: ${usd(total)}\nCommission: $0.00\n\nYour trade confirmation will be available in the app.\n\nRobinhood Financial LLC`,
      category: 'updates',
      at
    });
    record({
      text: `${playerName()} ${order.side === 'buy' ? 'bought' : 'sold'} ${amount} for ${usd(total)}.`,
      weight: total > 10_000_000 ? 0.35 : total > 500_000 ? 0.12 : 0.04,
      at
    });
  } else if (order.state === 'expired' || order.state === 'rejected')
    notify({
      appId: 'robinhood',
      title: order.state === 'expired' ? 'Order expired' : 'Order rejected',
      body: `Your ${TYPE[order.type]} order for ${order.symbol} ${order.state === 'expired' ? 'was not filled in time' : `was rejected${order.note ? `: ${order.note}` : ''}`}.`,
      path: `/order/${order.id}`,
      at
    });
}

let working = false;
/** Takes every waiting order through what the market did since it was last looked at. */
export async function processOrders(now: Ms = clock.now()): Promise<void> {
  if (working) return;
  working = true;
  try {
    const symbols = new Set(
      broker
        .get()
        .orders.filter(isLive)
        .map(({ symbol }) => symbol)
    );
    for (const symbol of symbols) {
      const waiting = broker.get().orders.filter((o) => isLive(o) && o.symbol === symbol);
      const prints = await printsBetween(symbol, Math.min(...waiting.map((o) => o.settledAt)), now);
      if (!prints.length) continue;
      let traded = false;
      for (const { id } of waiting) {
        for (const print of prints) {
          const order = broker.get().orders.find((o) => o.id === id);
          if (!order || !isLive(order)) break;
          const result = step(order, print);
          let next = result.order;
          if (result.fill) {
            // Orders of a suspended account do not trade any more, and money that left meanwhile cannot be spent.
            if (blockedReason() || !book(order, result.fill))
              next = { ...close(order, 'rejected', print.at), note: 'not enough buying power' };
            else traded = true;
            if (isLive(next) && next.side === 'buy')
              next = { ...next, heldCents: Math.max(0, order.heldCents - result.fill.cents) };
          }
          save(next);
          if (!isLive(next)) report(next);
        }
      }
      if (traded) await syncShares(symbol, heldShares(symbol), costOf(broker.get().lots, symbol));
    }
  } finally {
    working = false;
  }
}

export const waitingSymbols = (): string[] => [
  ...new Set([
    ...broker
      .get()
      .orders.filter(isLive)
      .map(({ symbol }) => symbol),
    ...broker
      .get()
      .alerts.filter(({ firedAt }) => !firedAt)
      .map(({ symbol }) => symbol)
  ])
];

/* ------------------------------------------------------ positions ------------------------------------------------- */

export interface Position {
  symbol: string;
  shares: number;
  costCents: Cents;
}
export function positionsOf(lots: Lot[]): Position[] {
  return [...new Set(lots.map(({ symbol }) => symbol))]
    .map((symbol) => ({ symbol, shares: sharesIn(lots, symbol), costCents: costOf(lots, symbol) }))
    .filter(({ shares }) => shares > 1e-6);
}

export function toggleWatch(symbol: string, listId = broker.get().lists[0]?.id): void {
  broker.set((s) => {
    const list = s.lists.find((l) => l.id === listId);
    if (!list) return;
    list.symbols = list.symbols.includes(symbol)
      ? list.symbols.filter((x) => x !== symbol)
      : [symbol, ...list.symbols];
  });
}

export function setAlert(symbol: string, price: number): void {
  const above = price > (priceNow(symbol) ?? 0);
  broker.set((s) => void s.alerts.push({ id: newId('alert'), symbol, above, price, at: clock.now() }));
}
function checkAlerts(now: Ms): void {
  for (const alert of broker.get().alerts) {
    if (alert.firedAt || ageOf(alert.symbol) > 5 * MINUTE) continue;
    const quote = quoteNow(alert.symbol, now);
    if (!quote || (alert.above ? quote.price < alert.price : quote.price > alert.price)) continue;
    broker.set((s) => {
      const target = s.alerts.find(({ id }) => id === alert.id);
      if (target) target.firedAt = now;
    });
    notify({
      appId: 'robinhood',
      title: `${alert.symbol} is ${alert.above ? 'above' : 'below'} ${usd(Math.round(alert.price * 100))}`,
      body: `${quote.name} is trading at ${usd(Math.round(quote.price * 100))}.`,
      path: `/stocks/${alert.symbol}`
    });
  }
}

export function startBroker(): Unsubscribe[] {
  return [
    onTask('market.approve', ({ accountId }) => approve(accountId)),
    onTask('market.settle', ({ transferId }, task) => settle(transferId, task.at)),
    onTask('market.orders', () => processOrders())
  ];
}

export async function tickBroker(now: Ms): Promise<void> {
  if (broker.get().orders.some(isLive)) await processOrders(now);
  checkAlerts(now);
}
