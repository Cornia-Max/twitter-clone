import { clock, DAY, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { apiSubscription } from './api-objects';
import { discountOf, usageOf } from './catalog';
import { emitEvent } from './events';
import { stripeId } from './ids';
import { createInvoice, finalizeInvoice, payInvoice } from './invoices';
import { newPayment } from './payments';
import { flows, stripe } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Crowd } from './state';
import type { CardFacts, Customer, Payment, Price, SubscriptionRow, TestOutcome } from './types';

export function periodEnd(from: Ms, price: Pick<Price, 'interval' | 'intervalCount'>): Ms {
  const count = price.intervalCount || 1;
  if (price.interval === 'day') return from + count * DAY;
  if (price.interval === 'week') return from + count * 7 * DAY;
  const date = new Date(from);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  if (price.interval === 'year') date.setUTCFullYear(date.getUTCFullYear() + count);
  else date.setUTCMonth(date.getUTCMonth() + count);
  // The 31st renews on the last day of shorter months.
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.getTime();
}

interface PayWith {
  methodId?: Id;
  card?: CardFacts;
  source?: PaySource;
  outcome?: TestOutcome;
  risk?: number;
}

export interface SubscribeInput extends PayWith {
  customerId: Id;
  priceId: Id;
  quantity?: number;
  trialDays?: number;
  couponId?: Id;
  metadata?: Record<string, string>;
  at?: Ms;
  description?: string;
}

const amountDue = (sub: SubscriptionRow, price: Price, at: Ms): { lines: Cents; quantity: number } => {
  if (price.interval !== 'metered')
    return { lines: price.amountCents * sub.quantity, quantity: sub.quantity };
  const meter = price.meterId ? stripe.get().meters[price.meterId] : undefined;
  const units = meter ? usageOf(meter, sub.customerId, at) : 0;
  const unit = price.amountDecimal ? Number(price.amountDecimal) : price.amountCents;
  return { lines: Math.round(units * unit), quantity: units };
};

const update = (id: Id, patch: Partial<SubscriptionRow>): SubscriptionRow => {
  flows.set((s) => void Object.assign(s.subscriptions[id], patch));
  return flows.get().subscriptions[id];
};

const howToPay = (sub: SubscriptionRow): PayWith => {
  const { methods, customers } = flows.get();
  const method = methods[sub.methodId ?? customers[sub.customerId]?.methodId ?? ''];
  return method
    ? { methodId: method.id, card: method.card, source: method.source, outcome: method.outcome }
    : { outcome: 'declined' };
};

/** Bills one period. A metered plan is billed for the month that ended, everything else in advance. */
function bill(sub: SubscriptionRow, pay: PayWith, at: Ms, description?: string): Payment | undefined {
  const price = stripe.get().prices[sub.priceId];
  if (!price) return undefined;
  const product = stripe.get().products[price.productId];
  const { lines, quantity } = amountDue(sub, price, at - MINUTE);
  const coupon =
    sub.couponId && (!sub.discountUntil || sub.discountUntil > at)
      ? stripe.get().coupons[sub.couponId]
      : undefined;
  const invoice = createInvoice(sub.live, {
    customerId: sub.customerId,
    subscriptionId: sub.id,
    autoCharge: true,
    discountCents: discountOf(coupon, lines),
    lines: [
      {
        description: `${quantity.toLocaleString('en-US')} × ${product?.name ?? 'Subscription'}`,
        quantity,
        unitCents: price.amountDecimal ? Number(price.amountDecimal) : price.amountCents,
        priceId: price.id
      }
    ],
    at
  });
  update(sub.id, { latestInvoiceId: invoice.id });
  if (finalizeInvoice(invoice.id, at)?.status === 'paid') return undefined;
  return payInvoice(invoice.id, { ...pay, at, description })?.payment;
}

export function createSubscription(
  live: boolean,
  input: SubscribeInput
): { subscription: SubscriptionRow; payment?: Payment } {
  const at = input.at ?? clock.now();
  const price = stripe.get().prices[input.priceId];
  const trial = input.trialDays ?? price?.trialDays ?? 0;
  const coupon = input.couponId ? stripe.get().coupons[input.couponId] : undefined;
  const ends = trial ? at + trial * DAY : periodEnd(at, price);
  const sub: SubscriptionRow = {
    id: stripeId('sub_1'),
    live,
    customerId: input.customerId,
    priceId: input.priceId,
    quantity: input.quantity ?? 1,
    status: trial ? 'trialing' : 'active',
    startedAt: at,
    periodStart: at,
    periodEnd: ends,
    cancelAtPeriodEnd: false,
    failedAttempts: 0,
    methodId: input.methodId,
    couponId: input.couponId,
    discountUntil:
      coupon?.duration === 'once'
        ? ends
        : coupon?.duration === 'repeating'
          ? at + (coupon.months ?? 1) * 30.5 * DAY
          : undefined,
    metadata: input.metadata ?? {}
  };
  flows.set((s) => void (s.subscriptions[sub.id] = sub));
  const { methodId, card, source, outcome, risk } = input;
  const payment =
    trial || price?.interval === 'metered'
      ? undefined
      : bill(
          sub,
          { methodId, card, source, outcome, risk },
          at,
          input.description ?? 'Subscription creation'
        );
  const failed = payment && payment.status !== 'succeeded';
  const subscription = failed ? update(sub.id, { status: 'incomplete' }) : flows.get().subscriptions[sub.id];
  emitEvent(live, 'customer.subscription.created', apiSubscription(subscription), at);
  return { subscription, payment };
}

/** Leaves the first invoice open, to be paid in the browser (`payment_behavior: default_incomplete`). */
export function openSubscription(
  live: boolean,
  input: Pick<SubscribeInput, 'customerId' | 'priceId' | 'quantity' | 'metadata'>
): SubscriptionRow {
  const at = clock.now();
  const price = stripe.get().prices[input.priceId];
  const customer = flows.get().customers[input.customerId];
  const quantity = input.quantity ?? 1;
  const sub: SubscriptionRow = {
    id: stripeId('sub_1'),
    live,
    customerId: input.customerId,
    priceId: input.priceId,
    quantity,
    status: 'incomplete',
    startedAt: at,
    periodStart: at,
    periodEnd: periodEnd(at, price),
    cancelAtPeriodEnd: false,
    failedAttempts: 0,
    metadata: input.metadata ?? {}
  };
  flows.set((s) => void (s.subscriptions[sub.id] = sub));
  const invoice = createInvoice(live, {
    customerId: input.customerId,
    subscriptionId: sub.id,
    autoCharge: true,
    lines: [
      {
        description: `${quantity} × ${stripe.get().products[price.productId]?.name ?? 'Subscription'}`,
        quantity,
        unitCents: price.amountCents,
        priceId: price.id
      }
    ]
  });
  finalizeInvoice(invoice.id, at);
  const payment = newPayment(
    {
      live,
      amountCents: price.amountCents * quantity,
      description: 'Subscription creation',
      customerId: input.customerId,
      email: customer?.email,
      name: customer?.name,
      invoiceId: invoice.id,
      at
    },
    'incomplete'
  );
  flows.set((s) => {
    s.payments.unshift(payment);
    s.invoices[invoice.id].paymentId = payment.id;
  });
  const after = update(sub.id, { latestInvoiceId: invoice.id });
  emitEvent(live, 'customer.subscription.created', apiSubscription(after), at);
  return after;
}

export function cancelSubscription(
  id: Id,
  when: 'now' | 'period_end' = 'now',
  reason = 'cancellation_requested',
  at: Ms = clock.now(),
  cancelComment?: string
): SubscriptionRow | undefined {
  const sub = flows.get().subscriptions[id];
  if (!sub || sub.status === 'canceled') return undefined;
  if (when === 'period_end') {
    const after = update(id, {
      cancelAtPeriodEnd: true,
      canceledAt: at,
      cancelReason: reason,
      cancelComment
    });
    emitEvent(sub.live, 'customer.subscription.updated', apiSubscription(after), at);
    return after;
  }
  const after = update(id, {
    status: 'canceled',
    canceledAt: at,
    cancelReason: reason,
    cancelComment: cancelComment ?? sub.cancelComment,
    retryAt: undefined
  });
  emitEvent(sub.live, 'customer.subscription.deleted', apiSubscription(after), at);
  return after;
}

export function keepSubscription(id: Id): void {
  if (!flows.get().subscriptions[id]?.cancelAtPeriodEnd) return;
  const after = update(id, {
    cancelAtPeriodEnd: false,
    canceledAt: undefined,
    cancelReason: undefined,
    cancelComment: undefined
  });
  emitEvent(after.live, 'customer.subscription.updated', apiSubscription(after));
}

export function changePlan(id: Id, priceId: Id, quantity?: number): SubscriptionRow | undefined {
  const sub = flows.get().subscriptions[id];
  if (!sub) return undefined;
  const after = update(id, { priceId, quantity: quantity ?? sub.quantity });
  emitEvent(sub.live, 'customer.subscription.updated', apiSubscription(after));
  return after;
}

/** Moves a paid subscription into its next period. */
export function renew(id: Id, payment: Payment | undefined, at: Ms): void {
  const sub = flows.get().subscriptions[id];
  const price = stripe.get().prices[sub.priceId];
  if (!sub || !price) return;
  const paid = !payment || payment.status === 'succeeded';
  const after = paid
    ? update(id, {
        status: 'active',
        periodStart: sub.periodEnd,
        periodEnd: periodEnd(sub.periodEnd, price),
        failedAttempts: 0,
        retryAt: undefined
      })
    : update(id, { status: 'past_due', failedAttempts: sub.failedAttempts + 1, retryAt: at + 3 * DAY });
  emitEvent(sub.live, 'customer.subscription.updated', apiSubscription(after), at);
}

/** Tries after a failed renewal: 3, 5 and 7 days apart, then the subscription ends. */
const RETRY_GAPS = [3 * DAY, 5 * DAY, 7 * DAY];

/** They bought on a site of the player that has been taken down since. */
function siteIsGone({ seed }: Customer): boolean {
  const [from, projectId] = seed?.split(':') ?? [];
  const web = tryService('web');
  return from === 'web' && !!web && !web.project(projectId);
}

/**
 * Renewals that fell due by `now`, oldest first. Whether somebody stays they decide themselves (patrons.ts); only those
 * nobody could be asked about leave by the odds. Some cards have expired.
 */
export function settleSubscriptions(now: Ms): void {
  for (let round = 0; round < 40; round++) {
    const due = Object.values(flows.get().subscriptions).filter(
      (s) =>
        s.status !== 'canceled' &&
        s.status !== 'incomplete' &&
        (s.status === 'past_due' ? (s.retryAt ?? s.periodEnd) : s.periodEnd) <= now
    );
    if (!due.length) return;
    for (const sub of due.sort((a, b) => a.periodEnd - b.periodEnd)) settleOne(sub);
  }
}

function settleOne(sub: SubscriptionRow): void {
  const price = stripe.get().prices[sub.priceId];
  const customer = flows.get().customers[sub.customerId];
  const at = sub.status === 'past_due' ? (sub.retryAt ?? sub.periodEnd) : sub.periodEnd;
  if (!price || !customer) return void cancelSubscription(sub.id, 'now', 'cancellation_requested', at);
  if (sub.cancelAtPeriodEnd) return void cancelSubscription(sub.id, 'now', 'cancellation_requested', at);
  const r = rng(`${sub.id}:${at}`);
  const fictional = sub.live && !customer.isPlayer;
  const decided = (customer.thoughtAt ?? 0) > sub.periodStart;
  if (fictional && !decided && sub.status !== 'past_due') {
    const usual = stripe.get().offers[price.productId]?.monthlyChurn ?? 0.07;
    const churn = siteIsGone(customer) ? Math.max(usual, 0.4) : usual;
    const months = price.interval === 'year' ? 12 : price.interval === 'week' ? 0.23 : 1;
    if (r.chance(1 - Math.pow(1 - churn, months * (price.intervalCount || 1))))
      return void cancelSubscription(sub.id, 'now', 'cancellation_requested', at);
  }
  const pay = howToPay(sub);
  // Expired and replaced cards; about half come back once the customer has updated theirs.
  const fails = fictional && r.chance(sub.status === 'past_due' ? 0.5 : 0.035);
  const payment = bill(
    sub,
    fails ? { ...pay, outcome: r.pick(['declined', 'insufficient_funds', 'expired']) } : pay,
    at
  );
  if (payment && payment.status !== 'succeeded' && sub.failedAttempts >= RETRY_GAPS.length)
    return void cancelSubscription(sub.id, 'now', 'payment_failed', at);
  renew(sub.id, payment, at);
  if (payment && payment.status !== 'succeeded')
    update(sub.id, { retryAt: at + RETRY_GAPS[Math.min(sub.failedAttempts, RETRY_GAPS.length - 1)] });
}

const monthlyOfCrowd = ({ priceId, count, amountCents }: Crowd): Cents =>
  Math.round((amountCents * count) / (stripe.get().prices[priceId]?.interval === 'year' ? 12 : 1));

/** What one subscription brings per month. */
export function monthlyOf(sub: SubscriptionRow): Cents {
  const price = stripe.get().prices[sub.priceId];
  if (!price || (sub.status !== 'active' && sub.status !== 'past_due')) return 0;
  const months = { year: 12, month: 1, week: 7 / 30.5, day: 1 / 30.5, one_time: 0, metered: 0 }[
    price.interval
  ];
  return months ? Math.round((price.amountCents * sub.quantity) / (months * price.intervalCount)) : 0;
}
/** Monthly recurring revenue: active plans scaled to a month. */
export const monthlyRecurring = (live: boolean): Cents =>
  Object.values(flows.get().subscriptions).reduce((sum, s) => sum + (s.live === live ? monthlyOf(s) : 0), 0) +
  (live ? flows.get().crowds.reduce((sum, crowd) => sum + monthlyOfCrowd(crowd), 0) : 0);
