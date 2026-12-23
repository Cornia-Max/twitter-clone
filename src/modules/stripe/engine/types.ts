import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

/** Everything exists twice: in live mode with money, and in test mode without. */
export interface Mode {
  live: boolean;
}

export type BusinessType = 'individual' | 'company' | 'llc' | 'non_profit';

export interface Address {
  line1: string;
  line2?: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

export interface Activation {
  businessType: BusinessType;
  legalName: string;
  ein: string;
  address: Address;
  phone: string;
  industry: string;
  website: string;
  productDescription: string;
  firstName: string;
  lastName: string;
  email: string;
  birthday: string;
  homeAddress: Address;
  ssnLast4: string;
  statementDescriptor: string;
  supportPhone: string;
  bankAccountId: Id;
}

/** What the risk team did, or wants to know. */
export interface Hold {
  payouts: boolean;
  charges: boolean;
  /** One sentence, as Stripe words it to the merchant. */
  reason: string;
  since: Ms;
  question?: string;
  answer?: string;
  answeredAt?: Ms;
}

export interface Merchant {
  id: Id;
  accountId: Id;
  name: string;
  country: string;
  createdAt: Ms;
  /** new: only test mode works. review and question: details were submitted. */
  status: 'new' | 'review' | 'question' | 'active' | 'rejected';
  activation: Partial<Activation>;
  submittedAt?: Ms;
  activatedAt?: Ms;
  question?: string;
  answers: { question: string; answer: string; at: Ms }[];
  rejection?: string;
  companyId?: Id;
  /** The balance as an account of the player's money. Opened on activation. */
  moneyAccountId?: Id;
  hold?: Hold;
  payout: { interval: 'daily' | 'weekly' | 'monthly' | 'manual'; weekday: number; monthday: number };
  delayDays: number;
  branding: { color: string; accent: string; iconUrl?: string };
  supportEmail: string;
  percentBps?: number;
  liveView: boolean;
  /** Payouts are settled up to here. */
  payoutsUntil: Ms;
  firstPaymentAt?: Ms;
}

export interface Product extends Mode {
  id: Id;
  name: string;
  description: string;
  imageUrl?: string;
  active: boolean;
  createdAt: Ms;
  updatedAt: Ms;
  defaultPriceId?: Id;
  metadata: Record<string, string>;
  statementDescriptor?: string;
  unitLabel?: string;
}

export interface Price extends Mode {
  id: Id;
  productId: Id;
  amountCents: Cents;
  interval: 'one_time' | 'day' | 'week' | 'month' | 'year' | 'metered';
  intervalCount: number;
  active: boolean;
  nickname?: string;
  lookupKey?: string;
  trialDays?: number;
  meterId?: Id;
  /** Fractions of a cent, for usage prices. */
  amountDecimal?: string;
  createdAt: Ms;
  metadata: Record<string, string>;
}

export interface LineItem {
  priceId: Id;
  quantity: number;
}

export interface Link extends Mode {
  id: Id;
  slug: string;
  items: LineItem[];
  active: boolean;
  createdAt: Ms;
  allowPromotionCodes: boolean;
  collectPhone: boolean;
  collectAddress: boolean;
  adjustableQuantity: boolean;
  submitType: 'auto' | 'pay' | 'book' | 'donate' | 'subscribe';
  confirmation?: string;
  redirectUrl?: string;
  metadata: Record<string, string>;
  views: number;
  uses: number;
}

export interface Coupon extends Mode {
  id: Id;
  name: string;
  percentOff?: number;
  amountOff?: Cents;
  duration: 'once' | 'repeating' | 'forever';
  months?: number;
  code?: string;
  codeId?: Id;
  timesRedeemed: number;
  maxRedemptions?: number;
  createdAt: Ms;
  valid: boolean;
}

export interface Customer extends Mode {
  id: Id;
  name: string;
  email: string;
  phone?: string;
  description?: string;
  createdAt: Ms;
  country: string;
  metadata: Record<string, string>;
  methodId?: Id;
  /** The mind behind the customer, when it is somebody in particular. */
  actorId?: Id;
  isPlayer?: boolean;
  note?: string;
  /** Which person of this world it is. */
  seed?: string;
  /** Where they came from: 'news.ycombinator.com'. */
  via?: string;
  /** When they next give some thought to what they pay for, and when they did last. */
  thinksAt?: Ms;
  thoughtAt?: Ms;
}

export interface CardFacts {
  brand: 'visa' | 'mastercard' | 'amex' | 'discover';
  last4: string;
  expMonth: number;
  expYear: number;
  country: string;
  funding: 'credit' | 'debit' | 'prepaid';
}

export interface Method extends Mode {
  id: Id;
  card: CardFacts;
  customerId?: Id;
  createdAt: Ms;
  name?: string;
  email?: string;
  /** The player's own card: charged for real. */
  source?: PaySource;
  /** Outcome of a test card. */
  outcome?: TestOutcome;
}

export type TestOutcome =
  'ok' | 'declined' | 'insufficient_funds' | 'expired' | 'cvc' | 'processing' | 'dispute' | 'blocked' | '3ds';

export type PaymentStatus =
  | 'succeeded'
  | 'failed'
  | 'blocked'
  | 'incomplete'
  | 'requires_confirmation'
  | 'requires_capture'
  | 'canceled';

export interface Payment extends Mode {
  id: Id;
  chargeId?: Id;
  amountCents: Cents;
  refundedCents: Cents;
  status: PaymentStatus;
  description: string;
  customerId?: Id;
  methodId?: Id;
  name: string;
  email: string;
  card?: CardFacts;
  at: Ms;
  feeCents: Cents;
  /** 0 to 99, Radar's guess. */
  risk: number;
  failure?: { code: string; decline?: string; message: string };
  invoiceId?: Id;
  sessionId?: Id;
  linkId?: Id;
  disputeId?: Id;
  metadata: Record<string, string>;
  /** Bank transaction of the player's own card. */
  txnId?: Id;
  captureMethod?: 'manual';
  futureUsage?: boolean;
  inPerson?: boolean;
  /** Where the sale came from: 'web:<project>:<price>:<at>'. */
  ref?: string;
}

export interface Refund extends Mode {
  id: Id;
  paymentId: Id;
  amountCents: Cents;
  reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer';
  at: Ms;
}

export type DisputeReason =
  | 'fraudulent'
  | 'product_not_received'
  | 'product_unacceptable'
  | 'subscription_canceled'
  | 'duplicate'
  | 'unrecognized'
  | 'general';

export interface Dispute extends Mode {
  id: Id;
  paymentId: Id;
  amountCents: Cents;
  reason: DisputeReason;
  /** What the cardholder told their bank. */
  claim: string;
  status: 'needs_response' | 'under_review' | 'won' | 'lost';
  openedAt: Ms;
  dueAt: Ms;
  evidence: Record<string, string>;
  submittedAt?: Ms;
  decidedAt?: Ms;
  /** The bank's explanation. */
  ruling?: string;
}

/** One movement of the Stripe balance. */
export interface LedgerEntry extends Mode {
  id: Id;
  type: 'charge' | 'refund' | 'adjustment' | 'payout' | 'stripe_fee';
  amountCents: Cents;
  feeCents: Cents;
  netCents: Cents;
  at: Ms;
  availableAt: Ms;
  sourceId: Id;
  description: string;
}

export interface Payout extends Mode {
  id: Id;
  amountCents: Cents;
  createdAt: Ms;
  arrivesAt: Ms;
  status: 'in_transit' | 'paid' | 'failed' | 'canceled';
  automatic: boolean;
  method: 'standard' | 'instant';
  feeCents: Cents;
  bankAccountId: Id;
  bankName: string;
  bankLast4: string;
  failure?: string;
}

export interface SubscriptionRow extends Mode {
  id: Id;
  customerId: Id;
  priceId: Id;
  quantity: number;
  status: 'active' | 'trialing' | 'past_due' | 'canceled' | 'incomplete';
  startedAt: Ms;
  periodStart: Ms;
  periodEnd: Ms;
  cancelAtPeriodEnd: boolean;
  canceledAt?: Ms;
  cancelReason?: string;
  failedAttempts: number;
  retryAt?: Ms;
  methodId?: Id;
  latestInvoiceId?: Id;
  couponId?: Id;
  discountUntil?: Ms;
  metadata: Record<string, string>;
  /** What they typed when they canceled. */
  cancelComment?: string;
  /** The site it was sold on, in worlds that counted renewals there. */
  external?: string;
}

export interface InvoiceLine {
  id: Id;
  description: string;
  quantity: number;
  unitCents: Cents;
  priceId?: Id;
}

export interface Invoice extends Mode {
  id: Id;
  number: string;
  customerId: Id;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible';
  lines: InvoiceLine[];
  discountCents: Cents;
  createdAt: Ms;
  finalizedAt?: Ms;
  dueAt?: Ms;
  paidAt?: Ms;
  voidedAt?: Ms;
  memo?: string;
  subscriptionId?: Id;
  paymentId?: Id;
  autoCharge: boolean;
  slug: string;
  metadata: Record<string, string>;
}

export interface Session extends Mode {
  id: Id;
  mode: 'payment' | 'subscription' | 'setup';
  items: LineItem[];
  status: 'open' | 'complete' | 'expired';
  createdAt: Ms;
  expiresAt: Ms;
  successUrl?: string;
  cancelUrl?: string;
  customerId?: Id;
  email?: string;
  clientReferenceId?: string;
  metadata: Record<string, string>;
  linkId?: Id;
  paymentId?: Id;
  subscriptionId?: Id;
  allowPromotionCodes: boolean;
  couponId?: Id;
  trialDays?: number;
  uiMode: 'hosted_page' | 'embedded_page';
  totalCents: Cents;
  /** Countries the shop sends to: the page then asks where the goods go. */
  shipsTo?: string[];
  shipping?: { name: string; address: Address };
}

export interface Meter extends Mode {
  id: Id;
  name: string;
  eventName: string;
  createdAt: Ms;
  active: boolean;
  /** Per customer and month: '<customer>:2026-12' to units. */
  usage: Record<string, number>;
}

export interface ApiKey extends Mode {
  id: Id;
  kind: 'publishable' | 'secret' | 'restricted';
  name: string;
  /** Kept so that requests can be checked; shown in full only once in live mode. */
  token: string;
  createdAt: Ms;
  lastUsedAt?: Ms;
  revealed?: boolean;
  /** Resource to access, for restricted keys. */
  scopes?: Record<string, 'none' | 'read' | 'write'>;
  expiresAt?: Ms;
}

export interface Endpoint extends Mode {
  id: Id;
  url: string;
  events: string[];
  secret: string;
  enabled: boolean;
  description?: string;
  createdAt: Ms;
  apiVersion: string;
  /** Live events have not got through since then. */
  failing?: { since: Ms; count: number; warned?: boolean };
}

export interface StripeEvent extends Mode {
  id: Id;
  type: string;
  at: Ms;
  /** The API object, serialised. */
  object: string;
  previous?: string;
  requestId?: string;
}

export interface Delivery {
  id: Id;
  eventId: Id;
  endpointId: Id;
  at: Ms;
  attempt: number;
  status: number;
  body: string;
  nextAt?: Ms;
}

export interface RequestLog extends Mode {
  id: Id;
  at: Ms;
  method: string;
  path: string;
  status: number;
  body: string;
  response: string;
  origin: string;
  keyId?: Id;
}
