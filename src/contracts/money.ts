import type { Cents, Id, Ms } from './common';

export type AccountKind = 'checking' | 'savings' | 'credit' | 'loan' | 'wallet' | 'merchant' | 'prepaid';

export interface MoneyAccount {
  id: Id;
  kind: AccountKind;
  /** Brand key: 'chase', 'mercury', 'paypal', 'stripe', 'runpod' (prepaid credits)... */
  institution: string;
  owner: 'personal' | 'business';
  name: string;
  holder: string;
  number: string;
  routing: string;
  /** Settled balance. For credit/loan accounts this is negative when money is owed. */
  balanceCents: Cents;
  creditLimitCents?: Cents;
  aprBps?: number;
  openedAt: Ms;
  status: 'pending' | 'active' | 'frozen' | 'closed';
}

export interface PaymentCard {
  id: Id;
  accountId: Id;
  network: 'visa' | 'mastercard' | 'amex';
  /** Always from the simulator's reserved, non-issuable range. Real card numbers are refused everywhere. */
  pan: string;
  last4: string;
  expMonth: number;
  expYear: number;
  cvc: string;
  holder: string;
  zip: string;
  kind: 'debit' | 'credit' | 'virtual';
  label: string;
  frozen: boolean;
  monthlyLimitCents?: Cents;
  createdAt: Ms;
}

export type TxnCategory =
  | 'income'
  | 'sales'
  | 'payout'
  | 'transfer'
  | 'compute'
  | 'hosting'
  | 'domains'
  | 'payroll'
  | 'software'
  | 'shopping'
  | 'fees'
  | 'taxes'
  | 'legal'
  | 'marketing'
  | 'donation'
  | 'investment'
  | 'loan'
  | 'interest'
  | 'refund'
  | 'utilities'
  | 'hardware'
  | 'other';

export interface Txn {
  id: Id;
  accountId: Id;
  at: Ms;
  /** Signed: negative leaves the account. */
  amountCents: Cents;
  merchant: string;
  memo?: string;
  category: TxnCategory;
  status: 'pending' | 'posted' | 'declined' | 'refunded';
  cardId?: Id;
  /** Domain reference, e.g. 'pod:abc', 'order:123', so modules can find their own charges. */
  ref?: string;
}

export type PaySource = { cardId: Id } | { accountId: Id };

export interface ChargeRequest {
  source: PaySource;
  amountCents: Cents;
  merchant: string;
  memo?: string;
  category: TxnCategory;
  ref?: string;
  at?: Ms;
}

export type DeclineReason =
  'insufficient_funds' | 'card_frozen' | 'account_frozen' | 'limit_exceeded' | 'not_found' | 'invalid_amount';

export type ChargeResult = { ok: true; txn: Txn } | { ok: false; reason: DeclineReason; message: string };

export interface Subscription {
  id: Id;
  merchant: string;
  plan: string;
  amountCents: Cents;
  interval: 'day' | 'week' | 'month' | 'year';
  source: PaySource;
  category: TxnCategory;
  startedAt: Ms;
  /** Free until then. The day of this first payment is the billing day. */
  trialUntil?: Ms;
  nextAt: Ms;
  status: 'active' | 'past_due' | 'canceled';
  failedAttempts: number;
  ref?: string;
}
