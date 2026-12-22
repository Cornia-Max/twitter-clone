import type { Cents, Id, Ms } from './common';

export interface BillingPrice {
  id: Id;
  amountCents: Cents;
  interval: 'one_time' | 'month' | 'year' | 'metered';
}

export interface BillingProduct {
  id: Id;
  name: string;
  description: string;
  active: boolean;
  prices: BillingPrice[];
}

export interface PaymentLink {
  id: Id;
  /** https://buy.stripe.com/<slug> */
  url: string;
  productId: Id;
  priceId: Id;
  active: boolean;
}

/** The player's merchant account (Stripe). Without it nobody can pay them. */
export interface BillingService {
  /** True once the account is activated and may take live payments. */
  ready(): boolean;
  products(): BillingProduct[];
  paymentLinks(): PaymentLink[];
  /**
   * Money simulated customers just paid: `payments` payments that come to `amountCents` in total. Fees are taken, the
   * rest lands in the Stripe balance and reaches the bank with the next payout. Returns false when billing is not set
   * up: the sale is lost.
   */
  collect(input: { amountCents: Cents; payments: number; description: string; ref: string; at: Ms }): boolean;
}
