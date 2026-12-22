import { DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { persona } from '@/world/personas';
import { apiCharge, apiIntent, apiSession, apiSubscription } from './api-objects';
import { FAILURES, personaCard } from './cards';
import { newCustomer } from './customers';
import { emitEvent } from './events';
import { feeOf } from './fees';
import { offerOf } from './offers';
import { newPayment } from './payments';
import { addToDay, book, ledgerEntry, saleAvailableAt } from './ledger';
import { changeMerchant, flows, getMerchant, stripe } from './state';
import { stripeId } from './ids';
import { sold } from './sold';
import { periodEnd } from './subscriptions';
import type { BillingService } from '@/contracts/billing';
import type { Cents, Ms } from '@/contracts/common';
import type { Customer, Method, Payment, Price, Session, SubscriptionRow } from './types';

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

function buildSale(
  seed: string,
  input: { amountCents: Cents; description: string; ref: string; at: Ms },
  price: Price | undefined,
  batch: Batch
): void {
  const merchant = getMerchant();
  const r = rng(seed);
  const country = r.weighted(COUNTRIES);
  const who = persona(seed);
  const customer = newCustomer(
    true,
    { name: who.name, email: who.handles.email ?? '', country, seed },
    input.at
  );
  const year = new Date(input.at).getFullYear();
  const method: Method = {
    id: stripeId('pm_1'),
    live: true,
    card: personaCard(seed, country, year),
    customerId: customer.id,
    createdAt: input.at,
    name: customer.name,
    email: customer.email
  };
  customer.methodId = method.id;
  batch.customers.push(customer);
  batch.methods.push(method);
  const recurring = !!price && price.interval !== 'one_time';
  const payment = newPayment(
    {
      live: true,
      amountCents: input.amountCents,
      description: recurring ? 'Subscription creation' : input.description,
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
  if (!price) return;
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
      periodEnd: periodEnd(input.at, price),
      cancelAtPeriodEnd: false,
      failedAttempts: 0,
      methodId: method.id,
      metadata: {}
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

/** Cards that were turned away before the sales of a batch worked. */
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
  const done = `${ref}@${at}`;
  if (flows.get().seenRefs.includes(done)) return true;
  const each = Math.round(amountCents / count);
  const price = priceInRef(ref);
  const batch: Batch = { payments: [], customers: [], methods: [], subscriptions: [], sessions: [] };
  const rows = Math.min(count, MOST_ROWS);
  for (let i = 0; i < rows; i++)
    buildSale(`${ref}:${i}`, { amountCents: each, description, ref, at: at - i * 7000 }, price, batch);
  const rowsPaid = batch.payments.length;
  addFailures(batch, { amountCents: each, description, at, ref });
  const paid = batch.payments.slice(0, rowsPaid);
  const extra = count - rowsPaid;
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
    if (extra && price && price.interval !== 'one_time')
      s.crowds.push({ priceId: price.id, amountCents: each, count: extra, nextAt: periodEnd(at, price) });
    addToDay(s, at, true, {
      grossCents: amountCents,
      netCents: amountCents - fees,
      payments: count,
      failed: batch.payments.length - rowsPaid,
      customers: batch.customers.length + extra
    });
    s.seenRefs.push(done);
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
              amountCents: amountCents - each * rowsPaid,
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
  announce(batch, paid);
  sold(paid, { count, totalCents: amountCents, description, ref, at });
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

/** Subscribers of whom only the number is known pay again, or do not. */
export function settleCrowds(now: Ms): void {
  if (!flows.get().crowds.some(({ nextAt }) => nextAt <= now)) return;
  for (const crowd of flows.get().crowds) {
    const price = stripe.get().prices[crowd.priceId];
    let { count, nextAt } = crowd;
    while (nextAt <= now && count > 0 && price) {
      const at = nextAt;
      const months = price.interval === 'year' ? 12 : 1;
      const stay = Math.pow(1 - offerOf(price.productId).monthlyChurn, months);
      count = Math.round(count * stay);
      if (count) bookCrowd(count, crowd.amountCents, price, at);
      nextAt = periodEnd(at, price);
    }
    const left = price ? count : 0;
    flows.set((s) => {
      const target = s.crowds.find((c) => c.priceId === crowd.priceId && c.nextAt === crowd.nextAt);
      if (target) Object.assign(target, { count: left, nextAt });
    });
  }
  flows.set((s) => void (s.crowds = s.crowds.filter(({ count }) => count > 0)));
}

function bookCrowd(count: number, each: Cents, price: Price, at: Ms): void {
  const amountCents = count * each;
  const feeCents =
    count * feeOf({ amountCents: each, percentBps: getMerchant()?.percentBps, product: 'billing' });
  flows.set((s) =>
    addToDay(s, at, true, { grossCents: amountCents, netCents: amountCents - feeCents, payments: count })
  );
  const name = stripe.get().products[price.productId]?.name ?? 'Subscription';
  const description = `${count.toLocaleString('en-US')} × ${name}`;
  const entry = { live: true, type: 'charge' as const, amountCents, feeCents, at, description };
  book([ledgerEntry({ ...entry, availableAt: saleAvailableAt(at), sourceId: `renewals:${price.id}` })], name);
}
