import { useMemo } from 'react';
import { clock, DAY, HOUR, SECOND, useNow } from '@/kernel/clock';
import { money } from '@/world/money';
import { useQuotes } from '../../engine/book';
import { broker, fundsOf, positionsOf } from '../../engine/broker';
import { tradingDay } from '../../engine/calendar';
import { useHistories } from './kit';
import type { TradingDay } from '../../engine/calendar';
import type { Brokerage, CashTransfer, Funds, Trade } from '../../engine/broker';
import type { Quote } from '../../engine/book';
import type { Cents } from '@/contracts/common';
import type { Txn } from '@/contracts/money';
import type { Spot } from './chart';
import type { MarketHistory, QuoteRange } from '@/contracts/mirror';

export interface Row {
  symbol: string;
  shares: number;
  costCents: Cents;
  quote?: Quote;
  valueCents: Cents;
  /** Since yesterday's close, or since bought today. */
  todayCents: Cents;
}

/** The trading day whose prices are "today", and the end of the one before: gains of the day count from there. */
export function today(now: number): { from: number; until: number; closedBefore: number } {
  const days: TradingDay[] = [];
  for (let i = 0; i < 14 && days.length < 2; i++) {
    const open = tradingDay(now - i * DAY);
    if (open && open.openAt <= now && open.openAt !== days[0]?.openAt) days.push(open);
  }
  const [last, before] = days;
  return { from: last.openAt - 5.5 * HOUR, until: last.endAt, closedBefore: before.closeAt };
}

/**
 * Before the exchange opens the price source knows only the few minutes since four in the morning. The day that is still
 * shown then comes from the bars of the week.
 */
export function useDays(days: Record<string, Spot[] | undefined>, now: number): Record<string, Spot[]> {
  const { from } = today(now);
  const cut = Object.keys(days).filter((symbol) => {
    const first = days[symbol]?.[0];
    return first && first.at > from + 6 * HOUR;
  });
  const weeks = useHistories(cut.sort(), '1W');
  return Object.fromEntries(
    Object.entries(days).map(([symbol, day = []]) => {
      const earlier = (cut.includes(symbol) ? weeks[symbol]?.bars : undefined) ?? [];
      return [symbol, [...earlier.filter(({ at }) => at >= from && at < day[0].at), ...day]];
    })
  );
}

export function todayOf(row: Pick<Row, 'symbol' | 'shares' | 'quote'>, trades: Trade[], now: number): Cents {
  if (!row.quote) return 0;
  const { price, previousClose } = row.quote;
  const { closedBefore } = today(now);
  const fresh = trades.filter((t) => t.symbol === row.symbol && t.at >= closedBefore);
  // Shares bought today count from what was paid, not from yesterday.
  const net = fresh.reduce((sum, t) => sum + (t.side === 'buy' ? t.shares : -t.shares), 0);
  const paid = fresh.reduce((sum, t) => sum + (t.side === 'buy' ? t.cents : -t.cents), 0);
  return Math.round((row.shares * price - (row.shares - net) * previousClose) * 100 - paid);
}

export interface Portfolio {
  rows: Row[];
  funds: Funds;
  totalCents: Cents;
  todayCents: Cents;
}

export function usePortfolio(own: Brokerage | null): Portfolio {
  const state = broker.use((s) => ({
    lots: s.lots,
    trades: s.trades,
    orders: s.orders,
    transfers: s.transfers
  }));
  const cash = money.use((s) => s.accounts[own?.cashId ?? '']?.balanceCents ?? 0);
  const positions = useMemo(() => positionsOf(state.lots), [state.lots]);
  const quotes = useQuotes(positions.map(({ symbol }) => symbol));
  const now = useNow(15 * SECOND);
  const rows = positions
    .map((p) => {
      const quote = quotes[p.symbol];
      const row = { ...p, quote, valueCents: quote ? Math.round(p.shares * quote.price * 100) : p.costCents };
      return { ...row, todayCents: todayOf(row, state.trades, now) };
    })
    .sort((a, b) => b.valueCents - a.valueCents);
  return {
    rows,
    funds: fundsOf(cash, state, now),
    totalCents: cash + rows.reduce((sum, r) => sum + r.valueCents, 0),
    todayCents: rows.reduce((sum, r) => sum + r.todayCents, 0)
  };
}

const priceAt = (history: MarketHistory, at: number): number => {
  const { bars } = history;
  let lo = 0;
  let hi = bars.length - 1;
  if (!bars.length) return 0;
  if (at <= bars[0].at) return bars[0].price;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].at <= at) lo = mid;
    else hi = mid - 1;
  }
  return bars[lo].price;
};

const START: Record<QuoteRange, (now: number) => number> = {
  '1D': (now) => today(now).from,
  '1W': (now) => now - 7 * DAY,
  '1M': (now) => now - 30 * DAY,
  '3M': (now) => now - 91 * DAY,
  YTD: (now) => new Date(new Date(now).getFullYear(), 0, 1).getTime(),
  '1Y': (now) => now - 365 * DAY,
  '5Y': (now) => now - 5 * 365 * DAY,
  ALL: () => 0
};

/**
 * Value of the account over time, worked out from what was traded and how the shares went. Nothing is recorded along the
 * way, so it is right however long nobody looked.
 */
export function valueLine(input: {
  from: number;
  now: number;
  cash: Cents;
  txns: Pick<Txn, 'at' | 'amountCents'>[];
  trades: Trade[];
  shares: Record<string, number>;
  histories: Record<string, MarketHistory>;
  prices: Record<string, number>;
}): Spot[] {
  const { from, now, cash, txns, trades, shares, histories, prices } = input;
  const bars = Object.values(histories).flatMap(({ bars: all }) => all.map(({ at }) => at));
  const steps = Array.from({ length: 61 }, (_, i) => from + ((now - from) * i) / 60);
  const times = [...new Set([...(bars.length ? bars : steps), ...txns.map(({ at }) => at)])]
    .filter((at) => at >= from && at < now)
    .sort((a, b) => a - b);
  const sampled =
    times.length > 400 ? times.filter((_, i) => i % Math.ceil(times.length / 400) === 0) : times;
  return [from, ...sampled, now].map((at) => {
    const later = txns.reduce((sum, t) => (t.at > at ? sum + t.amountCents : sum), 0);
    let value = cash - later;
    for (const symbol of Object.keys(shares)) {
      const held = trades.reduce(
        (sum, t) =>
          t.symbol === symbol && t.at > at ? sum + (t.side === 'buy' ? -t.shares : t.shares) : sum,
        shares[symbol]
      );
      if (held < 1e-6) continue;
      const history = histories[symbol];
      value +=
        held *
        100 *
        (at >= now ? (prices[symbol] ?? 0) : history ? priceAt(history, at) : (prices[symbol] ?? 0));
    }
    return { at, price: value / 100 };
  });
}

export function usePortfolioLine(
  own: Brokerage | null,
  portfolio: Portfolio,
  range: QuoteRange
): { points: Spot[]; loading: boolean; returnCents: Cents; base: number } {
  const trades = broker.use((s) => s.trades);
  const transfers = broker.use((s) => s.transfers);
  const txns = money.use((s) => s.txns.filter((t) => t.accountId === own?.cashId && t.status !== 'declined'));
  const now = useNow(15 * SECOND);
  const opened = own?.openedAt ?? now;
  const from = Math.max(START[range](now), opened);
  // Whatever is held now or was traded in the time shown.
  const symbols = [
    ...new Set([
      ...portfolio.rows.map((r) => r.symbol),
      ...trades.filter((t) => t.at > from).map((t) => t.symbol)
    ])
  ].sort();
  const fetched = useHistories(range === '1D' ? [] : symbols, range);
  const days = useDays(
    range === '1D' ? Object.fromEntries(portfolio.rows.map((r) => [r.symbol, r.quote?.day])) : {},
    now
  );
  const histories: typeof fetched =
    range === '1D'
      ? Object.fromEntries(
          portfolio.rows.map(({ symbol, quote }) => [
            symbol,
            quote && { symbol, range, bars: days[symbol], dividends: [], splits: [] }
          ])
        )
      : fetched;
  const points = valueLine({
    from,
    now,
    cash: portfolio.funds.cash,
    txns,
    trades,
    shares: Object.fromEntries(
      symbols.map((s) => [s, portfolio.rows.find((r) => r.symbol === s)?.shares ?? 0])
    ),
    histories: Object.fromEntries(Object.entries(histories).flatMap(([s, h]) => (h ? [[s, h]] : []))),
    prices: Object.fromEntries(
      portfolio.rows.map((r) => [r.symbol, r.quote?.price ?? r.costCents / 100 / r.shares])
    )
  });
  return {
    points,
    loading: Object.values(histories).some((h) => h === undefined),
    base: range === '1D' ? (portfolio.totalCents - portfolio.todayCents) / 100 : points[0].price,
    returnCents: range === '1D' ? portfolio.todayCents : gained(points, transfers, from)
  };
}

/** What was put in or taken out is not a gain. */
function gained(points: Spot[], transfers: CashTransfer[], from: number): Cents {
  const added = transfers.reduce((sum, t) => {
    const arrived = t.kind === 'deposit' && t.method === 'wire' ? t.settlesAt : t.at;
    if (arrived < from || arrived > clock.now() || t.status === 'reversed') return sum;
    return sum + (t.kind === 'deposit' ? t.cents : -t.cents - t.feeCents);
  }, 0);
  return Math.round((points[points.length - 1].price - points[0].price) * 100) - added;
}
