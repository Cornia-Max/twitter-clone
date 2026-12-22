import { useEffect } from 'react';
import { clock, DAY, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { sessionAt, tradingDay } from './calendar';
import { asLastSession, scattered } from './session';
import { factorOf, jumps, worldFactor } from './jumps';
import type { Session } from './calendar';
import type { Jump } from './jumps';
import type { Print } from './orders';
import type { MarketHistory, MarketQuote, QuoteRange } from '@/contracts/mirror';
import type { Cents, Ms } from '@/contracts/common';

/** The last real quote of every share somebody looked at. Prices of this world are made from it on reading. */
type Known = MarketQuote & { fetchedAt: Ms };

export const book = createSlice('market_book', () => ({ quotes: {} as Record<string, Known> }), {
  compact: (s) => ({
    quotes: Object.fromEntries(
      Object.entries(s.quotes)
        .sort(([, a], [, b]) => b.fetchedAt - a.fetchedAt)
        .slice(0, 60)
    )
  })
});

/** A share as it stands in this world, with the real price next to it. Dollars. */
export interface Quote {
  symbol: string;
  name: string;
  exchange: string;
  kind: MarketQuote['kind'];
  price: number;
  /** Price at the end of the last regular session, and of the one before. */
  regular: number;
  previousClose: number;
  regularAt: Ms;
  session: Session;
  /** Since the previous close, regular session only. */
  today: number;
  /** Since the last regular price: early, late or overnight. Zero during regular hours. */
  since: number;
  dayHigh?: number;
  dayLow?: number;
  yearHigh?: number;
  yearLow?: number;
  volume?: number;
  day: { at: Ms; price: number }[];
  realPrice: number;
  /** 1 = nothing that happened here moves it. */
  factor: number;
  fetchedAt: Ms;
}

const previousDay = (at: Ms): Ms => {
  for (let i = 1; i < 12; i++) {
    const day = tradingDay(at - i * DAY);
    if (day) return day.closeAt;
  }
  return at - DAY;
};

export function toWorld(quote: Known, items: Jump[], now: Ms): Quote {
  const factor = (at: Ms): number => factorOf(items, quote.symbol, at);
  const session = sessionAt(now);
  const price = quote.price * factor(now);
  const regular = session === 'regular' ? price : quote.regular * factor(quote.at);
  const previousClose = quote.previousClose * factor(previousDay(quote.at));
  const scaled = (value: number | undefined, at: Ms): number | undefined =>
    value === undefined ? undefined : value * factor(at);
  const day = asLastSession(quote.day, now, scattered).map((p) => ({
    at: p.at,
    price: p.price * factor(p.at)
  }));
  const high = Math.max(scaled(quote.dayHigh, quote.at) ?? 0, session === 'regular' ? price : 0);
  const low = Math.min(scaled(quote.dayLow, quote.at) ?? Infinity, session === 'regular' ? price : Infinity);
  return {
    symbol: quote.symbol,
    name: quote.name,
    exchange: quote.exchange,
    kind: quote.kind,
    price,
    regular,
    previousClose,
    regularAt: quote.at,
    session,
    today: regular - previousClose,
    since: price - regular,
    dayHigh: high || undefined,
    dayLow: Number.isFinite(low) ? low : undefined,
    yearHigh: quote.yearHigh && Math.max(quote.yearHigh, price),
    yearLow: quote.yearLow && Math.min(quote.yearLow, price),
    volume: quote.volume,
    day,
    realPrice: quote.price,
    factor: factor(now),
    fetchedAt: quote.fetchedAt
  };
}

export function quoteNow(symbol: string, now: Ms = clock.now()): Quote | undefined {
  const known = book.get().quotes[symbol];
  return known && toWorld(known, jumps.get().items, now);
}
export const priceNow = (symbol: string): number | undefined => {
  const known = book.get().quotes[symbol];
  return known && known.price * worldFactor(symbol);
};
export const toCents = (dollars: number): Cents => Math.round(dollars * 100);

/* ------------------------------------------------------ fetching ------------------------------------------------- */

const LARGEST_REQUEST = 25;
let asking: Promise<void> | undefined;
let askedAt = 0;

/** Real time on purpose: how old an answer of the real world is does not depend on this world's clock. */
export const ageOf = (symbol: string): Ms => Date.now() - (book.get().quotes[symbol]?.fetchedAt ?? 0);

export async function refresh(symbols: string[]): Promise<void> {
  const all = [...new Set(symbols)];
  askedAt = Date.now();
  for (let i = 0; i < all.length; i += LARGEST_REQUEST) {
    const found = await mirror.quotes(all.slice(i, i + LARGEST_REQUEST));
    if (found.length)
      book.set((s) => {
        for (const quote of found) s.quotes[quote.symbol] = { ...quote, fetchedAt: Date.now() };
      });
  }
}

/** A quote not older than this, or the best there is. */
export async function freshQuote(symbol: string, maxAge: Ms = 20 * SECOND): Promise<Quote | undefined> {
  if (ageOf(symbol) > maxAge) await refresh([symbol]);
  return quoteNow(symbol);
}

const watching = new Map<string, number>();
export function watch(symbols: string[]): () => void {
  for (const symbol of symbols) watching.set(symbol, (watching.get(symbol) ?? 0) + 1);
  if (symbols.some((symbol) => ageOf(symbol) > 10 * MINUTE)) pulse([], true);
  return () => {
    for (const symbol of symbols) {
      const left = (watching.get(symbol) ?? 1) - 1;
      if (left > 0) watching.set(symbol, left);
      else watching.delete(symbol);
    }
  };
}

/** Called every few seconds. `needed`: shares with waiting orders, whoever is looking. */
export function pulse(needed: string[] = [], now = false): void {
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const symbols = [...new Set([...needed, ...(hidden ? [] : watching.keys())])];
  const pause = sessionAt(clock.now()) === 'regular' ? 15 * SECOND : 45 * SECOND;
  const missing = symbols.some((symbol) => !book.get().quotes[symbol]);
  if (!symbols.length || asking || (!now && !missing && Date.now() - askedAt < pause)) return;
  if (missing && Date.now() - askedAt < 3 * SECOND && !now) return;
  asking = refresh(symbols)
    .catch(() => undefined)
    .finally(() => (asking = undefined));
}

export function useQuotes(symbols: string[]): Record<string, Quote | undefined> {
  const key = [...new Set(symbols)].sort().join(',');
  useEffect(() => (key ? watch(key.split(',')) : undefined), [key]);
  const known = book.use((s) => Object.fromEntries((key ? key.split(',') : []).map((x) => [x, s.quotes[x]])));
  const items = jumps.use((s) => s.items);
  const now = useNow(15 * SECOND);
  return Object.fromEntries(
    Object.entries(known).map(([symbol, quote]) => [symbol, quote && toWorld(quote, items, now)])
  );
}
export const useQuote = (symbol: string): Quote | undefined => useQuotes(symbol ? [symbol] : [])[symbol];

/** Regular trading makes up nearly all of the volume; the other sessions are thin. */
export function perMinute(symbol: string, session: Session): number {
  const volume = book.get().quotes[symbol]?.volume ?? 200_000;
  return Math.max(20, (volume / 390) * (session === 'regular' ? 1 : 0.02));
}

export async function historyOf(symbol: string, range: QuoteRange): Promise<MarketHistory | null> {
  const history = await mirror.priceHistory(symbol, range);
  return history && inWorld(history, jumps.get().items);
}

/** Bars of the real chart, moved by what happened here. */
export function inWorld(history: MarketHistory, items: Jump[]): MarketHistory {
  if (!items.some(({ ticker }) => ticker === history.symbol)) return history;
  return {
    ...history,
    bars: history.bars.map((bar) => {
      const f = factorOf(items, history.symbol, bar.at);
      return {
        at: bar.at,
        price: bar.price * f,
        ...(bar.open && { open: bar.open * f }),
        ...(bar.high && { high: bar.high * f }),
        ...(bar.low && { low: bar.low * f }),
        ...(bar.volume && { volume: bar.volume })
      };
    })
  };
}

/** What an order went through between two moments: the bars of the real chart, then the price of now. */
export async function printsBetween(symbol: string, from: Ms, to: Ms): Promise<Print[]> {
  const prints: Print[] = [];
  if (to - from > 4 * MINUTE) {
    const history = await historyOf(symbol, to - from > 14 * 60 * MINUTE ? '1W' : '1D');
    const bars = (history?.bars ?? []).filter(({ at }) => at > from && at < to);
    bars.forEach((bar, i) => {
      const spanMs = Math.min(5 * MINUTE, bar.at - (bars[i - 1]?.at ?? from));
      prints.push({
        at: bar.at,
        price: bar.price,
        high: bar.high,
        low: bar.low,
        perMinute: bar.volume
          ? bar.volume / Math.max(1, spanMs / MINUTE)
          : perMinute(symbol, sessionAt(bar.at)),
        spanMs
      });
    });
  }
  const quote = await freshQuote(symbol);
  if (quote)
    prints.push({
      at: to,
      price: quote.price,
      perMinute: perMinute(symbol, sessionAt(to)),
      spanMs: Math.min(5 * MINUTE, to - (prints.at(-1)?.at ?? from))
    });
  return prints;
}

/** The company's name without its legal form and the class of its shares. */
export const shortName = (name: string): string =>
  name
    .replace(
      /,? (common stock|class [a-c]( common stock)?|ordinary shares?|american depositary shares?|capital stock).*$/i,
      ''
    )
    .replace(/,? (Inc|Corp|Corporation|Incorporated|Ltd|Limited|plc|Co|N\.V|S\.A)\.?$/i, '')
    .replace(/,$/, '');
