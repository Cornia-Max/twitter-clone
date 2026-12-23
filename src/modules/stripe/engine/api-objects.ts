import { clock } from '@/kernel/clock';
import { flows, getMerchant, isRecurring, linkUrl, stripe } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type {
  Address,
  Coupon,
  Customer,
  Dispute,
  Endpoint,
  Invoice,
  LedgerEntry,
  LineItem,
  Link,
  Merchant,
  Meter,
  Method,
  Payment,
  Payout,
  Price,
  Product,
  Refund,
  Session,
  StripeEvent,
  SubscriptionRow
} from './types';

/** Our records in the shapes of Stripe's API. */

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };
export type JsonObject = { [key: string]: Json };

export const API_VERSION = '2026-12-16.endive';

export const seconds = (ms: Ms): number => Math.floor(ms / 1000);
const orNull = <T extends Json>(value: T | undefined): T | null => value ?? null;
const time = (ms: Ms | undefined): number | null => (ms === undefined ? null : seconds(ms));
export const listOf = (data: Json[], url: string, hasMore = false): JsonObject => ({
  object: 'list',
  data,
  has_more: hasMore,
  url
});

export const apiCustomer = (c: Customer): JsonObject => ({
  id: c.id,
  object: 'customer',
  address: null,
  balance: 0,
  created: seconds(c.createdAt),
  currency: 'usd',
  default_source: null,
  delinquent: Object.values(flows.get().subscriptions).some(
    (s) => s.customerId === c.id && s.status === 'past_due'
  ),
  description: orNull(c.description),
  email: c.email || null,
  invoice_prefix: c.id.slice(-8).toUpperCase(),
  invoice_settings: {
    custom_fields: null,
    default_payment_method: orNull(c.methodId),
    footer: null,
    rendering_options: null
  },
  livemode: c.live,
  metadata: c.metadata,
  name: c.name || null,
  next_invoice_sequence: Object.values(flows.get().invoices).filter((i) => i.customerId === c.id).length + 1,
  phone: orNull(c.phone),
  preferred_locales: [],
  shipping: null,
  tax_exempt: 'none',
  test_clock: null
});

export const apiProduct = (p: Product): JsonObject => ({
  id: p.id,
  object: 'product',
  active: p.active,
  created: seconds(p.createdAt),
  default_price: orNull(p.defaultPriceId),
  description: p.description || null,
  images: p.imageUrl?.startsWith('https:') ? [p.imageUrl] : [],
  marketing_features: [],
  livemode: p.live,
  metadata: p.metadata,
  name: p.name,
  package_dimensions: null,
  shippable: null,
  statement_descriptor: orNull(p.statementDescriptor),
  tax_code: null,
  type: 'service',
  unit_label: orNull(p.unitLabel),
  updated: seconds(p.updatedAt),
  url: null
});

export const apiPrice = (p: Price): JsonObject => {
  const metered = p.interval === 'metered';
  return {
    id: p.id,
    object: 'price',
    active: p.active,
    billing_scheme: 'per_unit',
    created: seconds(p.createdAt),
    currency: 'usd',
    custom_unit_amount: null,
    livemode: p.live,
    lookup_key: orNull(p.lookupKey),
    metadata: p.metadata,
    nickname: orNull(p.nickname),
    product: p.productId,
    recurring: isRecurring(p)
      ? {
          interval: metered ? 'month' : p.interval,
          interval_count: p.intervalCount,
          meter: orNull(p.meterId),
          trial_period_days: orNull(p.trialDays),
          usage_type: metered ? 'metered' : 'licensed'
        }
      : null,
    tax_behavior: 'unspecified',
    tiers_mode: null,
    transform_quantity: null,
    type: isRecurring(p) ? 'recurring' : 'one_time',
    unit_amount: p.amountDecimal && Number(p.amountDecimal) % 1 ? null : p.amountCents,
    unit_amount_decimal: p.amountDecimal ?? String(p.amountCents)
  };
};

const priceJson = (id: Id): Json => {
  const price = stripe.get().prices[id];
  return price ? apiPrice(price) : null;
};
const productOfPrice = (id: Id): Product | undefined =>
  stripe.get().products[stripe.get().prices[id]?.productId ?? ''];
export const itemsTotal = (items: LineItem[]): Cents =>
  items.reduce((sum, { priceId, quantity }) => {
    const price = stripe.get().prices[priceId];
    return price && price.interval !== 'metered' ? sum + price.amountCents * quantity : sum;
  }, 0);
export const lineItems = (ownerId: Id, items: LineItem[]): Json[] =>
  items.map(({ priceId, quantity }, index) => {
    const total = itemsTotal([{ priceId, quantity }]);
    return {
      id: `li_${index}${ownerId.slice(-23)}`,
      object: 'item',
      amount_discount: 0,
      amount_subtotal: total,
      amount_tax: 0,
      amount_total: total,
      currency: 'usd',
      description: productOfPrice(priceId)?.name ?? null,
      price: priceJson(priceId),
      quantity
    };
  });

export const apiLink = (l: Link): JsonObject => ({
  id: l.id,
  object: 'payment_link',
  active: l.active,
  after_completion: l.redirectUrl
    ? { redirect: { url: l.redirectUrl }, type: 'redirect' }
    : { hosted_confirmation: { custom_message: orNull(l.confirmation) }, type: 'hosted_confirmation' },
  allow_promotion_codes: l.allowPromotionCodes,
  application: null,
  application_fee_amount: null,
  application_fee_percent: null,
  automatic_tax: { enabled: false, liability: null },
  billing_address_collection: l.collectAddress ? 'required' : 'auto',
  consent_collection: null,
  currency: 'usd',
  custom_fields: [],
  custom_text: {
    after_submit: null,
    shipping_address: null,
    submit: null,
    terms_of_service_acceptance: null
  },
  customer_creation: 'if_required',
  inactive_message: null,
  invoice_creation: null,
  livemode: l.live,
  metadata: l.metadata,
  on_behalf_of: null,
  payment_intent_data: null,
  payment_method_collection: 'always',
  payment_method_types: null,
  phone_number_collection: { enabled: l.collectPhone },
  restrictions: null,
  shipping_address_collection: null,
  shipping_options: [],
  submit_type: l.submitType,
  subscription_data: null,
  tax_id_collection: { enabled: false, required: 'never' },
  transfer_data: null,
  url: linkUrl(l)
});

const addressJson = ({ line1, line2, city, state, zip, country }: Address): JsonObject => ({
  city: orNull(city || undefined),
  country,
  line1,
  line2: orNull(line2),
  postal_code: orNull(zip || undefined),
  state: orNull(state || undefined)
});

export const sessionUrl = (s: Pick<Session, 'id'>): string => `https://checkout.stripe.com/c/pay/${s.id}`;
export const apiSession = (s: Session): JsonObject => {
  const customer = s.customerId ? flows.get().customers[s.customerId] : undefined;
  return {
    id: s.id,
    object: 'checkout.session',
    after_expiration: null,
    allow_promotion_codes: s.allowPromotionCodes || null,
    amount_subtotal: itemsTotal(s.items),
    amount_total: s.totalCents,
    automatic_tax: { enabled: false, liability: null, status: null },
    billing_address_collection: null,
    cancel_url: orNull(s.cancelUrl),
    client_reference_id: orNull(s.clientReferenceId),
    client_secret: s.uiMode === 'embedded_page' ? `${s.id}_secret_${s.id.slice(-24)}` : null,
    collected_information: s.shipping
      ? {
          shipping_details: { name: s.shipping.name, address: addressJson(s.shipping.address) }
        }
      : null,
    consent: null,
    consent_collection: null,
    created: seconds(s.createdAt),
    currency: 'usd',
    custom_fields: [],
    custom_text: { shipping_address: null, submit: null },
    customer: orNull(s.customerId),
    customer_creation: s.mode === 'payment' ? 'if_required' : null,
    customer_details:
      s.status === 'complete'
        ? {
            address: {
              city: null,
              country: customer?.country ?? 'US',
              line1: null,
              line2: null,
              postal_code: null,
              state: null
            },
            email: customer?.email ?? s.email ?? null,
            name: customer?.name ?? null,
            phone: customer?.phone ?? null,
            tax_exempt: 'none',
            tax_ids: []
          }
        : null,
    customer_email: orNull(s.email),
    expires_at: seconds(s.expiresAt),
    invoice: s.subscriptionId ? (flows.get().subscriptions[s.subscriptionId]?.latestInvoiceId ?? null) : null,
    livemode: s.live,
    locale: null,
    metadata: s.metadata,
    mode: s.mode,
    payment_intent: s.mode === 'payment' ? orNull(s.paymentId) : null,
    payment_link: orNull(s.linkId),
    payment_method_collection: s.mode === 'payment' ? 'if_required' : 'always',
    payment_method_options: { card: { request_three_d_secure: 'automatic' } },
    payment_method_types: ['card', 'link'],
    payment_status: s.status !== 'complete' ? 'unpaid' : s.totalCents ? 'paid' : 'no_payment_required',
    phone_number_collection: { enabled: false },
    recovered_from: null,
    setup_intent: null,
    shipping_address_collection: s.shipsTo ? { allowed_countries: s.shipsTo } : null,
    shipping_cost: null,
    shipping_options: [],
    status: s.status,
    submit_type: null,
    subscription: orNull(s.subscriptionId),
    success_url: orNull(s.successUrl),
    total_details: {
      amount_discount: Math.max(0, itemsTotal(s.items) - s.totalCents),
      amount_shipping: 0,
      amount_tax: 0
    },
    ui_mode: s.uiMode,
    url: s.status === 'open' && s.uiMode === 'hosted_page' ? sessionUrl(s) : null
  };
};

const cardJson = (card: Payment['card']): Json =>
  card
    ? {
        brand: card.brand,
        checks: { address_line1_check: null, address_postal_code_check: 'pass', cvc_check: 'pass' },
        country: card.country,
        exp_month: card.expMonth,
        exp_year: card.expYear,
        fingerprint: null,
        funding: card.funding,
        last4: card.last4,
        network: card.brand,
        three_d_secure: null,
        wallet: null
      }
    : null;

const billing = (name: string | undefined, email: string | undefined, country?: string): JsonObject => ({
  address: {
    city: null,
    country: orNull(country),
    line1: null,
    line2: null,
    postal_code: null,
    state: null
  },
  email: email || null,
  name: name || null,
  phone: null
});

export const apiMethod = (m: Method): JsonObject => ({
  id: m.id,
  object: 'payment_method',
  allow_redisplay: 'unspecified',
  billing_details: billing(m.name, m.email, m.card.country),
  card: cardJson(m.card),
  created: seconds(m.createdAt),
  customer: orNull(m.customerId),
  livemode: m.live,
  metadata: {},
  type: 'card'
});

const INTENT_STATUS: Record<Payment['status'], string> = {
  succeeded: 'succeeded',
  failed: 'requires_payment_method',
  blocked: 'requires_payment_method',
  incomplete: 'requires_payment_method',
  requires_confirmation: 'requires_confirmation',
  requires_capture: 'requires_capture',
  canceled: 'canceled'
};
export const clientSecret = (id: Id): string => `${id}_secret_${[...id].reverse().join('').slice(0, 25)}`;

export const paymentError = (p: Payment): JsonObject | null =>
  p.failure
    ? {
        charge: orNull(p.chargeId),
        code: p.failure.code,
        ...(p.failure.decline ? { decline_code: p.failure.decline } : {}),
        doc_url: `https://docs.stripe.com/error-codes/${p.failure.code.replace(/_/g, '-')}`,
        message: p.failure.message,
        type: 'card_error'
      }
    : null;

export const apiIntent = (p: Payment): JsonObject => ({
  id: p.id,
  object: 'payment_intent',
  amount: p.amountCents,
  amount_capturable: p.status === 'requires_capture' ? p.amountCents : 0,
  amount_details: { tip: {} },
  amount_received: p.status === 'succeeded' ? p.amountCents : 0,
  application: null,
  application_fee_amount: null,
  automatic_payment_methods: { allow_redirects: 'always', enabled: true },
  canceled_at: p.status === 'canceled' ? seconds(p.at) : null,
  cancellation_reason: null,
  capture_method: p.captureMethod ?? 'automatic_async',
  client_secret: clientSecret(p.id),
  confirmation_method: 'automatic',
  created: seconds(p.at),
  currency: 'usd',
  customer: orNull(p.customerId),
  description: p.description || null,
  last_payment_error: paymentError(p),
  latest_charge: orNull(p.chargeId),
  livemode: p.live,
  metadata: p.metadata,
  next_action: null,
  on_behalf_of: null,
  payment_method: orNull(p.methodId),
  payment_method_options: {
    card: {
      installments: null,
      mandate_options: null,
      network: null,
      request_three_d_secure: 'automatic'
    }
  },
  payment_method_types: ['card', 'link'],
  processing: null,
  receipt_email: p.email || null,
  review: null,
  setup_future_usage: p.futureUsage ? 'off_session' : null,
  shipping: null,
  source: null,
  statement_descriptor: null,
  statement_descriptor_suffix: null,
  status: INTENT_STATUS[p.status],
  transfer_data: null,
  transfer_group: null
});

export const descriptor = (): string =>
  getMerchant()?.activation.statementDescriptor || getMerchant()?.name.toUpperCase().slice(0, 22) || 'STRIPE';

export const apiCharge = (p: Payment): JsonObject => ({
  id: p.chargeId ?? p.id,
  object: 'charge',
  amount: p.amountCents,
  amount_captured: p.status === 'succeeded' ? p.amountCents : 0,
  amount_refunded: p.refundedCents,
  application: null,
  application_fee: null,
  application_fee_amount: null,
  balance_transaction:
    p.status === 'succeeded' ? (flows.get().ledger.find((e) => e.sourceId === p.id)?.id ?? null) : null,
  billing_details: billing(p.name, p.email, p.card?.country),
  calculated_statement_descriptor: descriptor(),
  captured: p.status === 'succeeded',
  created: seconds(p.at),
  currency: 'usd',
  customer: orNull(p.customerId),
  description: p.description || null,
  disputed: !!p.disputeId,
  failure_balance_transaction: null,
  failure_code: orNull(p.failure?.code),
  failure_message: orNull(p.failure?.message),
  fraud_details: {},
  livemode: p.live,
  metadata: p.metadata,
  on_behalf_of: null,
  outcome: {
    network_status:
      p.status === 'blocked'
        ? 'not_sent_to_network'
        : p.status === 'failed'
          ? 'declined_by_network'
          : 'approved_by_network',
    reason:
      p.status === 'blocked'
        ? 'highest_risk_level'
        : (p.failure?.decline ?? (p.risk >= 65 ? 'elevated_risk_level' : null)),
    risk_level: p.risk >= 75 ? 'highest' : p.risk >= 65 ? 'elevated' : 'normal',
    risk_score: p.risk,
    seller_message:
      p.status === 'succeeded' ? 'Payment complete.' : (p.failure?.message ?? 'Payment not complete.'),
    type: p.status === 'blocked' ? 'blocked' : p.status === 'failed' ? 'issuer_declined' : 'authorized'
  },
  paid: p.status === 'succeeded',
  payment_intent: p.id,
  payment_method: orNull(p.methodId),
  payment_method_details: { card: cardJson(p.card), type: 'card' },
  receipt_email: p.email || null,
  receipt_number: null,
  receipt_url:
    p.status === 'succeeded' ? `https://pay.stripe.com/receipts/payment/${p.chargeId ?? p.id}` : null,
  refunded: p.refundedCents >= p.amountCents,
  review: null,
  shipping: null,
  source_transfer: null,
  statement_descriptor: null,
  statement_descriptor_suffix: null,
  status: p.status === 'succeeded' ? 'succeeded' : 'failed',
  transfer_data: null,
  transfer_group: null
});

export const apiSubscription = (s: SubscriptionRow): JsonObject => {
  const itemId = `si_${s.id.slice(-14)}`;
  return {
    id: s.id,
    object: 'subscription',
    application: null,
    application_fee_percent: null,
    automatic_tax: { enabled: false, liability: null },
    billing_cycle_anchor: seconds(s.startedAt),
    cancel_at: s.cancelAtPeriodEnd ? seconds(s.periodEnd) : null,
    cancel_at_period_end: s.cancelAtPeriodEnd,
    canceled_at: time(s.canceledAt),
    cancellation_details: {
      comment: orNull(s.cancelComment),
      feedback: null,
      reason: s.canceledAt ? (s.cancelReason ?? 'cancellation_requested') : null
    },
    collection_method: 'charge_automatically',
    created: seconds(s.startedAt),
    currency: 'usd',
    customer: s.customerId,
    days_until_due: null,
    default_payment_method: orNull(s.methodId),
    default_source: null,
    default_tax_rates: [],
    description: null,
    discounts: s.couponId ? [`di_${s.id.slice(-23)}`] : [],
    ended_at: s.status === 'canceled' ? time(s.canceledAt) : null,
    invoice_settings: { issuer: { type: 'self' } },
    items: {
      object: 'list',
      data: [
        {
          id: itemId,
          object: 'subscription_item',
          created: seconds(s.startedAt),
          current_period_end: seconds(s.periodEnd),
          current_period_start: seconds(s.periodStart),
          metadata: {},
          price: priceJson(s.priceId),
          quantity: s.quantity,
          subscription: s.id,
          tax_rates: []
        }
      ],
      has_more: false,
      total_count: 1,
      url: `/v1/subscription_items?subscription=${s.id}`
    },
    latest_invoice: orNull(s.latestInvoiceId),
    livemode: s.live,
    metadata: s.metadata,
    next_pending_invoice_item_invoice: null,
    on_behalf_of: null,
    pause_collection: null,
    payment_settings: {
      payment_method_options: null,
      payment_method_types: null,
      save_default_payment_method: 'off'
    },
    pending_invoice_item_interval: null,
    pending_setup_intent: null,
    pending_update: null,
    schedule: null,
    start_date: seconds(s.startedAt),
    status: s.status,
    test_clock: null,
    transfer_data: null,
    trial_end: s.status === 'trialing' ? seconds(s.periodEnd) : null,
    trial_start: s.status === 'trialing' ? seconds(s.startedAt) : null
  };
};

export const invoiceSubtotal = (i: Invoice): Cents =>
  i.lines.reduce((sum, { quantity, unitCents }) => sum + Math.round(quantity * unitCents), 0);
export const invoiceTotal = (i: Invoice): Cents => Math.max(0, invoiceSubtotal(i) - i.discountCents);
export const invoiceUrl = (i: Invoice): string => `https://invoice.stripe.com/i/${i.slug}`;

export const apiInvoice = (i: Invoice): JsonObject => {
  const customer = flows.get().customers[i.customerId];
  const total = invoiceTotal(i);
  const paid = i.status === 'paid';
  return {
    id: i.id,
    object: 'invoice',
    account_country: 'US',
    account_name: getMerchant()?.name ?? null,
    account_tax_ids: null,
    amount_due: total,
    amount_overpaid: 0,
    amount_paid: paid ? total : 0,
    amount_remaining: paid ? 0 : total,
    amount_shipping: 0,
    application: null,
    attempt_count: paid || i.paymentId ? 1 : 0,
    attempted: !!i.paymentId,
    auto_advance: i.autoCharge && i.status === 'open',
    automatic_tax: { enabled: false, liability: null, status: null },
    billing_reason: i.subscriptionId ? 'subscription_cycle' : 'manual',
    collection_method: i.autoCharge ? 'charge_automatically' : 'send_invoice',
    created: seconds(i.createdAt),
    currency: 'usd',
    custom_fields: null,
    customer: i.customerId,
    customer_address: null,
    customer_email: customer?.email ?? null,
    customer_name: customer?.name ?? null,
    customer_phone: customer?.phone ?? null,
    customer_tax_exempt: 'none',
    customer_tax_ids: [],
    default_payment_method: null,
    description: orNull(i.memo),
    discounts: [],
    due_date: time(i.dueAt),
    ending_balance: i.status === 'draft' ? null : 0,
    footer: null,
    hosted_invoice_url: i.status === 'draft' ? null : invoiceUrl(i),
    invoice_pdf: i.status === 'draft' ? null : `${invoiceUrl(i)}/pdf`,
    issuer: { type: 'self' },
    lines: {
      object: 'list',
      data: i.lines.map((line) => ({
        id: line.id,
        object: 'line_item',
        amount: Math.round(line.quantity * line.unitCents),
        currency: 'usd',
        description: line.description,
        discountable: true,
        invoice: i.id,
        livemode: i.live,
        metadata: {},
        period: { end: seconds(i.createdAt), start: seconds(i.createdAt) },
        pricing: {
          price_details: line.priceId
            ? { price: line.priceId, product: stripe.get().prices[line.priceId]?.productId ?? null }
            : null,
          type: 'price_details',
          unit_amount_decimal: String(line.unitCents)
        },
        quantity: line.quantity
      })),
      has_more: false,
      total_count: i.lines.length,
      url: `/v1/invoices/${i.id}/lines`
    },
    livemode: i.live,
    metadata: i.metadata,
    next_payment_attempt: null,
    number: i.status === 'draft' ? null : i.number,
    on_behalf_of: null,
    payment_intent: orNull(i.paymentId),
    confirmation_secret: i.paymentId
      ? { client_secret: clientSecret(i.paymentId), type: 'payment_intent' }
      : null,
    parent: i.subscriptionId
      ? {
          quote_details: null,
          subscription_details: { metadata: {}, subscription: i.subscriptionId },
          type: 'subscription_details'
        }
      : null,
    period_end: seconds(i.createdAt),
    period_start: seconds(i.createdAt),
    receipt_number: null,
    starting_balance: 0,
    statement_descriptor: null,
    status: i.status,
    status_transitions: {
      finalized_at: time(i.finalizedAt),
      marked_uncollectible_at: null,
      paid_at: time(i.paidAt),
      voided_at: time(i.voidedAt)
    },
    subtotal: invoiceSubtotal(i),
    subtotal_excluding_tax: invoiceSubtotal(i),
    total,
    total_discount_amounts: i.discountCents
      ? [{ amount: i.discountCents, discount: `di_${i.id.slice(-23)}` }]
      : [],
    total_excluding_tax: total,
    total_taxes: []
  };
};

export const apiRefund = (r: Refund): JsonObject => ({
  id: r.id,
  object: 'refund',
  amount: r.amountCents,
  balance_transaction: flows.get().ledger.find((e) => e.sourceId === r.id)?.id ?? null,
  charge: flows.get().payments.find((p) => p.id === r.paymentId)?.chargeId ?? null,
  created: seconds(r.at),
  currency: 'usd',
  destination_details: { card: { reference_status: 'pending', type: 'refund' }, type: 'card' },
  metadata: {},
  payment_intent: r.paymentId,
  reason: orNull(r.reason),
  receipt_number: null,
  source_transfer_reversal: null,
  status: 'succeeded',
  transfer_reversal: null
});

export const apiDispute = (d: Dispute): JsonObject => ({
  id: d.id,
  object: 'dispute',
  amount: d.amountCents,
  balance_transactions: [],
  charge: flows.get().payments.find((p) => p.id === d.paymentId)?.chargeId ?? null,
  created: seconds(d.openedAt),
  currency: 'usd',
  evidence: d.evidence,
  evidence_details: {
    due_by: seconds(d.dueAt),
    has_evidence: Object.keys(d.evidence).length > 0,
    past_due: d.dueAt < clock.now(),
    submission_count: d.submittedAt ? 1 : 0
  },
  is_charge_refundable: false,
  livemode: d.live,
  metadata: {},
  payment_intent: d.paymentId,
  reason: d.reason,
  status: d.status
});

export const apiPayout = (p: Payout): JsonObject => ({
  id: p.id,
  object: 'payout',
  amount: p.amountCents,
  arrival_date: seconds(p.arrivesAt),
  automatic: p.automatic,
  balance_transaction: flows.get().ledger.find((e) => e.sourceId === p.id)?.id ?? null,
  created: seconds(p.createdAt),
  currency: 'usd',
  description: 'STRIPE PAYOUT',
  destination: `ba_1${p.id.slice(-23)}`,
  failure_balance_transaction: null,
  failure_code: p.failure ? 'account_closed' : null,
  failure_message: orNull(p.failure),
  livemode: p.live,
  metadata: {},
  method: p.method,
  original_payout: null,
  reconciliation_status: p.automatic ? 'completed' : 'not_applicable',
  reversed_by: null,
  source_type: 'card',
  statement_descriptor: null,
  status: p.status,
  type: 'bank_account'
});

export const apiCoupon = (c: Coupon): JsonObject => ({
  id: c.id,
  object: 'coupon',
  amount_off: orNull(c.amountOff),
  created: seconds(c.createdAt),
  currency: c.amountOff ? 'usd' : null,
  duration: c.duration,
  duration_in_months: orNull(c.months),
  livemode: c.live,
  max_redemptions: orNull(c.maxRedemptions),
  metadata: {},
  name: c.name || null,
  percent_off: orNull(c.percentOff),
  redeem_by: null,
  times_redeemed: c.timesRedeemed,
  valid: c.valid
});

export const apiPromotionCode = (c: Coupon): JsonObject => ({
  id: c.codeId ?? `promo_1${c.id}`,
  object: 'promotion_code',
  active: c.valid,
  code: c.code ?? '',
  created: seconds(c.createdAt),
  customer: null,
  expires_at: null,
  livemode: c.live,
  max_redemptions: orNull(c.maxRedemptions),
  metadata: {},
  promotion: { coupon: c.id, type: 'coupon' },
  restrictions: { first_time_transaction: false, minimum_amount: null, minimum_amount_currency: null },
  times_redeemed: c.timesRedeemed
});

export const apiMeter = (m: Meter): JsonObject => ({
  id: m.id,
  object: 'billing.meter',
  created: seconds(m.createdAt),
  customer_mapping: { event_payload_key: 'stripe_customer_id', type: 'by_id' },
  default_aggregation: { formula: 'sum' },
  display_name: m.name,
  event_name: m.eventName,
  event_time_window: null,
  livemode: m.live,
  status: m.active ? 'active' : 'inactive',
  status_transitions: { deactivated_at: null },
  updated: seconds(m.createdAt),
  value_settings: { event_payload_key: 'value' }
});

export const apiEndpoint = (e: Endpoint, withSecret = false): JsonObject => ({
  id: e.id,
  object: 'webhook_endpoint',
  api_version: e.apiVersion,
  application: null,
  created: seconds(e.createdAt),
  description: orNull(e.description),
  enabled_events: e.events,
  livemode: e.live,
  metadata: {},
  ...(withSecret ? { secret: e.secret } : {}),
  status: e.enabled ? 'enabled' : 'disabled',
  url: e.url
});

export const apiEvent = (e: StripeEvent, pending = 0): JsonObject => ({
  id: e.id,
  object: 'event',
  api_version: API_VERSION,
  created: seconds(e.at),
  data: {
    object: JSON.parse(e.object) as Json,
    ...(e.previous ? { previous_attributes: JSON.parse(e.previous) as Json } : {})
  },
  livemode: e.live,
  pending_webhooks: pending,
  request: { id: orNull(e.requestId), idempotency_key: null },
  type: e.type
});

const TXN_TYPES: Record<LedgerEntry['type'], string> = {
  charge: 'charge',
  refund: 'refund',
  adjustment: 'adjustment',
  payout: 'payout',
  stripe_fee: 'stripe_fee'
};
export const apiBalanceTxn = (e: LedgerEntry): JsonObject => ({
  id: e.id,
  object: 'balance_transaction',
  amount: e.amountCents,
  available_on: seconds(e.availableAt),
  balance_type: 'payments',
  created: seconds(e.at),
  currency: 'usd',
  description: e.description || null,
  exchange_rate: null,
  fee: e.feeCents,
  fee_details: e.feeCents
    ? [
        {
          amount: e.feeCents,
          application: null,
          currency: 'usd',
          description: 'Stripe processing fees',
          type: 'stripe_fee'
        }
      ]
    : [],
  net: e.netCents,
  reporting_category: e.type === 'charge' ? 'charge' : TXN_TYPES[e.type],
  source: e.sourceId,
  status: e.availableAt <= clock.now() ? 'available' : 'pending',
  type: TXN_TYPES[e.type]
});

export const apiAccount = (m: Merchant): JsonObject => {
  const active = m.status === 'active';
  return {
    id: m.id,
    object: 'account',
    business_profile: {
      annual_revenue: null,
      estimated_worker_count: null,
      mcc: null,
      name: m.name,
      product_description: orNull(m.activation.productDescription),
      support_address: null,
      support_email: m.supportEmail || null,
      support_phone: orNull(m.activation.supportPhone),
      support_url: null,
      url: orNull(m.activation.website)
    },
    business_type: m.activation.businessType === 'llc' ? 'company' : orNull(m.activation.businessType),
    capabilities: {
      card_payments: active ? 'active' : 'inactive',
      transfers: active ? 'active' : 'inactive'
    },
    charges_enabled: active && !m.hold?.charges,
    controller: { type: 'account' },
    country: 'US',
    created: seconds(m.createdAt),
    default_currency: 'usd',
    details_submitted: !!m.submittedAt,
    email: m.supportEmail || null,
    payouts_enabled: active && !m.hold?.payouts,
    settings: {
      branding: {
        icon: null,
        logo: null,
        primary_color: m.branding.color,
        secondary_color: m.branding.accent
      },
      card_payments: {
        decline_on: { avs_failure: false, cvc_failure: false },
        statement_descriptor_prefix: null
      },
      dashboard: { display_name: m.name, timezone: 'Etc/UTC' },
      payments: { statement_descriptor: descriptor() },
      payouts: {
        debit_negative_balances: true,
        schedule: { delay_days: m.delayDays, interval: m.payout.interval },
        statement_descriptor: null
      }
    },
    type: 'standard'
  };
};
