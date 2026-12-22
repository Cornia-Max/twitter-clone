import { clock } from '@/kernel/clock';
import { findCard, REAL_CARD_WARNING } from '@/world/money';
import {
  apiBalanceTxn,
  apiCharge,
  apiIntent,
  apiMethod,
  apiRefund,
  clientSecret,
  paymentError
} from '../api-objects';
import { isForbiddenNumber, sourceFacts, testCard, testCardFacts } from '../cards';
import { attachMethod, saveMethod } from '../customers';
import { emitEvent } from '../events';
import {
  cancelPayment,
  capturePayment,
  newPayment,
  refundPayment,
  sendReceipt,
  takePayment
} from '../payments';
import { payInvoice } from '../invoices';
import { flows, getMerchant, paymentOf } from '../state';
import { cardError, cents, invalid, missingParam, notFound } from './errors';
import { bool, metadataOf, obj, str } from './form';
import { page } from './page';
import type { Context, Handler } from './context';
import type { Params } from './form';
import type { CardFacts, Method, Payment } from '../types';

const customerIn = (ctx: Context, id: string | undefined): string | undefined => {
  if (id && flows.get().customers[id]?.live !== ctx.live) throw notFound('customer', id, 'customer');
  return id;
};

/** A payment method from an id, a test token, or card fields of Stripe.js. */
export function methodFor(ctx: Context, token: string | undefined, data: Params = {}): Method | undefined {
  const { live } = ctx;
  if (token) {
    const known = flows.get().methods[token.replace(/^tok_1/, 'pm_1')];
    if (known) {
      if (known.live !== live) throw notFound('PaymentMethod', token, 'payment_method');
      return known;
    }
    const test = testCard(token);
    if (!test) throw notFound('PaymentMethod', token, 'payment_method');
    if (live)
      throw invalid(
        `No such PaymentMethod: '${token}'; it's a test mode token, but a live mode key was used to make this request.`,
        'payment_method',
        'resource_missing'
      );
    return saveMethod(false, {
      card: testCardFacts(test, new Date(clock.now()).getFullYear()),
      outcome: test.outcome
    });
  }
  const card = obj(data, 'card');
  const number = str(card, 'number')?.replace(/\s/g, '');
  const cardToken = str(card, 'token');
  if (cardToken) return methodFor(ctx, cardToken);
  if (!number) return undefined;
  if (isForbiddenNumber(number)) throw invalid(REAL_CARD_WARNING, 'card[number]', 'real_card_refused');
  const billing = obj(data, 'billing_details');
  const owner = { name: str(billing, 'name'), email: str(billing, 'email') };
  const expMonth = Number(str(card, 'exp_month'));
  const expYear = Number(str(card, 'exp_year'));
  const test = testCard(number);
  if (test) {
    if (live)
      throw cardError({
        code: 'card_declined',
        decline_code: 'live_mode_test_card',
        doc_url: 'https://docs.stripe.com/error-codes/card-declined',
        message: 'Your card was declined. Your request was in live mode, but used a known test card.',
        type: 'card_error'
      });
    return saveMethod(false, {
      ...owner,
      card: { ...testCardFacts(test, expYear || 2030), expMonth: expMonth || 12, expYear: fullYear(expYear) },
      outcome: test.outcome
    });
  }
  const own = findCard({ pan: number, expMonth, expYear, cvc: str(card, 'cvc') ?? '' });
  if (!own)
    throw cardError({
      code: 'incorrect_number',
      doc_url: 'https://docs.stripe.com/error-codes/incorrect-number',
      message: 'Your card number is incorrect.',
      param: 'number',
      type: 'card_error'
    });
  const source = { cardId: own.id };
  const facts: CardFacts = sourceFacts(source, expYear);
  return saveMethod(live, { ...owner, card: facts, ...(live ? { source } : { outcome: 'ok' as const }) });
}
const fullYear = (year: number): number => (!year ? 2030 : year < 100 ? 2000 + year : year);

const requireCharges = (ctx: Context): void => {
  const merchant = getMerchant();
  if (ctx.live && (merchant?.status !== 'active' || merchant.hold?.charges))
    throw invalid(
      'Your account cannot currently make live charges. If you are a customer trying to make a purchase, please contact the owner of this site. Your transaction has not been processed.',
      undefined,
      'charge_not_allowed'
    );
};

const save = (payment: Payment): Payment => {
  flows.set((s) => {
    const index = s.payments.findIndex((p) => p.id === payment.id);
    if (index >= 0) s.payments[index] = payment;
    else s.payments.unshift(payment);
  });
  return payment;
};

/** Charges an intent. Declines come back as Stripe's card errors, with the intent inside. */
function confirm(ctx: Context, payment: Payment, method: Method | undefined, params: Params): Payment {
  requireCharges(ctx);
  if (!method)
    throw invalid(
      "You cannot confirm this PaymentIntent because it's missing a payment method. You can either update the PaymentIntent with a payment method and then confirm it again, or confirm it again directly with a payment method or ConfirmationToken.",
      undefined,
      'payment_intent_unexpected_state'
    );
  const customer = payment.customerId ? flows.get().customers[payment.customerId] : undefined;
  const input = {
    live: ctx.live,
    amountCents: payment.amountCents,
    description: payment.description,
    name: method.name || customer?.name || payment.name,
    email: str(params, 'receipt_email') || payment.email || method.email || customer?.email || '',
    customerId: payment.customerId,
    methodId: method.id,
    card: method.card,
    source: method.source,
    outcome: method.outcome,
    metadata: payment.metadata,
    invoiceId: payment.invoiceId,
    futureUsage: payment.futureUsage,
    captureMethod: payment.captureMethod
  };
  if (payment.invoiceId) {
    const paid = payInvoice(payment.invoiceId, { ...input, existing: payment })?.payment;
    if (paid?.failure) throw cardError({ ...paymentError(paid), payment_intent: apiIntent(paid) });
    if (paid) return paid;
  }
  const done = takePayment(input, payment);
  if (done.status === 'failed' || done.status === 'blocked')
    throw cardError({ ...paymentError(done), payment_intent: apiIntent(done) });
  if (payment.futureUsage && payment.customerId) attachMethod(method.id, payment.customerId);
  if (method.source && done.email) sendReceipt(done);
  return done;
}

export const paymentIntents: Handler = (ctx, id, action) => {
  const { params, live, method, key } = ctx;
  if (!id || id === 'search') {
    if (key.kind === 'publishable') throw publishableOnly();
    if (method === 'GET') {
      const customer = str(params, 'customer');
      return page(
        flows.get().payments.filter((p) => !customer || p.customerId === customer),
        params,
        live,
        '/v1/payment_intents',
        apiIntent,
        (p) => p.at
      );
    }
    const amount = cents(str(params, 'amount'), 'amount', 50);
    if (amount === undefined) throw missingParam('amount');
    const currency = str(params, 'currency');
    if (!currency) throw missingParam('currency');
    if (currency.toLowerCase() !== 'usd') throw invalid(`Invalid currency: ${currency}`, 'currency');
    const customerId = customerIn(ctx, str(params, 'customer'));
    const wanted = methodFor(ctx, str(params, 'payment_method'), obj(params, 'payment_method_data'));
    const payment = newPayment(
      {
        live,
        amountCents: amount,
        description: str(params, 'description') ?? '',
        email: str(params, 'receipt_email') ?? '',
        customerId,
        methodId: wanted?.id,
        card: wanted?.card,
        metadata: metadataOf(params),
        futureUsage: !!str(params, 'setup_future_usage'),
        captureMethod: str(params, 'capture_method') === 'manual' ? 'manual' : undefined
      },
      wanted ? 'requires_confirmation' : 'incomplete'
    );
    save(payment);
    emitEvent(live, 'payment_intent.created', apiIntent(payment), payment.at, { requestId: ctx.requestId });
    return apiIntent(bool(params, 'confirm') ? confirm(ctx, payment, wanted, params) : payment);
  }
  const payment = paymentOf(id);
  if (!payment || payment.live !== live) throw notFound('payment_intent', id, 'intent');
  if (key.kind === 'publishable' && str(params, 'client_secret') !== clientSecret(payment.id))
    throw invalid(
      'The client_secret provided does not match the client_secret associated with this PaymentIntent.',
      'client_secret',
      'payment_intent_invalid_parameter'
    );
  if (method === 'GET') return apiIntent(payment);
  if (action === 'confirm') {
    if (['succeeded', 'canceled', 'requires_capture'].includes(payment.status))
      throw invalid(
        `You cannot confirm this PaymentIntent because it has already ${payment.status === 'canceled' ? 'been canceled' : 'succeeded after being previously confirmed'}.`,
        undefined,
        'payment_intent_unexpected_state'
      );
    const wanted =
      methodFor(ctx, str(params, 'payment_method'), obj(params, 'payment_method_data')) ??
      (payment.methodId ? flows.get().methods[payment.methodId] : undefined);
    return apiIntent(confirm(ctx, payment, wanted, params));
  }
  if (action === 'capture') {
    const done = capturePayment(id);
    if (!done)
      throw invalid(
        `This PaymentIntent could not be captured because it has a status of ${String(apiIntent(payment).status)}. Only a PaymentIntent with one of the following statuses may be captured: requires_capture.`,
        undefined,
        'payment_intent_unexpected_state'
      );
    return apiIntent(done);
  }
  if (action === 'cancel') {
    const done = cancelPayment(id);
    if (!done)
      throw invalid(
        `You cannot cancel this PaymentIntent because it has a status of ${payment.status}.`,
        undefined,
        'payment_intent_unexpected_state'
      );
    return apiIntent(done);
  }
  const wanted = methodFor(ctx, str(params, 'payment_method'));
  return apiIntent(
    save({
      ...payment,
      amountCents: cents(str(params, 'amount'), 'amount', 50) ?? payment.amountCents,
      description: str(params, 'description') ?? payment.description,
      customerId: customerIn(ctx, str(params, 'customer')) ?? payment.customerId,
      methodId: wanted?.id ?? payment.methodId,
      card: wanted?.card ?? payment.card,
      status: wanted && payment.status === 'incomplete' ? 'requires_confirmation' : payment.status,
      metadata: metadataOf(params, payment.metadata)
    })
  );
};

export const publishableOnly = () =>
  invalid(
    'This API call cannot be made with a publishable API key. Please use a secret API key. You can find a list of your API keys at https://dashboard.stripe.com/account/apikeys.',
    undefined,
    'secret_key_required',
    403
  );

export const charges: Handler = (ctx, id) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET')
      return page(
        flows
          .get()
          .payments.filter((p) => p.chargeId)
          .map((p) => ({ ...p, intentId: p.id, id: p.chargeId! })),
        params,
        live,
        '/v1/charges',
        ({ intentId, ...p }) => apiCharge({ ...p, id: intentId }),
        (p) => p.at
      );
    requireCharges(ctx);
    const amount = cents(str(params, 'amount'), 'amount', 50);
    if (amount === undefined) throw missingParam('amount');
    const customerId = customerIn(ctx, str(params, 'customer'));
    const token = str(params, 'source') ?? flows.get().customers[customerId ?? '']?.methodId;
    if (!token) throw missingParam('source');
    const payment = newPayment(
      {
        live,
        amountCents: amount,
        description: str(params, 'description') ?? '',
        customerId,
        metadata: metadataOf(params)
      },
      'incomplete'
    );
    save(payment);
    return apiCharge(confirm(ctx, payment, methodFor(ctx, token), params));
  }
  const payment = paymentOf(id);
  if (!payment?.chargeId || payment.live !== live) throw notFound('charge', id);
  return apiCharge(payment);
};

export const refunds: Handler = ({ params, live, method }, id) => {
  const { refunds: all } = flows.get();
  if (id) {
    const refund = all.find((r) => r.id === id && r.live === live);
    if (!refund) throw notFound('refund', id);
    return apiRefund(refund);
  }
  if (method === 'GET') {
    const target = str(params, 'payment_intent') ?? str(params, 'charge');
    const of = target ? paymentOf(target)?.id : undefined;
    return page(
      all.filter((r) => !target || r.paymentId === of),
      params,
      live,
      '/v1/refunds',
      apiRefund,
      (r) => r.at
    );
  }
  const target = str(params, 'payment_intent') ?? str(params, 'charge');
  if (!target)
    throw invalid(
      'One of the following params should be provided for this request: payment_intent or charge.'
    );
  if (paymentOf(target)?.live !== live)
    throw notFound(target.startsWith('ch_') ? 'charge' : 'payment_intent', target);
  const reason = str(params, 'reason');
  if (reason && !['duplicate', 'fraudulent', 'requested_by_customer'].includes(reason))
    throw invalid('Invalid reason: must be one of duplicate, fraudulent, or requested_by_customer', 'reason');
  const result = refundPayment(
    target,
    cents(str(params, 'amount'), 'amount', 1),
    reason as 'duplicate' | 'fraudulent' | 'requested_by_customer' | undefined
  );
  if (!result.ok) throw invalid(result.message, undefined, result.code);
  return apiRefund(result.refund);
};

export const paymentMethods: Handler = (ctx, id, action) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const customer = str(params, 'customer');
      return page(
        Object.values(flows.get().methods)
          .filter((m) => (customer ? m.customerId === customer : true))
          .sort((a, b) => b.createdAt - a.createdAt),
        params,
        live,
        '/v1/payment_methods',
        apiMethod
      );
    }
    const made = methodFor(ctx, undefined, params);
    if (!made) throw missingParam('card');
    return apiMethod(made);
  }
  if (id.startsWith('pm_card') && action === 'attach') id = methodFor(ctx, id)!.id;
  const found = flows.get().methods[id];
  if (!found || found.live !== live) throw notFound('PaymentMethod', id, 'payment_method');
  if (action === 'attach') {
    const customer = customerIn(ctx, str(params, 'customer'));
    if (!customer) throw missingParam('customer');
    return apiMethod(attachMethod(id, customer)!);
  }
  if (action === 'detach') {
    flows.set((s) => {
      s.methods[id].customerId = undefined;
      for (const c of Object.values(s.customers)) if (c.methodId === id) c.methodId = undefined;
    });
  }
  return apiMethod(flows.get().methods[id]);
};

export const tokens: Handler = (ctx) => {
  const made = methodFor(ctx, undefined, { card: obj(ctx.params, 'card') });
  if (!made) throw missingParam('card');
  return {
    id: made.id.replace('pm_1', 'tok_1'),
    object: 'token',
    card: apiMethod(made).card,
    created: Math.floor(made.createdAt / 1000),
    livemode: ctx.live,
    type: 'card',
    used: false
  };
};

export const balanceTransactions: Handler = ({ params, live }, id) => {
  const { ledger } = flows.get();
  if (id) {
    const entry = ledger.find((e) => e.id === id && e.live === live);
    if (!entry) throw notFound('balance_transaction', id);
    return apiBalanceTxn(entry);
  }
  return page(ledger, params, live, '/v1/balance_transactions', apiBalanceTxn, (e) => e.at);
};
