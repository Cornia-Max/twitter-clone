import { clamp } from '@/kernel/rng';
import { endOfDay, nextOpen, sessionAt } from './calendar';
import type { Cents, Id, Ms } from '@/contracts/common';

export type OrderType = 'market' | 'limit' | 'stop' | 'stop_limit';
export type OrderState =
  'queued' | 'open' | 'partially_filled' | 'filled' | 'canceled' | 'expired' | 'rejected';

export interface Fill {
  at: Ms;
  shares: number;
  /** Dollars per share. */
  price: number;
  cents: Cents;
}

export interface Order {
  id: Id;
  symbol: string;
  name: string;
  side: 'buy' | 'sell';
  type: OrderType;
  /** Shares wanted. For orders in dollars it is not known before the fill. */
  shares?: number;
  /** Orders in dollars: what may be spent, or raised. */
  cents?: Cents;
  limit?: number;
  stop?: number;
  /** A stop order that was reached lives on as a market or limit order. */
  triggered?: boolean;
  /** gfd: good for the day; gtc: until canceled, at most 90 days. */
  tif: 'gfd' | 'gtc';
  /** Early, late and overnight sessions too. Limit orders for whole shares only. */
  extended: boolean;
  state: OrderState;
  placedAt: Ms;
  /** Everything before was already looked at. */
  settledAt: Ms;
  expiresAt: Ms;
  closedAt?: Ms;
  fills: Fill[];
  /** Why it was rejected or cancelled by somebody else. */
  note?: string;
  /** Cash set aside for a purchase. */
  heldCents: Cents;
}

/** What the market did up to `at`: the last price, and the extremes on the way there. */
export interface Print {
  at: Ms;
  price: number;
  high?: number;
  low?: number;
  /** Shares that usually change hands per minute. */
  perMinute: number;
  /** Time the print covers. */
  spanMs: Ms;
}

export const isLive = ({ state }: Order): boolean =>
  state === 'queued' || state === 'open' || state === 'partially_filled';
export const filledShares = ({ fills }: Order): number => round6(fills.reduce((sum, f) => sum + f.shares, 0));
export const filledCents = ({ fills }: Order): Cents => fills.reduce((sum, f) => sum + f.cents, 0);
export const averagePrice = (order: Order): number =>
  filledShares(order) ? filledCents(order) / 100 / filledShares(order) : 0;
export const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Above this a market buy is not filled: brokers send it as a limit order five percent over the last price. */
export const COLLAR = 1.05;
/** An order may take this part of the trading going on. */
const PARTICIPATION = 0.1;
const DAY_90 = 90 * 24 * 3_600_000;

/** Half the difference between bid and ask, wider when little is traded and outside regular hours. */
export function halfSpread(price: number, perMinute: number, regular: boolean): number {
  const traded = Math.max(1, perMinute * price);
  const share = clamp(0.03 / Math.sqrt(traded), 0.00004, 0.01) * (regular ? 1 : 3);
  return Math.max(0.005, price * share);
}

export function expiryOf(type: OrderType, tif: Order['tif'], extended: boolean, placedAt: Ms): Ms {
  // A market order placed at night waits for the opening, and is gone when that day ends.
  return tif === 'gtc' && type !== 'market' ? placedAt + DAY_90 : endOfDay(placedAt, extended);
}

const trades = (order: Order, at: Ms): boolean => {
  const session = sessionAt(at);
  return session === 'regular' || (order.extended && session !== 'closed');
};

export const stateWhenPlaced = (order: Pick<Order, 'extended'>, at: Ms): OrderState =>
  trades(order as Order, at) ? 'open' : 'queued';

/** Takes an order through one stretch of the market. Pure: same print, same result, whenever it is computed. */
export function step(order: Order, print: Print): { order: Order; fill?: Fill } {
  if (!isLive(order) || print.at <= order.settledAt) return { order };
  const next: Order = { ...order, settledAt: print.at };
  if (print.at >= order.expiresAt) return { order: close(next, 'expired', order.expiresAt) };
  if (!trades(order, print.at)) return { order: next };
  if (next.state === 'queued') next.state = 'open';

  const high = Math.max(print.high ?? print.price, print.price);
  const low = Math.min(print.low ?? print.price, print.price);
  const buying = order.side === 'buy';
  const stops = order.type === 'stop' || order.type === 'stop_limit';
  if (stops && !order.triggered) {
    if (buying ? high < order.stop! : low > order.stop!) return { order: next };
    next.triggered = true;
  }

  const spread = halfSpread(print.price, print.perMinute, sessionAt(print.at) === 'regular');
  let price = print.price + (buying ? spread : -spread);
  if (stops && !order.triggered)
    // It becomes an order at the stop, and gets what the market gives from there.
    price = buying ? Math.max(price, order.stop!) : Math.min(price, order.stop!);
  if (order.type === 'limit' || order.type === 'stop_limit') {
    const limit = order.limit!;
    if (buying ? low > limit : high < limit) return { order: next };
    price = buying ? Math.min(price, limit) : Math.max(price, limit);
  } else if (buying && order.limit && price > order.limit) return { order: next };
  price = Math.round(price * 10_000) / 10_000;
  if (price <= 0) return { order: next };

  const done = filledShares(order);
  const wanted =
    order.shares !== undefined ? order.shares - done : (order.cents! - filledCents(order)) / 100 / price;
  const minutes = Math.max(1, print.spanMs / 60_000);
  const offered = Math.max(1, print.perMinute * PARTICIPATION * minutes);
  const whole = order.shares !== undefined && Number.isInteger(order.shares);
  const amount = Math.min(wanted, whole ? Math.floor(offered) : offered);
  const shares = round6(amount);
  if (shares <= 0) return { order: close(next, 'filled', print.at) };
  const rest = wanted - shares;
  const finished = rest < 1e-6 || (order.cents !== undefined && rest * price < 0.01);
  const cents =
    order.cents !== undefined && finished
      ? order.cents - filledCents(order)
      : Math.round(shares * price * 100);
  const fill: Fill = { at: print.at, shares, price, cents };
  next.fills = [...order.fills, fill];
  return { order: finished ? close(next, 'filled', print.at) : { ...next, state: 'partially_filled' }, fill };
}

/** An order that ends with something in hand keeps it: the rest is what expired or was cancelled. */
export function close(order: Order, state: 'filled' | 'expired' | 'canceled' | 'rejected', at: Ms): Order {
  return { ...order, state, closedAt: at, heldCents: 0 };
}

/** Cash an order has to have behind it. */
export function neededCents(
  input: Pick<Order, 'type' | 'shares' | 'cents' | 'limit' | 'stop'>,
  price: number
): Cents {
  if (input.cents !== undefined) return input.cents;
  const per =
    input.type === 'market' ? price * COLLAR : (input.limit ?? Math.max(input.stop ?? 0, price) * COLLAR);
  return Math.ceil((input.shares ?? 0) * per * 100);
}

/** "Queued for Mon, 9:30 AM": when it can trade first. */
export const firstChance = (order: Pick<Order, 'extended'>, at: Ms): Ms =>
  trades(order as Order, at) ? at : nextOpen(at);
