import { clock, DAY } from '@/kernel/clock';
import {
  apiCustomer,
  apiInvoice,
  apiSession,
  apiSubscription,
  apiIntent,
  listOf,
  lineItems
} from '../api-objects';
import { createSession, expireSession } from '../checkout';
import { createCustomer, deleteCustomer, updateCustomer } from '../customers';
import {
  createInvoice,
  deleteDraft,
  finalizeInvoice,
  markUncollectible,
  payInvoice,
  voidInvoice
} from '../invoices';
import { deliverInvoice } from '../recipients';
import { emitEvent } from '../events';
import { stripeId } from '../ids';
import { flows, getMerchant, isRecurring, paymentOf, stripe } from '../state';
import {
  cancelSubscription,
  changePlan,
  createSubscription,
  keepSubscription,
  openSubscription
} from '../subscriptions';
import { paymentError } from '../api-objects';
import { readItems } from './catalog-api';
import { cardError, cents, invalid, missingParam, notFound } from './errors';
import { bool, metadataOf, obj, objects, str, strings } from './form';
import { page } from './page';
import { methodFor } from './payments-api';
import type { Context, Handler } from './context';
import type { Customer } from '../types';

const customerOf = (ctx: Context, id: string | undefined): Customer => {
  if (!id) throw missingParam('customer');
  const customer = flows.get().customers[id];
  if (!customer || customer.live !== ctx.live) throw notFound('customer', id, 'customer');
  return customer;
};
const newest = <T extends { createdAt: number }>(table: Record<string, T>): T[] =>
  Object.values(table).sort((a, b) => b.createdAt - a.createdAt);

/** "email:'a@b.c' AND name~'Ann'": the part of the search language people use. */
export function searchTerms(query: string): { field: string; like: boolean; value: string }[] {
  return [...query.matchAll(/([\w.[\]'"]+)\s*([:~])\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => ({
    field: m[1].replace(/metadata\[['"]([^'"]+)['"]\]/, 'metadata.$1'),
    like: m[2] === '~',
    value: (m[3] ?? m[4]).toLowerCase()
  }));
}

export const customers: Handler = (ctx, id) => {
  const { params, live, method } = ctx;
  if (id === 'search') {
    const terms = searchTerms(str(params, 'query') ?? '');
    if (!terms.length) throw invalid('We were unable to parse your search query.', 'query');
    const found = newest(flows.get().customers).filter(
      (c) =>
        c.live === live &&
        terms.every(({ field, like, value }) => {
          const own = field.startsWith('metadata.')
            ? c.metadata[field.slice(9)]
            : { email: c.email, name: c.name, phone: c.phone }[field];
          const text = (own ?? '').toLowerCase();
          return like ? text.includes(value) : text === value;
        })
    );
    return {
      ...listOf(found.slice(0, 100).map(apiCustomer), '/v1/customers/search'),
      object: 'search_result',
      next_page: null
    };
  }
  if (!id) {
    if (method === 'GET') {
      const email = str(params, 'email');
      return page(
        newest(flows.get().customers).filter((c) => !email || c.email === email),
        params,
        live,
        '/v1/customers',
        apiCustomer,
        (c) => c.createdAt
      );
    }
    const token = str(params, 'payment_method') ?? str(params, 'source');
    const wanted = token ? methodFor(ctx, token) : undefined;
    const customer = createCustomer(live, {
      name: str(params, 'name') ?? '',
      email: str(params, 'email') ?? '',
      phone: str(params, 'phone'),
      description: str(params, 'description'),
      country: str(obj(params, 'address'), 'country') ?? 'US',
      methodId: wanted?.id,
      metadata: metadataOf(params)
    });
    if (wanted) flows.set((s) => void (s.methods[wanted.id].customerId = customer.id));
    return apiCustomer(customer);
  }
  const customer = flows.get().customers[id];
  if (!customer || customer.live !== live) throw notFound('customer', id);
  if (method === 'DELETE') {
    deleteCustomer(id);
    return { id, object: 'customer', deleted: true };
  }
  if (method === 'POST') {
    const preferred = str(obj(params, 'invoice_settings'), 'default_payment_method');
    updateCustomer(id, {
      name: str(params, 'name') ?? customer.name,
      email: str(params, 'email') ?? customer.email,
      phone: str(params, 'phone') ?? customer.phone,
      description: str(params, 'description') ?? customer.description,
      methodId: preferred ? methodFor(ctx, preferred)?.id : customer.methodId,
      metadata: metadataOf(params, customer.metadata)
    });
  }
  return apiCustomer(flows.get().customers[id]);
};

export const checkoutSessions: Handler = (ctx, kind, id) => {
  const { params, live, method, path } = ctx;
  if (kind !== 'sessions') throw notFound('resource', path.join('/'));
  const action = path[3];
  if (!id) {
    if (method === 'GET')
      return page(
        newest(flows.get().sessions),
        params,
        live,
        '/v1/checkout/sessions',
        apiSession,
        (s) => s.createdAt
      );
    const mode = str(params, 'mode');
    if (!mode) throw missingParam('mode');
    if (mode !== 'payment' && mode !== 'subscription' && mode !== 'setup')
      throw invalid('Invalid mode: must be one of payment, setup, or subscription', 'mode');
    const items = readItems(ctx, 'line_items');
    if (mode !== 'setup' && !items.length) throw missingParam('line_items');
    const recurring = items.some(({ priceId }) => isRecurring(stripe.get().prices[priceId]));
    if (mode === 'payment' && recurring)
      throw invalid(
        'You specified `payment` mode but passed a recurring price. Either switch to `subscription` mode or use only one-time prices.',
        'line_items'
      );
    if (mode === 'subscription' && !recurring)
      throw invalid(
        'You must provide at least one recurring price in `subscription` mode when using prices.',
        'line_items'
      );
    const embedded = /embedded/.test(str(params, 'ui_mode') ?? '');
    const successUrl = str(params, embedded ? 'return_url' : 'success_url');
    if (!successUrl) throw missingParam(embedded ? 'return_url' : 'success_url');
    if (!/^https?:\/\//.test(successUrl))
      throw invalid(
        `Invalid URL: An explicit scheme (such as https) must be provided.`,
        'success_url',
        'url_invalid'
      );
    const customer = str(params, 'customer') ? customerOf(ctx, str(params, 'customer')) : undefined;
    const discount = objects(params, 'discounts')[0];
    const couponId =
      (discount && str(discount, 'coupon')) ??
      Object.values(stripe.get().coupons).find(
        (c) => c.codeId === (discount && str(discount, 'promotion_code')) && c.codeId
      )?.id;
    if (couponId && stripe.get().coupons[couponId]?.live !== live)
      throw notFound('coupon', couponId, 'discounts[0][coupon]');
    const expires = cents(str(params, 'expires_at'), 'expires_at');
    const countries = strings(obj(params, 'shipping_address_collection'), 'allowed_countries');
    const unknown = countries.find((code) => !/^[A-Z]{2}$/.test(code));
    if (unknown)
      throw invalid(
        `Invalid shipping_address_collection[allowed_countries]: ${unknown} is not a two-letter country code`,
        'shipping_address_collection[allowed_countries]'
      );
    return apiSession(
      createSession(live, {
        mode,
        items,
        successUrl,
        cancelUrl: str(params, 'cancel_url'),
        customerId: customer?.id,
        email: str(params, 'customer_email') ?? customer?.email,
        clientReferenceId: str(params, 'client_reference_id'),
        allowPromotionCodes: bool(params, 'allow_promotion_codes') ?? false,
        couponId,
        trialDays: cents(
          str(obj(params, 'subscription_data'), 'trial_period_days'),
          'subscription_data[trial_period_days]',
          1
        ),
        metadata: metadataOf(params),
        ...(countries.length && { shipsTo: countries }),
        uiMode: embedded ? 'embedded_page' : 'hosted_page',
        expiresAt: expires ? Math.min(expires * 1000, clock.now() + DAY) : undefined
      })
    );
  }
  const session = flows.get().sessions[id];
  if (!session || session.live !== live) throw notFound('checkout.session', id, 'session');
  if (action === 'line_items')
    return listOf(lineItems(id, session.items), `/v1/checkout/sessions/${id}/line_items`);
  if (action === 'expire') {
    const done = expireSession(id);
    if (!done)
      throw invalid(
        `Only Checkout Sessions with a status in ["open"] can be expired. This Checkout Session has a status of ${session.status}.`
      );
    return apiSession(done);
  }
  return apiSession(session);
};

export const subscriptions: Handler = (ctx, id) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const customer = str(params, 'customer');
      const status = str(params, 'status');
      const price = str(params, 'price');
      return page(
        Object.values(flows.get().subscriptions)
          .filter(
            (s) =>
              (!customer || s.customerId === customer) &&
              (!price || s.priceId === price) &&
              (status === 'all' || (status ? s.status === status : s.status !== 'canceled'))
          )
          .sort((a, b) => b.startedAt - a.startedAt),
        params,
        live,
        '/v1/subscriptions',
        apiSubscription,
        (s) => s.startedAt
      );
    }
    const customer = customerOf(ctx, str(params, 'customer'));
    const [item] = readItems(ctx, 'items');
    if (!item) throw missingParam('items');
    if (!isRecurring(stripe.get().prices[item.priceId]))
      throw invalid(
        'The price specified is set to `type=one_time` but this field only accepts prices with `type=recurring`.',
        'items[0][price]'
      );
    if (str(params, 'payment_behavior') === 'default_incomplete')
      return apiSubscription(
        openSubscription(live, {
          customerId: customer.id,
          priceId: item.priceId,
          quantity: item.quantity,
          metadata: metadataOf(params)
        })
      );
    const token = str(params, 'default_payment_method') ?? customer.methodId;
    const trialDays = cents(str(params, 'trial_period_days'), 'trial_period_days', 1);
    if (!token && !trialDays)
      throw invalid(
        'This customer has no attached payment source or default payment method. Please consider adding a default payment method. For more information, visit https://docs.stripe.com/billing/subscriptions/payment-methods-setting#payment-method-priority.',
        undefined,
        'resource_missing'
      );
    const pay = token ? methodFor(ctx, token) : undefined;
    const made = createSubscription(live, {
      customerId: customer.id,
      priceId: item.priceId,
      quantity: item.quantity,
      trialDays,
      couponId: str(objects(params, 'discounts')[0] ?? {}, 'coupon') ?? str(params, 'coupon'),
      metadata: metadataOf(params),
      methodId: pay?.id,
      card: pay?.card,
      source: pay?.source,
      outcome: pay?.outcome
    });
    if (
      made.payment &&
      made.payment.status !== 'succeeded' &&
      str(params, 'payment_behavior') === 'error_if_incomplete'
    )
      throw cardError({ ...paymentError(made.payment), payment_intent: apiIntent(made.payment) });
    return apiSubscription(made.subscription);
  }
  const sub = flows.get().subscriptions[id];
  if (!sub || sub.live !== live) throw notFound('subscription', id);
  if (method === 'DELETE') {
    if (sub.status === 'canceled') throw notFound('subscription', id);
    return apiSubscription(cancelSubscription(id)!);
  }
  if (method === 'POST') {
    const end = bool(params, 'cancel_at_period_end');
    if (end) cancelSubscription(id, 'period_end');
    else if (end === false) keepSubscription(id);
    const item = objects(params, 'items')[0];
    if (item) {
      const [next] = str(item, 'price') || item.price_data ? readItems(ctx, 'items') : [];
      changePlan(id, next?.priceId ?? sub.priceId, cents(str(item, 'quantity'), 'items[0][quantity]', 1));
    }
    flows.set((s) => void (s.subscriptions[id].metadata = metadataOf(params, s.subscriptions[id].metadata)));
  }
  return apiSubscription(flows.get().subscriptions[id]);
};

export const invoices: Handler = async (ctx, id, action) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const customer = str(params, 'customer');
      const status = str(params, 'status');
      const sub = str(params, 'subscription');
      return page(
        newest(flows.get().invoices).filter(
          (i) =>
            (!customer || i.customerId === customer) &&
            (!status || i.status === status) &&
            (!sub || i.subscriptionId === sub)
        ),
        params,
        live,
        '/v1/invoices',
        apiInvoice,
        (i) => i.createdAt
      );
    }
    const customer = customerOf(ctx, str(params, 'customer'));
    const send = str(params, 'collection_method') === 'send_invoice';
    const pending = flows.get().looseItems.filter((i) => i.customerId === customer.id && i.live === live);
    flows.set(
      (s) => void (s.looseItems = s.looseItems.filter((i) => !pending.some(({ id: own }) => own === i.id)))
    );
    return apiInvoice(
      createInvoice(live, {
        customerId: customer.id,
        autoCharge: !send,
        dueDays: cents(str(params, 'days_until_due'), 'days_until_due'),
        memo: str(params, 'description'),
        metadata: metadataOf(params),
        lines: pending.map(({ description, quantity, unitCents, priceId }) => ({
          description,
          quantity,
          unitCents,
          priceId
        }))
      })
    );
  }
  const invoice = flows.get().invoices[id];
  if (!invoice || invoice.live !== live) throw notFound('invoice', id, 'invoice');
  const state = (allowed: string, done: ReturnType<typeof finalizeInvoice>) => {
    if (!done)
      throw invalid(
        `This invoice is not ${allowed}. Its status is ${invoice.status}.`,
        undefined,
        'invoice_not_editable'
      );
    return apiInvoice(done);
  };
  if (method === 'DELETE') {
    if (!deleteDraft(id)) throw invalid('You can only delete draft invoices.');
    return { id, object: 'invoice', deleted: true };
  }
  if (action === 'lines') return apiInvoice(invoice).lines as ReturnType<typeof listOf>;
  if (action === 'finalize') return state('a draft', finalizeInvoice(id));
  if (action === 'void') return state('open', voidInvoice(id));
  if (action === 'mark_uncollectible') return state('open', markUncollectible(id));
  if (action === 'send') {
    if (invoice.status === 'draft') finalizeInvoice(id);
    deliverInvoice(id);
    return apiInvoice(flows.get().invoices[id]);
  }
  if (action === 'pay') {
    const customer = flows.get().customers[invoice.customerId];
    const token = str(params, 'payment_method') ?? customer?.methodId;
    const pay = token ? methodFor(ctx, token) : undefined;
    if (!pay)
      throw invalid(
        'There is no `default_payment_method` set on this Customer or Invoice. Please set one before finalizing or paying.',
        undefined,
        'invoice_payment_intent_requires_action'
      );
    if (live && getMerchant()?.status !== 'active')
      throw invalid('Your account cannot currently make live charges.');
    const result = payInvoice(id, {
      methodId: pay.id,
      card: pay.card,
      source: pay.source,
      outcome: pay.outcome
    });
    if (!result) throw invalid(`Invoice is already ${invoice.status}`, undefined, 'invoice_already_paid');
    if (result.payment && result.payment.status !== 'succeeded')
      throw cardError({ ...paymentError(result.payment), payment_intent: apiIntent(result.payment) });
    return apiInvoice(result.invoice);
  }
  if (method === 'POST')
    flows.set((s) => {
      s.invoices[id].metadata = metadataOf(params, s.invoices[id].metadata);
      s.invoices[id].memo = str(params, 'description') ?? s.invoices[id].memo;
    });
  return apiInvoice(flows.get().invoices[id]);
};

export const invoiceItems: Handler = (ctx) => {
  const { params, live, method } = ctx;
  if (method !== 'POST')
    return page(flows.get().looseItems, params, live, '/v1/invoiceitems', (i) => ({
      ...i,
      object: 'invoiceitem',
      priceId: i.priceId ?? null
    }));
  const customer = customerOf(ctx, str(params, 'customer'));
  const priceId = str(params, 'price') ?? str(obj(params, 'pricing'), 'price');
  const price = priceId ? stripe.get().prices[priceId] : undefined;
  if (priceId && price?.live !== live) throw notFound('price', priceId, 'pricing[price]');
  const amount = price?.amountCents ?? cents(str(params, 'amount'), 'amount');
  if (amount === undefined) throw missingParam('amount');
  const line = {
    description: str(params, 'description') ?? stripe.get().products[price?.productId ?? '']?.name ?? '',
    quantity: cents(str(params, 'quantity'), 'quantity', 1) ?? 1,
    unitCents: amount,
    priceId
  };
  const itemId = stripeId('ii_1');
  const target = str(params, 'invoice');
  if (target) {
    const invoice = flows.get().invoices[target];
    if (!invoice || invoice.live !== live) throw notFound('invoice', target, 'invoice');
    if (invoice.status !== 'draft')
      throw invalid('This invoice is no longer editable', 'invoice', 'invoice_not_editable');
    flows.set((s) => void s.invoices[target].lines.push({ ...line, id: itemId.replace('ii_', 'il_') }));
  } else flows.set((s) => void s.looseItems.push({ ...line, id: itemId, live, customerId: customer.id }));
  return {
    id: itemId,
    object: 'invoiceitem',
    amount: Math.round(line.quantity * line.unitCents),
    currency: 'usd',
    customer: customer.id,
    date: Math.floor(clock.now() / 1000),
    description: line.description || null,
    invoice: target ?? null,
    livemode: live,
    metadata: metadataOf(params),
    quantity: line.quantity
  };
};

/** Pays the open first invoice of a subscription once Stripe.js confirmed its payment. */
export function activateIncomplete(paymentId: string): void {
  const payment = paymentOf(paymentId);
  const invoice = payment?.invoiceId ? flows.get().invoices[payment.invoiceId] : undefined;
  const sub = invoice?.subscriptionId ? flows.get().subscriptions[invoice.subscriptionId] : undefined;
  if (payment?.status !== 'succeeded' || sub?.status !== 'incomplete') return;
  flows.set((s) => {
    s.subscriptions[sub.id].status = 'active';
    s.subscriptions[sub.id].methodId = payment.methodId;
  });
  emitEvent(sub.live, 'customer.subscription.updated', apiSubscription(flows.get().subscriptions[sub.id]));
}
