import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { persona } from '@/world/personas';
import { apiCharge, apiIntent, apiSession, apiSubscription } from './api-objects';
import { FAILURES, personaCard } from './cards';
import { newCustomer } from './customers';
import { emitEvent } from './events';
import { feeOf } from './fees';
import { newPayment } from './payments';
import { addToDay, book, ledgerEntry, saleAvailableAt } from './ledger';
import { changeMerchant, flows, getMerchant, stripe } from './state';
import { stripeId } from './ids';
import { cancelSubscription } from './subscriptions';
import type { BillingService } from '@/contracts/billing';
import type { Cents, Ms } from '@/contracts/common';
import type { Customer, Method, Payment, Price, Session, SubscriptionRow } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** Money of many customers at once. `payments` holds those that were written down one by one. */
    'stripe.batch': { payments: Payment[]; count: number; totalCents: Cents; at: Ms };
  }
}

/** Beyond this many in one batch, payments only count in the totals. */
const MOST_ROWS = 300;
/** Webhooks sent per batch. */
const MOST_EVENTS = 40;

const COUNTRIES = [
  { item: 'US', weight: 52 },
  { item: 'GB', weight: 8 },
  { item: 'CA', weight: 6 },
  { item: 'DE', weight: 6 },
  { item: 'IN', weight: 5 },
  { item: 'AU', weight: 4 },
  { item: 'FR', weight: 4 },
  { item: 'NL', weight: 3 },
  { item: 'BR', weight: 3 },
  { item: 'JP', weight: 3 },
  { item: 'SG', weight: 2 },
  { item: 'ES', weight: 2 },
  { item: 'PL', weight: 2 }
];

/** 'web:<project>:<price>:<at>' and the like: which price of ours was sold. */
export function priceInRef(ref: string): Price | undefined {
  const { prices, links } = stripe.get();
  for (const part of ref.split(':')) {
    if (prices[part]) return prices[part];
    const link = links[part];
    if (link) return prices[link.items[0]?.priceId];
  }
  return undefined;
}

interface Batch {
  payments: Payment[];
  customers: Customer[];
  methods: Method[];
  subscriptions: SubscriptionRow[];
  sessions: Session[];
}

const DAY_ROUND = (at: Ms): number => Math.floor(at / DAY);

/** Subscriptions bought through the website that end exactly now: this batch is their next payment. */
const dueNow = (price: Price, amountCents: Cents, at: Ms): SubscriptionRow[] =>
  Object.values(flows.get().subscriptions).filter(
    (s) =>
      s.external &&
      s.live &&
      s.priceId === price.id &&
      s.status !== 'canceled' &&
      DAY_ROUND(s.periodEnd) === DAY_ROUND(at) &&
      s.startedAt < at - DAY &&
      price.amountCents === amountCents
  );

const externalPeriod = (price: Price): Ms => (price.interval === 'year' ? 365 * DAY : 30 * DAY);

function buildSale(
  seed: string,
  input: { amountCents: Cents; description: string; ref: string; at: Ms },
  price: Price | undefined,
  batch: Batch,
  renewing?: SubscriptionRow
): void {
  const merchant = getMerchant();
  const known = renewing && flows.get().customers[renewing.customerId];
  const r = rng(seed);
  const country = known?.country ?? r.weighted(COUNTRIES);
  const who = persona(seed);
  const customer =
    known ?? newCustomer(true, { name: who.name, email: who.handles.email ?? '', country }, input.at);
  const year = new Date(input.at).getFullYear();
  const method: Method = (renewing?.methodId && flows.get().methods[renewing.methodId]) || {
    id: stripeId('pm_1'),
    live: true,
    card: personaCard(seed, country, year),
    customerId: customer.id,
    createdAt: input.at,
    name: customer.name,
    email: customer.email
  };
  if (!known) {
    customer.methodId = method.id;
    batch.customers.push(customer);
    batch.methods.push(method);
  }
  const recurring = !!price && price.interval !== 'one_time';
  const payment = newPayment(
    {
      live: true,
      amountCents: input.amountCents,
      description: renewing ? 'Subscription update' : recurring ? 'Subscription creation' : input.description,
      name: customer.name,
      email: customer.email,
      customerId: customer.id,
      methodId: method.id,
      card: method.card,
      at: input.at,
      risk: Math.min(74, Math.round(r.pareto(4, 1.1))),
      ref: input.ref
    },
    'succeeded'
  );
  payment.feeCents = feeOf({
    amountCents: input.amountCents,
    international: country !== 'US',
    product: recurring ? 'billing' : undefined,
    percentBps: merchant?.percentBps
  });
  batch.payments.push(payment);
  if (renewing || !price) return;
  if (recurring) {
    const sub: SubscriptionRow = {
      id: stripeId('sub_1'),
      live: true,
      customerId: customer.id,
      priceId: price.id,
      quantity: 1,
      status: 'active',
      startedAt: input.at,
      periodStart: input.at,
      periodEnd: input.at + externalPeriod(price),
      cancelAtPeriodEnd: false,
      failedAttempts: 0,
      methodId: method.id,
      metadata: {},
      external: input.ref.split(':').slice(0, 2).join(':')
    };
    batch.subscriptions.push(sub);
  }
  batch.sessions.push({
    id: stripeId('cs_live_') + stripeId('cs_live_').slice(8),
    live: true,
    mode: recurring ? 'subscription' : 'payment',
    items: [{ priceId: price.id, quantity: 1 }],
    status: 'complete',
    createdAt: input.at,
    expiresAt: input.at + DAY,
    customerId: customer.id,
    email: customer.email,
    paymentId: payment.id,
    subscriptionId: recurring ? batch.subscriptions.at(-1)?.id : undefined,
    metadata: {},
    allowPromotionCodes: false,
    uiMode: 'hosted_page',
    totalCents: input.amountCents
  });
}

/** Cards that were turned away before the sales of a batch worked. Seen by the player, never by the website. */
function addFailures(
  batch: Batch,
  input: { amountCents: Cents; description: string; at: Ms; ref: string }
): void {
  const r = rng(`${input.ref}:declines`);
  const count = Array.from({ length: Math.min(batch.payments.length, MOST_ROWS) }).filter(() =>
    r.chance(0.045)
  ).length;
  for (let i = 0; i < count; i++) {
    const seed = `${input.ref}:declined:${i}`;
    const who = persona(seed);
    const country = r.weighted(COUNTRIES);
    const blocked = r.chance(0.12);
    const payment = newPayment(
      {
        live: true,
        amountCents: input.amountCents,
        description: input.description,
        name: who.name,
        email: who.handles.email ?? '',
        card: personaCard(seed, country, new Date(input.at).getFullYear()),
        at: input.at - r.int(1, 240) * 1000,
        risk: blocked ? r.int(76, 97) : r.int(3, 60),
        ref: input.ref
      },
      blocked ? 'blocked' : 'failed'
    );
    payment.failure = blocked
      ? FAILURES.blocked
      : FAILURES[
          r.weighted([
            { item: 'insufficient_funds', weight: 45 },
            { item: 'declined', weight: 35 },
            { item: 'cvc', weight: 12 },
            { item: 'expired', weight: 8 }
          ] as const)
        ];
    batch.payments.push(payment);
  }
}

export const collect: BillingService['collect'] = ({
  amountCents,
  payments: count,
  description,
  ref,
  at
}) => {
  const merchant = getMerchant();
  if (merchant?.status !== 'active' || merchant.hold?.charges || amountCents <= 0 || count <= 0) return false;
  if (flows.get().seenRefs.includes(ref)) return true;
  const each = Math.round(amountCents / count);
  const price = priceInRef(ref);
  const batch: Batch = { payments: [], customers: [], methods: [], subscriptions: [], sessions: [] };
  const rows = Math.min(count, MOST_ROWS);
  const due = price ? dueNow(price, each, at) : [];
  const renewing = due.slice(0, rows);
  for (let i = 0; i < rows; i++)
    buildSale(
      `${ref}:${i}`,
      { amountCents: each, description, ref, at: at - (due.length ? 0 : i * 7000) },
      price,
      batch,
      renewing[i]
    );
  const sold = batch.payments.length;
  addFailures(batch, { amountCents: each, description, at, ref });
  const paid = batch.payments.slice(0, sold);
  const extra = count - sold;
  const extraFee =
    extra *
    feeOf({
      amountCents: each,
      percentBps: merchant.percentBps,
      product: price && price.interval !== 'one_time' ? 'billing' : undefined
    });
  const fees = paid.reduce((sum, p) => sum + p.feeCents, 0) + extraFee;

  flows.set((s) => {
    s.payments = [...[...batch.payments].sort((a, b) => b.at - a.at), ...s.payments];
    if (s.payments.length > 1 && at < (s.payments[batch.payments.length]?.at ?? 0))
      s.payments.sort((a, b) => b.at - a.at);
    for (const customer of batch.customers) s.customers[customer.id] = customer;
    for (const method of batch.methods) s.methods[method.id] = method;
    for (const sub of batch.subscriptions) s.subscriptions[sub.id] = sub;
    for (const session of batch.sessions) s.sessions[session.id] = session;
    for (const sub of renewing) {
      const target = s.subscriptions[sub.id];
      target.periodStart = target.periodEnd;
      target.periodEnd = target.periodStart + externalPeriod(price!);
      target.status = 'active';
    }
    addToDay(s, at, true, {
      grossCents: amountCents,
      netCents: amountCents - fees,
      payments: count,
      failed: batch.payments.length - sold,
      customers: batch.customers.length + (renewing.length ? 0 : extra)
    });
    s.seenRefs.push(ref);
  });
  book(
    [
      ...paid.map((p) =>
        ledgerEntry({
          live: true,
          type: 'charge',
          amountCents: p.amountCents,
          feeCents: p.feeCents,
          at: p.at,
          availableAt: saleAvailableAt(at),
          sourceId: p.id,
          description: p.description
        })
      ),
      ...(extra
        ? [
            ledgerEntry({
              live: true,
              type: 'charge',
              amountCents: amountCents - each * sold,
              feeCents: extraFee,
              at,
              availableAt: saleAvailableAt(at),
              sourceId: ref,
              description: `${extra.toLocaleString('en-US')} × ${description}`
            })
          ]
        : [])
    ],
    description
  );
  changeMerchant((m) => void (m.firstPaymentAt ??= at));
  // Whoever was due and did not pay has left.
  for (const sub of due.slice(rows)) cancelSubscription(sub.id, 'now', 'cancellation_requested', at);
  announce(batch, paid);
  bus.emit('billing.collected', { amountCents, payments: count, description, ref, at });
  bus.emit('stripe.batch', { payments: paid, count, totalCents: amountCents, at });
  return true;
};

function announce(batch: Batch, paid: Payment[]): void {
  for (const payment of paid.slice(0, MOST_EVENTS)) {
    emitEvent(true, 'charge.succeeded', apiCharge(payment), payment.at);
    emitEvent(true, 'payment_intent.succeeded', apiIntent(payment), payment.at);
  }
  for (const sub of batch.subscriptions.slice(0, MOST_EVENTS))
    emitEvent(true, 'customer.subscription.created', apiSubscription(sub), sub.startedAt);
  for (const session of batch.sessions.slice(0, MOST_EVENTS))
    emitEvent(true, 'checkout.session.completed', apiSession(session), session.createdAt);
}

/** Website customers whose renewal never came: they left while nobody was looking. */
export function endLapsed(now: Ms = clock.now()): void {
  for (const sub of Object.values(flows.get().subscriptions))
    if (sub.external && sub.status === 'active' && sub.periodEnd < now - 2 * DAY)
      cancelSubscription(sub.id, 'now', 'cancellation_requested', sub.periodEnd);
}
