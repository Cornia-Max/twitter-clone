import { charge, cashflow, liquidCents, owedCents, resolveSource, availableCents, usd } from '@/world/money';
import { currentCompany } from '@/world/company';
import { clock, DAY } from '@/kernel/clock';
import { rulesAt } from './country';
import { cents, no, ok } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource, TxnCategory } from '@/contracts/money';
import type { ClosingCost, Listing } from '@/contracts/property';
import type { Result } from './state';

/** Taxes and fees on top of the price, dollars at today's rate. */
export const closingCosts = ({ place, currency }: Listing, price: number): ClosingCost[] =>
  rulesAt(place).buying.flatMap(({ label, of, source }) => {
    const amountCents = cents(of(price, place), currency);
    return amountCents > 0 ? [{ label, amountCents, source }] : [];
  });
export const sumOf = (costs: { amountCents: Cents }[]): Cents =>
  costs.reduce((sum, { amountCents }) => sum + amountCents, 0);

/** Yearly property tax and insurance, by month, dollars. */
export function carrying(
  { place, currency, kind }: Listing,
  price: number
): { taxCents: Cents; insuranceCents: Cents } {
  const worth = cents(price, currency);
  const storms =
    ['JM', 'BS', 'BB', 'KY', 'DO'].includes(place.countryCode) || /florida|louisiana/i.test(place.region);
  return {
    taxCents: Math.round((worth * rulesAt(place).propertyTax(place).share) / 12),
    insuranceCents: Math.round((worth * (kind === 'land' ? 0.0005 : storms ? 0.0095 : 0.0032)) / 12)
  };
}

export function pay(input: {
  source: PaySource | null | undefined;
  amountCents: Cents;
  merchant: string;
  memo: string;
  category?: TxnCategory;
  ref?: Id;
  at?: Ms;
}): Result {
  if (input.amountCents <= 0) return ok;
  if (!input.source) return no('Choose an account to pay from.');
  const result = charge({ category: 'other', ...input, source: input.source });
  return result.ok ? ok : no(result.message);
}
export function covers(source: PaySource | null, amountCents: Cents): Result {
  const account = source ? resolveSource(source).account : undefined;
  if (!account) return no('Choose an account to pay from.');
  const free = availableCents(account);
  return free >= amountCents
    ? ok
    : no(`${usd(amountCents)} are needed, ${account.name} has ${usd(Math.max(0, free))}.`);
}

/** What a loan officer sees when they open the file. */
export function standing(): {
  cash: Cents;
  owed: Cents;
  monthlyIn: Cents;
  monthlyOut: Cents;
  company?: string;
} {
  const { inCents, outCents } = cashflow(clock.now() - 90 * DAY);
  return {
    cash: liquidCents(),
    owed: owedCents(),
    monthlyIn: Math.round(inCents / 3),
    monthlyOut: Math.round(Math.abs(outCents) / 3),
    company: currentCompany()?.name
  };
}

export const instalment = (amountCents: Cents, aprPct: number, years: number): Cents => {
  const monthly = aprPct / 1200;
  return Math.round((amountCents * monthly) / (1 - (1 + monthly) ** (-years * 12)));
};

/**
 * The most a bank lends on it: three quarters of what it appraises for ordinary halls, less for land and odd conversions,
 * a fifth of the price in the player's own money, and instalments that what comes in can carry 1.25 times.
 */
export function ceiling(input: {
  kind: Listing['kind'];
  priceCents: Cents;
  appraisedCents: Cents;
  aprPct: number;
  years: number;
  cash: Cents;
  owed: Cents;
  monthlyIn: Cents;
  monthlyOut: Cents;
}): { mostCents: Cents; why: string } {
  const share = input.kind === 'land' ? 0.5 : input.kind === 'converted' ? 0.6 : 0.72;
  const byValue = Math.min(input.appraisedCents, input.priceCents) * share;
  // Half a year of instalments has to stay in the bank besides the player's own part.
  const perCent = instalment(100_000_00, input.aprPct, input.years) / 100_000_00;
  const byCash = (input.cash - input.owed - (input.priceCents - byValue)) / Math.max(0.0001, perCent * 6);
  const free =
    Math.max(0, input.monthlyIn - input.monthlyOut) +
    Math.max(0, input.cash - input.owed - input.priceCents * 0.2) / 60;
  const byIncome = free / 1.25 / perCent;
  const most = Math.max(0, Math.min(byValue, byCash, byIncome));
  const why =
    most === byValue
      ? `${Math.round(share * 100)} % of the appraisal`
      : most === byIncome
        ? 'what comes in every month does not carry more'
        : 'too little of your own money stays in the bank after closing';
  return { mostCents: Math.floor(most / 100_000) * 100_000, why };
}
