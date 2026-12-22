import type { Cents, Id, Ms } from './common';

export interface BillingPrice {
  id: Id;
  amountCents: Cents;
  interval: 'one_time' | 'month' | 'year' | 'metered';
  /** Hosts whose code has already sent somebody to pay this. */
  soldAt?: string[];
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

/** Somebody of this world who buys something, with a card of their own. */
export interface Buyer {
  /** The same seed is the same person. */
  seed: string;
  name: string;
  email: string;
  country?: string;
  /** Where they heard of it: 'news.ycombinator.com', 'google.com'. */
  via?: string;
}

/** What a payment page asks for. */
export interface CheckoutPage {
  live: boolean;
  name: string;
  amountCents: Cents;
  interval: BillingPrice['interval'];
  priceId?: Id;
}

/** The player's merchant account (Stripe). Without it nobody can pay them. */
export interface BillingService {
  /** True once the account is activated and may take live payments. */
  ready(): boolean;
  products(): BillingProduct[];
  paymentLinks(): PaymentLink[];
  /** The payment page at an address (checkout.stripe.com, buy.stripe.com), or the payment behind an intent's id. */
  checkout(address: string): CheckoutPage | null;
  /**
   * The buyer pays there. Refused cards are refused; `message` is what the buyer reads, `declined` says that it was their
   * card. Subscriptions renew by themselves from then on.
   */
  pay(
    address: string,
    buyer: Buyer,
    at: Ms
  ): { ok: boolean; amountCents: Cents; returnUrl?: string; message?: string; declined?: boolean };
  /** Their card as a payment method, for a form on the player's own page. */
  cardOf(buyer: Buyer): Id;
  /**
   * Money simulated customers just paid: `payments` payments that come to `amountCents` in total. Fees are taken, the
   * rest lands in the Stripe balance and reaches the bank with the next payout. Returns false when billing is not set
   * up, and for people on the player's own site ('web:<project>:<price>:…'): they still have to get through its
   * checkout, which they do right afterwards.
   */
  collect(input: { amountCents: Cents; payments: number; description: string; ref: string; at: Ms }): boolean;
}
