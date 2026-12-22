import { round6 } from './orders';
import type { Cents, Id, Ms } from '@/contracts/common';

/** Shares bought together: what they cost decides about the tax when they are sold. */
export interface Lot {
  id: Id;
  symbol: string;
  at: Ms;
  shares: number;
  costCents: Cents;
}

/** A sale (or part of one) matched with what was paid for the same shares. */
export interface Gain {
  symbol: string;
  boughtAt: Ms;
  soldAt: Ms;
  shares: number;
  proceedsCents: Cents;
  costCents: Cents;
}

const YEAR = 365.25 * 24 * 3_600_000;
export const isLongTerm = ({ boughtAt, soldAt }: Pick<Gain, 'boughtAt' | 'soldAt'>): boolean =>
  soldAt - boughtAt > YEAR;
export const gainCents = ({ proceedsCents, costCents }: Gain): Cents => proceedsCents - costCents;

export const sharesIn = (lots: Lot[], symbol: string): number =>
  round6(lots.reduce((sum, lot) => (lot.symbol === symbol ? sum + lot.shares : sum), 0));
export const costOf = (lots: Lot[], symbol: string): Cents =>
  lots.reduce((sum, lot) => (lot.symbol === symbol ? sum + lot.costCents : sum), 0);

/** First in, first out. Every cent of cost and proceeds ends up in exactly one gain. */
export function sellFrom(
  lots: Lot[],
  sale: { symbol: string; shares: number; cents: Cents; at: Ms }
): { lots: Lot[]; gains: Gain[] } {
  const left: Lot[] = [];
  const gains: Gain[] = [];
  let toSell = sale.shares;
  let proceeds = sale.cents;
  const order = [...lots].sort((a, b) => a.at - b.at);
  for (const lot of order) {
    if (lot.symbol !== sale.symbol || toSell < 1e-7) {
      left.push(lot);
      continue;
    }
    const shares = Math.min(lot.shares, toSell);
    const whole = lot.shares - shares < 1e-7;
    const costCents = whole ? lot.costCents : Math.round((lot.costCents * shares) / lot.shares);
    const last = toSell - shares < 1e-7;
    const proceedsCents = last ? proceeds : Math.round((sale.cents * shares) / sale.shares);
    gains.push({ symbol: sale.symbol, boughtAt: lot.at, soldAt: sale.at, shares, proceedsCents, costCents });
    toSell = round6(toSell - shares);
    proceeds -= proceedsCents;
    if (!whole)
      left.push({ ...lot, shares: round6(lot.shares - shares), costCents: lot.costCents - costCents });
  }
  return { lots: left, gains };
}

export const split = (lots: Lot[], symbol: string, ratio: number, before: Ms): Lot[] =>
  lots.map((lot) =>
    lot.symbol === symbol && lot.at < before ? { ...lot, shares: round6(lot.shares * ratio) } : lot
  );

export interface TaxYear {
  year: number;
  shortCents: Cents;
  longCents: Cents;
  dividendCents: Cents;
  proceedsCents: Cents;
  costCents: Cents;
  /** Federal tax on it at common rates; losses beyond gains count up to $3,000. */
  estimateCents: Cents;
}

/** Common rates of a middle income: 24% on short-term gains, 15% on long-term gains and dividends. */
const SHORT_RATE = 0.24;
const LONG_RATE = 0.15;
const LOSS_LIMIT = 300_000;

export function taxYear(year: number, gains: Gain[], dividends: { payAt: Ms; cents: Cents }[]): TaxYear {
  const own = gains.filter(({ soldAt }) => new Date(soldAt).getFullYear() === year);
  const sum = (list: Gain[]): Cents => list.reduce((total, gain) => total + gainCents(gain), 0);
  const shortCents = sum(own.filter((gain) => !isLongTerm(gain)));
  const longCents = sum(own.filter(isLongTerm));
  const dividendCents = dividends.reduce(
    (total, { payAt, cents }) => (new Date(payAt).getFullYear() === year ? total + cents : total),
    0
  );
  // Losses of one kind are set against gains of the other.
  const net = shortCents + longCents;
  const longPart = Math.max(0, Math.min(longCents, net));
  const shortPart = Math.max(0, Math.min(shortCents, net));
  const relief = net < 0 ? Math.min(LOSS_LIMIT, -net) * SHORT_RATE : 0;
  const tax = shortPart * SHORT_RATE + (longPart + dividendCents) * LONG_RATE - relief;
  return {
    year,
    shortCents,
    longCents,
    dividendCents,
    proceedsCents: own.reduce((total, gain) => total + gain.proceedsCents, 0),
    costCents: own.reduce((total, gain) => total + gain.costCents, 0),
    estimateCents: Math.max(0, Math.round(tax))
  };
}
