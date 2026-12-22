import type { Cents, Id, Ms } from './common';
import type { Place } from './hands';

/** How somebody can be paid. 'link' and 'invoice' are pages on Stripe. */
export type PayWay = 'zelle' | 'paypal' | 'bank' | 'link' | 'invoice';

export interface BankDetails {
  bank: string;
  country: string;
  name: string;
  /** What a transfer needs there, as people write it down: ['Routing number', '021000022']. */
  lines: [label: string, value: string][];
  /** Account number or IBAN, without spaces. */
  account: string;
  /** Routing number, sort code or SWIFT code. */
  code: string;
}

/** One way to pay somebody, found in what was written: enough to draw a card and to fill in a form. */
export interface Payable {
  way: PayWay;
  /** Whom it belongs to, when they are somebody. */
  actorId?: Id;
  name: string;
  /** Phone or mail for Zelle, PayPal.Me name, slug of a Stripe page, account number. */
  handle: string;
  amountCents?: Cents;
  what?: string;
  bank?: BankDetails;
  /** The part of the text that says so. */
  text: string;
}

/** What somebody wanted money for: behind their Stripe pages, and to know what a payment was about. */
export interface PayAsk {
  /** Slug of the page, or 'zelle:<handle>', 'paypal:<name>', 'bank:<account>'. */
  key: string;
  way: PayWay;
  actorId: Id;
  amountCents?: Cents;
  what: string;
  at: Ms;
  /** Handed out after they had given different details before. */
  changed?: boolean;
  paid?: { cents: Cents; at: Ms };
  number?: string;
}

/** The player's own accounts, shown to others. */
export interface SharedWallet {
  slug: string;
  /** Empty: everything under that owner. */
  accountIds: Id[];
  owner: 'personal' | 'business';
  /** Off: nobody learns how much is in there. */
  withBalance: boolean;
  askCents?: Cents;
  what?: string;
  /** Where it was put, in words: '#general on Studio North', 'a direct message to Mika'. */
  where?: string;
  place?: Place;
  /** Anyone could see it there. */
  public: boolean;
  /** Private: who got it. */
  actorIds: Id[];
  at: Ms;
  endedAt?: Ms;
  /** The amount that was there when it ended. */
  lastCents?: Cents;
}

export interface Arrival {
  /** 'payment:<id>', 'paypal:<txn>', 'stripe:<txn>': the same money is never reported twice. */
  id: string;
  actorId: Id;
  cents: Cents;
  way: PayWay;
  note?: string;
  /** Which ask it settles, when known. */
  key?: string;
  /** Whether a company of the player paid. */
  business?: boolean;
  at: Ms;
}
