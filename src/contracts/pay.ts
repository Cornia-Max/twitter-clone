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
  /** Which request of theirs it is. */
  ask?: string;
  /** The part of the text that says so. */
  text: string;
}

/** What somebody wanted money for: behind their Stripe pages, and to know what a payment was about. */
export interface PayAsk {
  /** Slug of the page, or 'zelle:<handle>', 'paypal:<name>', 'bank:<account>', and '#2' behind it for the next request. */
  key: string;
  way: PayWay;
  actorId: Id;
  amountCents?: Cents;
  what: string;
  at: Ms;
  /** Handed out after they had given different details before. */
  changed?: boolean;
  /** What has arrived there so far. */
  paid?: { cents: Cents; at: Ms; id?: string };
  /** The player has sent it, and it is on its way or planned. Before that it says nothing. */
  sent?: { id: string; cents: Cents; at: Ms; leavesAt?: Ms };
  number?: string;
}

/** What one person has in their own account, shown to the player by their own choice. */
export interface ShownBalance {
  slug: string;
  actorId: Id;
  cents: Cents;
  at: Ms;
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
  /** 'payment:<id>', 'paypal:<txn>', 'stripe-page:<slug>': the same money is never reported twice. */
  id: string;
  actorId: Id;
  cents: Cents;
  way: PayWay;
  note?: string;
  /** Which ask it settles, when known. A page is only ever paid through itself. */
  key?: string;
  /** Whether a company of the player paid. */
  business?: boolean;
  at: Ms;
}

/** Money that has left the player but is not there yet. */
export interface Departure extends Pick<Arrival, 'id' | 'actorId' | 'cents' | 'way' | 'key' | 'at'> {
  /** Planned for later. */
  leavesAt?: Ms;
}
