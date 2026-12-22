import type { Cents } from '@/contracts/common';

/** Stripe's published US rates. */
export const RATES = {
  percentBps: 290,
  fixedCents: 30,
  inPersonBps: 270,
  inPersonFixedCents: 5,
  internationalBps: 150,
  billingBps: 70,
  invoicingBps: 40,
  disputeCents: 1500,
  counterCents: 1500,
  instantBps: 150,
  instantMinCents: 50
} as const;

const share = (amount: Cents, bps: number): Cents => Math.round((amount * bps) / 10_000);

export interface FeeInput {
  amountCents: Cents;
  /** Issued outside the United States. */
  international?: boolean;
  /** 0.7% of recurring volume, or 0.4% of a paid one-off invoice. */
  product?: 'billing' | 'invoicing';
  /** Card tapped on the merchant's phone. */
  inPerson?: boolean;
  /** Negotiated card rate, in basis points. */
  percentBps?: number;
}

export function feeOf({ amountCents, international, product, percentBps, inPerson }: FeeInput): Cents {
  if (amountCents <= 0) return 0;
  return (
    share(amountCents, inPerson ? RATES.inPersonBps : (percentBps ?? RATES.percentBps)) +
    (inPerson ? RATES.inPersonFixedCents : RATES.fixedCents) +
    (international ? share(amountCents, RATES.internationalBps) : 0) +
    (product === 'billing' ? share(amountCents, RATES.billingBps) : 0) +
    (product === 'invoicing' ? share(amountCents, RATES.invoicingBps) : 0)
  );
}

export const instantFee = (amountCents: Cents): Cents =>
  Math.max(RATES.instantMinCents, share(amountCents, RATES.instantBps));
