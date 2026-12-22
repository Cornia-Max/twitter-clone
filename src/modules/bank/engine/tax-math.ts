import type { Cents } from '@/contracts/common';

/** Federal figures for tax year 2026, single filer. Later years use the same until the IRS publishes new ones. */
export const STANDARD_DEDUCTION: Cents = 1_610_000;
const BRACKETS: [upTo: Cents, rate: number][] = [
  [1_240_000, 0.1],
  [5_040_000, 0.12],
  [10_570_000, 0.22],
  [20_177_500, 0.24],
  [25_622_500, 0.32],
  [64_060_000, 0.35],
  [Infinity, 0.37]
];
const SOCIAL_SECURITY_CAP: Cents = 18_450_000;
export const CORPORATE_RATE = 0.21;

export function incomeTax(taxable: Cents): Cents {
  let tax = 0;
  let from = 0;
  for (const [upTo, rate] of BRACKETS) {
    if (taxable <= from) break;
    tax += (Math.min(taxable, upTo) - from) * rate;
    from = upTo;
  }
  return Math.round(tax);
}

/** Social Security and Medicare of people who work for themselves. */
export function selfEmploymentTax(profit: Cents): Cents {
  if (profit < 40_000) return 0;
  const base = profit * 0.9235;
  return Math.round(Math.min(base, SOCIAL_SECURITY_CAP) * 0.124 + base * 0.029);
}

export interface TaxResult {
  profitCents: Cents;
  selfEmploymentCents: Cents;
  /** Of losses from earlier years. */
  lossUsedCents: Cents;
  taxableCents: Cents;
  incomeTaxCents: Cents;
  totalCents: Cents;
}
export function personalTax(profit: Cents): TaxResult {
  const selfEmploymentCents = selfEmploymentTax(profit);
  const taxableCents = Math.max(0, profit - Math.round(selfEmploymentCents / 2) - STANDARD_DEDUCTION);
  const incomeTaxCents = incomeTax(taxableCents);
  return {
    profitCents: profit,
    selfEmploymentCents,
    lossUsedCents: 0,
    taxableCents,
    incomeTaxCents,
    totalCents: incomeTaxCents + selfEmploymentCents
  };
}
/** Losses of earlier years take away at most 80% of a year's profit. What is left of them waits for the next year. */
export const lossUsed = (carried: Cents, profit: Cents): Cents =>
  Math.min(carried, Math.max(0, Math.round(profit * 0.8)));
export function corporateTax(profit: Cents, carried: Cents = 0): TaxResult {
  const lossUsedCents = lossUsed(carried, profit);
  const taxableCents = Math.max(0, profit) - lossUsedCents;
  const incomeTaxCents = Math.round(taxableCents * CORPORATE_RATE);
  return {
    profitCents: profit,
    selfEmploymentCents: 0,
    lossUsedCents,
    taxableCents,
    incomeTaxCents,
    totalCents: incomeTaxCents
  };
}

/** 5% a month for a return that is missing, 0.5% for money that is, each at most 25%. */
export function latePenalty(unpaid: Cents, monthsUnfiled: number, monthsUnpaid: number): Cents {
  return Math.round(unpaid * (Math.min(0.25, 0.05 * monthsUnfiled) + Math.min(0.25, 0.005 * monthsUnpaid)));
}
