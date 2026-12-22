import { DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { belongsToPlayer } from '@/world/lookup';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Till } from '@/contracts/web';
import type {
  ApiKey,
  Coupon,
  Customer,
  Delivery,
  Dispute,
  Endpoint,
  Invoice,
  InvoiceLine,
  LedgerEntry,
  Link,
  Merchant,
  Meter,
  Method,
  Mode,
  Payment,
  Payout,
  Price,
  Product,
  Refund,
  RequestLog,
  Session,
  StripeEvent,
  SubscriptionRow
} from './types';

type Table<T> = Record<Id, T>;

/** What visitors of one offer would do, judged once per version of the offer. */
export interface OfferJudgement {
  fingerprint: string;
  /** 0..1: of the people who open the payment page, how appealing and credible it is. */
  appeal: number;
  trust: number;
  fairPriceCents: Cents;
  monthlyChurn: number;
  at: Ms;
}

/** Somebody on their way to the till of the player's site; with `count` that many at once. */
export interface Order {
  seed: string;
  priceId: Id;
  at: Ms;
  count?: number;
}

export interface Shop {
  /** The deployment whose checkout was tried out, and what can be bought there. */
  deploymentId?: Id;
  tills: Till[];
  /** What somebody who wants to pay runs into. */
  problem?: string;
  /** What the page says that buyers see after they paid. */
  after?: string;
  line: Order[];
  /** Wanted to buy and could not, since anybody last thought of writing. */
  turnedAway: Order[];
}

export const stripe = createSlice('stripe', () => ({
  merchant: null as Merchant | null,
  products: {} as Table<Product>,
  prices: {} as Table<Price>,
  links: {} as Table<Link>,
  coupons: {} as Table<Coupon>,
  meters: {} as Table<Meter>,
  offers: {} as Record<Id, OfferJudgement>,
  /** Posts on X that carry a payment link: views already counted. */
  posts: {} as Record<Id, { linkId: Id; views: number; at: Ms }>,
  /** The player's own sites with a checkout in their code, by project. */
  shops: {} as Record<Id, Shop>,
  /** Widgets on the home page, in order. */
  widgets: ['payments', 'gross', 'net', 'failed', 'customers', 'top'],
  /** Card brands, countries and addresses Radar turns away. */
  radar: { blockAt: 75, lists: { email: [] as string[], country: [] as string[] } },
  support: [] as { from: 'me' | 'stripe'; name?: string; text: string; at: Ms }[],
  /** Seen for the last time by the player, for the bell. */
  notices: [] as { id: Id; at: Ms; title: string; body: string; path: string; read: boolean }[]
}));

// What they sell under which name never becomes part of a search.
belongsToPlayer('stripe', () => Object.values(stripe.get().products).map(({ name }) => name));

export interface DayTotal {
  grossCents: Cents;
  netCents: Cents;
  payments: number;
  failed: number;
  refundedCents: Cents;
  customers: number;
}
export const emptyDay = (): DayTotal => ({
  grossCents: 0,
  netCents: 0,
  payments: 0,
  failed: 0,
  refundedCents: 0,
  customers: 0
});

export interface Crowd {
  priceId: Id;
  amountCents: Cents;
  count: number;
  nextAt: Ms;
}

/** Payments, customers and money: everything that grows with sales. Newest first in the arrays. */
export interface Flows {
  payments: Payment[];
  refunds: Refund[];
  disputes: Dispute[];
  customers: Table<Customer>;
  methods: Table<Method>;
  subscriptions: Table<SubscriptionRow>;
  invoices: Table<Invoice>;
  sessions: Table<Session>;
  payouts: Payout[];
  ledger: LedgerEntry[];
  /** Sum of ledger entries that were too old to keep, per mode. */
  settled: { live: Cents; test: Cents };
  /** 'live:2026-12-22' in the player's time zone. */
  days: Record<string, DayTotal>;
  /** Lines created through the API that wait for the next invoice of their customer. */
  /** Subscribers too many to be written down one by one. */
  crowds: Crowd[];
  looseItems: (InvoiceLine & Mode & { customerId: Id })[];
  /** Sales already booked, so that settling a period twice never pays twice. */
  seenRefs: string[];
}

export const flows = createSlice<Flows>(
  'stripe_flows',
  () => ({
    payments: [],
    refunds: [],
    disputes: [],
    customers: {},
    methods: {},
    subscriptions: {},
    invoices: {},
    sessions: {},
    payouts: [],
    ledger: [],
    settled: { live: 0, test: 0 },
    days: {},
    crowds: [],
    looseItems: [],
    seenRefs: []
  }),
  { compact: (s) => compactFlows(s) }
);

const KEEP_PAYMENTS = 5000;
const KEEP_LEDGER = 6000;

/** Old, settled ledger entries become part of a sum; old payments stay in the day totals. */
export function compactFlows(s: Flows): Flows {
  const newest = Math.max(s.ledger[0]?.at ?? 0, s.payouts[0]?.createdAt ?? 0);
  const settled = { ...s.settled };
  const ledger = s.ledger.filter((entry, index) => {
    if (index < KEEP_LEDGER || entry.availableAt > newest - 30 * DAY) return true;
    settled[entry.live ? 'live' : 'test'] += entry.netCents;
    return false;
  });
  const sessions = Object.values(s.sessions).sort((a, b) => b.createdAt - a.createdAt);
  const invoices = Object.values(s.invoices).sort((a, b) => b.createdAt - a.createdAt);
  const customers = Object.values(s.customers);
  return {
    ...s,
    ledger,
    settled,
    payments: s.payments.slice(0, KEEP_PAYMENTS),
    refunds: s.refunds.slice(0, 2000),
    payouts: s.payouts.slice(0, 1500),
    seenRefs: s.seenRefs.slice(-3000),
    sessions: Object.fromEntries(sessions.slice(0, 800).map((x) => [x.id, x])),
    invoices: Object.fromEntries(invoices.slice(0, 2500).map((x) => [x.id, x])),
    customers:
      customers.length > 6000
        ? Object.fromEntries(
            customers
              .sort((a, b) => b.createdAt - a.createdAt)
              .slice(0, 6000)
              .map((x) => [x.id, x])
          )
        : s.customers
  };
}

export const dev = createSlice(
  'stripe_dev',
  () => ({
    keys: {} as Table<ApiKey>,
    endpoints: {} as Table<Endpoint>,
    events: [] as StripeEvent[],
    deliveries: [] as Delivery[],
    logs: [] as RequestLog[],
    idempotency: {} as Record<string, { body: string; status: number; response: string; at: Ms }>
  }),
  {
    compact: (s) => ({
      ...s,
      events: s.events.slice(0, 600),
      deliveries: s.deliveries.slice(0, 600),
      logs: s.logs.slice(0, 400),
      idempotency: Object.fromEntries(
        Object.entries(s.idempotency)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 300)
      )
    })
  }
);

export const getMerchant = (): Merchant | null => stripe.get().merchant;
export const useMerchant = (): Merchant | null => stripe.use(({ merchant }) => ({ merchant })).merchant;
export function changeMerchant(edit: (merchant: Merchant) => void): void {
  stripe.set((s) => {
    if (s.merchant) edit(s.merchant);
  });
}

export const paymentOf = (id: Id | undefined): Payment | undefined =>
  id ? flows.get().payments.find((p) => p.id === id || p.chargeId === id) : undefined;

export const isRecurring = (price: Price): boolean => price.interval !== 'one_time';
/** Prices of a product, the default one first. */
export function pricesOf(productId: Id, active = true): Price[] {
  const { prices, products } = stripe.get();
  const first = products[productId]?.defaultPriceId;
  return Object.values(prices)
    .filter((p) => p.productId === productId && (!active || p.active))
    .sort((a, b) => Number(b.id === first) - Number(a.id === first) || a.createdAt - b.createdAt);
}
export const linkUrl = (link: Pick<Link, 'slug' | 'live'>): string =>
  `https://buy.stripe.com/${link.live ? '' : 'test_'}${link.slug}`;
