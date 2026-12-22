import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { deliverEmail, notify } from '@/world/comms';
import { charge, refund, usd } from '@/world/money';
import { apiCharge, apiIntent, apiRefund, descriptor } from './api-objects';
import { FAILURES } from './cards';
import { emitEvent } from './events';
import { feeOf } from './fees';
import { stripeId } from './ids';
import { addToDay, book, ledgerEntry, saleAvailableAt } from './ledger';
import { changeMerchant, flows, getMerchant, paymentOf, stripe } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CardFacts, Payment, Refund, TestOutcome } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    'stripe.payment': Payment;
    'stripe.refund': { refund: Refund; payment: Payment };
  }
}

export interface PaymentInput {
  live: boolean;
  amountCents: Cents;
  description: string;
  name?: string;
  email?: string;
  customerId?: Id;
  methodId?: Id;
  card?: CardFacts;
  source?: PaySource;
  outcome?: TestOutcome;
  at?: Ms;
  risk?: number;
  metadata?: Record<string, string>;
  invoiceId?: Id;
  sessionId?: Id;
  linkId?: Id;
  product?: 'billing' | 'invoicing';
  inPerson?: boolean;
  ref?: string;
  futureUsage?: boolean;
  captureMethod?: 'manual';
}

export function newPayment(input: PaymentInput, status: Payment['status']): Payment {
  const { source: _source, outcome: _outcome, product: _product, ...rest } = input;
  const id = stripeId('pi_3');
  return {
    ...rest,
    name: input.name ?? '',
    email: input.email ?? '',
    metadata: input.metadata ?? {},
    id,
    chargeId: status === 'incomplete' || status === 'requires_confirmation' ? undefined : `ch_${id.slice(3)}`,
    status,
    refundedCents: 0,
    feeCents: 0,
    risk: input.risk ?? rng(id).int(1, 38),
    at: input.at ?? clock.now()
  };
}

export const feeFor = (
  input: Pick<PaymentInput, 'amountCents' | 'card' | 'product' | 'inPerson'>,
  merchant = getMerchant()
): Cents =>
  feeOf({
    amountCents: input.amountCents,
    international: !!input.card && input.card.country !== 'US',
    product: input.product,
    inPerson: input.inPerson,
    percentBps: merchant?.percentBps
  });

/** What stops a payment before the bank is asked. */
function radarSays(payment: Payment): boolean {
  const { radar } = stripe.get();
  const { card } = payment;
  return (
    payment.risk >= radar.blockAt ||
    radar.lists.email.includes(payment.email.toLowerCase()) ||
    (!!card && radar.lists.country.includes(card.country))
  );
}

/** Tries to collect money. Always leaves a payment behind, successful or not. */
export function takePayment(input: PaymentInput, existing?: Payment): Payment {
  const at = input.at ?? clock.now();
  const base = newPayment({ ...input, at }, 'succeeded');
  const payment: Payment = existing
    ? {
        ...existing,
        ...base,
        id: existing.id,
        chargeId: `ch_${existing.id.slice(3)}`,
        metadata: existing.metadata
      }
    : base;
  if (input.outcome === 'blocked') payment.risk = 92;
  if (input.outcome && input.outcome !== 'ok' && input.outcome !== 'dispute' && input.outcome !== '3ds') {
    payment.status = input.outcome === 'blocked' ? 'blocked' : 'failed';
    payment.failure = FAILURES[input.outcome];
  } else if (radarSays(payment)) {
    payment.status = 'blocked';
    payment.failure = FAILURES.blocked;
  } else if (input.source && input.live) {
    const result = charge({
      source: input.source,
      amountCents: input.amountCents,
      merchant: descriptor(),
      memo: input.description,
      category: 'other',
      ref: `stripe:${payment.id}`,
      at
    });
    if (result.ok) payment.txnId = result.txn.id;
    else {
      payment.status = 'failed';
      payment.failure =
        result.reason === 'insufficient_funds'
          ? FAILURES.insufficient_funds
          : { code: 'card_declined', decline: 'do_not_honor', message: 'Your card was declined.' };
    }
  }
  if (payment.status === 'succeeded') {
    delete payment.failure;
    if (input.captureMethod === 'manual') payment.status = 'requires_capture';
    else payment.feeCents = feeFor({ ...input, card: payment.card });
  }
  flows.set((s) => {
    s.payments = [payment, ...s.payments.filter(({ id }) => id !== payment.id)];
    if (at < (s.payments[1]?.at ?? 0)) s.payments.sort((a, b) => b.at - a.at);
  });
  if (payment.status === 'succeeded') settleSale(payment);
  else if (payment.status === 'requires_capture')
    emitEvent(payment.live, 'payment_intent.amount_capturable_updated', apiIntent(payment), at);
  else {
    flows.set((s) => addToDay(s, at, payment.live, { failed: 1 }));
    emitEvent(payment.live, 'charge.failed', apiCharge(payment), at);
    emitEvent(payment.live, 'payment_intent.payment_failed', apiIntent(payment), at);
  }
  bus.emit('stripe.payment', payment);
  if (input.outcome === 'dispute' && payment.status === 'succeeded')
    bus.emit('stripe.testDispute', payment.id);
  return payment;
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    'stripe.testDispute': Id;
  }
}

function settleSale(payment: Payment): void {
  const { at, live, amountCents, feeCents } = payment;
  flows.set((s) =>
    addToDay(s, at, live, { grossCents: amountCents, netCents: amountCents - feeCents, payments: 1 })
  );
  book(
    [
      ledgerEntry({
        live,
        type: 'charge',
        amountCents,
        feeCents,
        at,
        availableAt: saleAvailableAt(at),
        sourceId: payment.id,
        description: payment.description
      })
    ],
    payment.description || 'Payment'
  );
  if (live) changeMerchant((m) => void (m.firstPaymentAt ??= at));
  emitEvent(live, 'charge.succeeded', apiCharge(payment), at);
  emitEvent(live, 'payment_intent.succeeded', apiIntent(payment), at);
}

export function capturePayment(id: Id): Payment | undefined {
  const payment = paymentOf(id);
  if (payment?.status !== 'requires_capture') return undefined;
  flows.set((s) => {
    const target = s.payments.find((p) => p.id === payment.id);
    if (!target) return;
    target.status = 'succeeded';
    target.feeCents = feeFor(payment);
  });
  const done = paymentOf(id)!;
  settleSale(done);
  return done;
}

export function cancelPayment(id: Id): Payment | undefined {
  const payment = paymentOf(id);
  if (!payment || ['succeeded', 'canceled'].includes(payment.status)) return undefined;
  if (payment.txnId) refund(payment.txnId);
  flows.set((s) => {
    const target = s.payments.find((p) => p.id === payment.id);
    if (target) target.status = 'canceled';
  });
  emitEvent(payment.live, 'payment_intent.canceled', apiIntent(paymentOf(id)!));
  return paymentOf(id);
}

export const refundable = (payment: Payment): Cents =>
  payment.status === 'succeeded' && !payment.disputeId ? payment.amountCents - payment.refundedCents : 0;

export function refundPayment(
  id: Id,
  amountCents?: Cents,
  reason?: Refund['reason'],
  at: Ms = clock.now()
): { ok: true; refund: Refund } | { ok: false; code: string; message: string } {
  const payment = paymentOf(id);
  if (!payment) return { ok: false, code: 'resource_missing', message: `No such payment_intent: '${id}'` };
  if (payment.status !== 'succeeded')
    return {
      ok: false,
      code: 'charge_not_refundable',
      message: `This PaymentIntent (${payment.id}) does not have a successful charge to refund.`
    };
  if (payment.disputeId)
    return {
      ok: false,
      code: 'charge_disputed',
      message: `Charge ${payment.chargeId} has been charged back; cannot issue a refund.`
    };
  const most = refundable(payment);
  if (!most)
    return {
      ok: false,
      code: 'charge_already_refunded',
      message: `Charge ${payment.chargeId} has already been refunded.`
    };
  const amount = Math.round(amountCents ?? most);
  if (!(amount > 0) || amount > most)
    return {
      ok: false,
      code: 'amount_too_large',
      message: `Refund amount (${usd(amount)}) is greater than unrefunded amount on charge (${usd(most)})`
    };
  const entry: Refund = {
    id: stripeId('re_3'),
    live: payment.live,
    paymentId: payment.id,
    amountCents: amount,
    reason,
    at
  };
  flows.set((s) => {
    s.refunds.unshift(entry);
    const target = s.payments.find((p) => p.id === payment.id);
    if (target) target.refundedCents += amount;
    addToDay(s, at, payment.live, { refundedCents: amount, netCents: -amount });
  });
  book(
    [
      ledgerEntry({
        live: payment.live,
        type: 'refund',
        amountCents: -amount,
        feeCents: 0,
        at,
        sourceId: entry.id,
        description: `REFUND FOR PAYMENT (${payment.description || payment.email || payment.id})`
      })
    ],
    `Refund: ${payment.description || payment.name || payment.id}`
  );
  if (payment.txnId) refund(payment.txnId, amount);
  const after = paymentOf(payment.id)!;
  emitEvent(payment.live, 'refund.created', apiRefund(entry), at);
  emitEvent(payment.live, 'charge.refunded', apiCharge(after), at);
  bus.emit('stripe.refund', { refund: entry, payment: after });
  return { ok: true, refund: entry };
}

export const refundsOf = (paymentId: Id): Refund[] =>
  flows.get().refunds.filter((r) => r.paymentId === paymentId);

/** The receipt Stripe mails to a customer. Only the player has a mailbox to receive one. */
export function sendReceipt(payment: Payment): void {
  const merchant = getMerchant();
  if (!merchant) return;
  const date = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(
    payment.at
  );
  deliverEmail({
    from: { name: merchant.name, email: 'receipts@stripe.com' },
    subject: `Your ${merchant.name} receipt [#${payment.id.slice(-8, -4)}-${payment.id.slice(-4)}]`,
    text: [
      `Receipt from ${merchant.name}`,
      '',
      `Amount paid: ${usd(payment.amountCents)}`,
      `Date paid: ${date}`,
      `Payment method: ${payment.card?.brand.toUpperCase() ?? 'CARD'} - ${payment.card?.last4 ?? ''}`,
      '',
      `Summary: ${payment.description}  ${usd(payment.amountCents)}`,
      '',
      `If you have any questions, contact us at ${merchant.supportEmail}.`,
      '',
      'You are receiving this email because you made a purchase at ' +
        merchant.name +
        ', which partners with Stripe to provide invoicing and payment processing.'
    ].join('\n'),
    category: 'updates',
    brand: 'stripe',
    at: payment.at
  });
}

/** One quiet note per payment while sales are few, one per batch once they are many. */
export function announceSale(payments: Payment[]): void {
  const live = payments.filter((p) => p.live && p.status === 'succeeded');
  if (!live.length) return;
  const total = live.reduce((sum, p) => sum + p.amountCents, 0);
  const [first] = live;
  notify({
    appId: 'stripe',
    title: live.length === 1 ? 'New payment' : `${live.length.toLocaleString('en-US')} new payments`,
    body:
      live.length === 1
        ? `${usd(total)} from ${first.email || first.name || 'a customer'}`
        : `${usd(total)} · ${first.description}`,
    path: live.length === 1 ? `/payments/${first.id}` : '/payments',
    group: 'stripe:payments',
    at: first.at
  });
}
