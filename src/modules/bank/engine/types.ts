import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/** One closed statement period of a deposit or card account. Its transactions are read from the money slice. */
export interface Statement {
  id: Id;
  accountId: Id;
  kind: 'deposit' | 'credit';
  from: Ms;
  to: Ms;
  openingCents: Cents;
  closingCents: Cents;
  inCents: Cents;
  outCents: Cents;
  feesCents: Cents;
  interestCents: Cents;
  /** Card statements: what is owed is positive in these. */
  minimumCents?: Cents;
  dueAt?: Ms;
  /** The due date has passed and what follows from it has happened. */
  dueHandled?: boolean;
  /** Paid less than the minimum by the due date. */
  late?: boolean;
  /** Later consequences of a late payment that already happened: 30, 60, 90, 180 days. */
  lateStep?: number;
}

export interface Cycle {
  /** End of the last closed period. */
  from: Ms;
  nextAt: Ms;
  day: number;
}

export type AutopayMode = 'off' | 'minimum' | 'statement';

export interface CardSettings {
  autopay: AutopayMode;
  autopayFrom?: Id;
  product: string;
  /** Points already turned into money. */
  redeemedPoints: number;
}

export type PaymentKind = 'transfer' | 'zelle' | 'wire' | 'bill' | 'external';
export type PaymentRepeat = 'weekly' | 'biweekly' | 'monthly';

export interface Payment {
  id: Id;
  kind: PaymentKind;
  fromId: Id;
  toId?: Id;
  /** Who gets it, as the player knows them. */
  payee: string;
  /** Address, phone or account number it goes to. */
  detail?: string;
  actorId?: Id;
  amountCents: Cents;
  feeCents: Cents;
  memo?: string;
  createdAt: Ms;
  sendAt: Ms;
  arrivesAt?: Ms;
  repeat?: PaymentRepeat;
  status: 'scheduled' | 'sent' | 'delivered' | 'failed' | 'returned' | 'canceled';
  problem?: string;
  /** The bank wants to hear from the account holder first. */
  held?: { at: Ms; why: string };
  /** What it settles: 'bill:<id>', 'claim:<agreement>', 'debt:<id>', 'card:<account>'. */
  settles?: string;
  /** The request of a person it answers, by its key. */
  ask?: string;
  txnId?: Id;
}

export interface Payee {
  id: Id;
  name: string;
  /** Account number with them. */
  account?: string;
  address?: string;
  /** 'zelle': an email address or phone number. 'wire': routing and account number. */
  kind: 'bill' | 'zelle' | 'wire';
  handle?: string;
  routing?: string;
  number?: string;
  bank?: string;
  country?: string;
  actorId?: Id;
  addedAt: Ms;
}

/** Money the player asked somebody for. */
export interface MoneyRequest {
  id: Id;
  rail: 'zelle' | 'paypal' | 'invoice';
  actorId: Id;
  name: string;
  handle: string;
  amountCents: Cents;
  note: string;
  items?: { name: string; quantity: number; priceCents: Cents }[];
  number?: string;
  dueAt?: Ms;
  sentAt: Ms;
  remindedAt?: Ms;
  status: 'open' | 'paid' | 'declined' | 'canceled';
  paidCents?: Cents;
  reply?: string;
  closedAt?: Ms;
}

export interface Dispute {
  id: Id;
  rail: 'chase' | 'paypal';
  txnId: Id;
  merchant: string;
  amountCents: Cents;
  reason: string;
  text: string;
  openedAt: Ms;
  provisional: boolean;
  /** Money sent to a person by Zelle or wire: no card network, no temporary credit, the recipient is asked. */
  transfer?: 'zelle' | 'wire';
  status: 'open' | 'won' | 'lost' | 'withdrawn';
  closedAt?: Ms;
  letter?: string;
  answer?: string;
}

export interface FraudCheck {
  id: Id;
  txnId: Id;
  cardId: Id;
  merchant: string;
  amountCents: Cents;
  at: Ms;
  status: 'waiting' | 'confirmed' | 'denied';
}

export interface Loan {
  id: Id;
  accountId: Id;
  kind: 'term' | 'line';
  name: string;
  owner: 'personal' | 'business';
  principalCents: Cents;
  aprBps: number;
  months: number;
  paymentCents: Cents;
  payFromId: Id;
  openedAt: Ms;
  day: number;
  nextDueAt: Ms;
  /** Scheduled payments that came due so far. */
  number: number;
  missed: number;
  firstMissedAt?: Ms;
  minimumCashCents?: Cents;
  covenantMisses: number;
  collateral?: string;
  guaranteed: boolean;
  status: 'current' | 'late' | 'called' | 'charged_off' | 'paid' | 'closed';
  calledAt?: Ms;
  callReason?: string;
}

export interface LoanApplication {
  id: Id;
  kind: 'term' | 'line';
  amountCents: Cents;
  months: number;
  purpose: string;
  collateral: string;
  submittedAt: Ms;
  status: 'review' | 'question' | 'offer' | 'declined' | 'funded' | 'withdrawn';
  thread: { from: 'bank' | 'player'; text: string; at: Ms }[];
  /** What the officer saw in the books. */
  facts?: string;
  offer?: {
    amountCents: Cents;
    aprBps: number;
    months: number;
    paymentCents: Cents;
    minimumCashCents?: Cents;
    guarantee: boolean;
    expiresAt: Ms;
  };
  loanId?: Id;
}

export type DebtStage = 'collections' | 'suit' | 'judgment' | 'paid' | 'settled' | 'discharged' | 'stayed';

/** A debt its original creditor gave up on. */
export interface Debt {
  id: Id;
  original: string;
  collectorId: Id;
  collector: string;
  owner: 'personal' | 'business';
  amountCents: Cents;
  since: Ms;
  stage: DebtStage;
  step: number;
  nextAt: Ms;
  settleForCents?: Cents;
  reference: string;
  caseId?: Id;
  /** The household bill it comes from. */
  billId?: Id;
  closedAt?: Ms;
}

export interface ScoreEvent {
  at: Ms;
  kind: 'late30' | 'late60' | 'late90' | 'collection' | 'chargeoff' | 'bankruptcy' | 'inquiry' | 'judgment';
  text: string;
}
export interface ScoreMonth {
  at: Ms;
  score: number;
}

export interface SecureThread {
  id: Id;
  subject: string;
  messages: { from: 'bank' | 'player'; text: string; at: Ms }[];
  read: boolean;
  awaiting?: boolean;
}

export type AlertKey = 'lowBalance' | 'largeCharge' | 'deposit' | 'declined' | 'paymentDue';
export interface AlertSetting {
  on: boolean;
  thresholdCents?: Cents;
  email: boolean;
}

export interface Overdraft {
  since: Ms;
  /** How far the letters have got. */
  step: number;
}

export interface TaxPayment {
  id: Id;
  at: Ms;
  entity: TaxEntity;
  year: number;
  kind: 'estimated' | 'balance' | 'penalty';
  amountCents: Cents;
  confirmation: string;
}
/** 'person' files Form 1040, 'corporation' Form 1120. */
export type TaxEntity = 'person' | 'corporation';
export interface TaxReturn {
  id: Id;
  entity: TaxEntity;
  year: number;
  filedAt: Ms;
  incomeCents: Cents;
  deductionsCents: Cents;
  taxCents: Cents;
}
export interface TaxYear {
  /** How far the notices have got. */
  step: number;
  penaltyCents: Cents;
}

export interface Pass {
  id: Id;
  kind: 'loyalty' | 'gift' | 'ticket' | 'other';
  issuer: string;
  title: string;
  number: string;
  format: 'barcode' | 'none';
  balanceCents?: Cents;
  colour: string;
  notes?: string;
  addedAt: Ms;
  starred: boolean;
  archived?: boolean;
}

export interface PayPalState {
  linked: PaySource[];
  preferred?: PaySource;
  autoTransfer: boolean;
}
