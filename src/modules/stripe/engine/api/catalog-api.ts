import {
  apiCoupon,
  apiLink,
  apiMeter,
  apiPrice,
  apiProduct,
  apiPromotionCode,
  lineItems,
  listOf
} from '../api-objects';
import {
  createCoupon,
  createLink,
  createMeter,
  createPrice,
  createProduct,
  deleteProduct,
  recordUsage,
  removeCoupon,
  updateLink,
  updatePrice,
  updateProduct
} from '../catalog';
import { flows, pricesOf, stripe } from '../state';
import { stripeId } from '../ids';
import { clock } from '@/kernel/clock';
import { cents, invalid, missingParam, notFound } from './errors';
import { bool, metadataOf, obj, objects, str, strings } from './form';
import { page } from './page';
import type { Context, Handler } from './context';
import type { Params } from './form';
import type { PriceInput } from '../catalog';
import type { LineItem, Price } from '../types';

const INTERVALS = ['day', 'week', 'month', 'year'] as const;

const newest = <T extends { createdAt: number }>(table: Record<string, T>): T[] =>
  Object.values(table).sort((a, b) => b.createdAt - a.createdAt);

/** Amount and rhythm of a price, wherever the request puts them. */
export function priceInput(params: Params, at = ''): PriceInput {
  const currency = str(params, 'currency');
  if (!currency) throw missingParam(`${at}currency`);
  if (currency.toLowerCase() !== 'usd')
    throw invalid(`Invalid currency: ${currency}. This account can only charge in usd.`, `${at}currency`);
  const decimal = str(params, 'unit_amount_decimal');
  if (decimal && !/^\d+(\.\d{1,12})?$/.test(decimal))
    throw invalid(`Invalid decimal: ${decimal}`, `${at}unit_amount_decimal`);
  const amount =
    cents(str(params, 'unit_amount'), `${at}unit_amount`) ??
    (decimal ? Math.round(Number(decimal)) : undefined);
  if (amount === undefined) throw missingParam(`${at}unit_amount`);
  const recurring = obj(params, 'recurring');
  const interval = str(recurring, 'interval');
  if (interval && !INTERVALS.includes(interval as (typeof INTERVALS)[number]))
    throw invalid(
      `Invalid recurring[interval]: must be one of day, month, week, or year`,
      `${at}recurring[interval]`
    );
  const metered = str(recurring, 'usage_type') === 'metered' || !!str(recurring, 'meter');
  return {
    amountCents: amount,
    amountDecimal: decimal,
    interval: !interval ? 'one_time' : metered ? 'metered' : (interval as Price['interval']),
    intervalCount: cents(str(recurring, 'interval_count'), `${at}recurring[interval_count]`, 1) ?? 1,
    trialDays: cents(str(recurring, 'trial_period_days'), `${at}recurring[trial_period_days]`),
    meterId: str(recurring, 'meter'),
    nickname: str(params, 'nickname'),
    lookupKey: str(params, 'lookup_key'),
    metadata: metadataOf(params)
  };
}

const priceOf = (ctx: Context, id: string, param: string): Price => {
  const price = stripe.get().prices[id];
  if (!price || price.live !== ctx.live) {
    if (price)
      throw invalid(
        `No such price: '${id}'; a similar object exists in ${price.live ? 'live' : 'test'} mode, but a ${ctx.live ? 'live' : 'test'} mode key was used to make this request.`,
        param,
        'resource_missing'
      );
    throw notFound('price', id, param);
  }
  return price;
};

/** A site that describes what it sells in its code does so for every buyer. It is still one product with one price. */
function inlineProduct(live: boolean, data: Params): string {
  const name = str(data, 'name') ?? 'Product';
  const description = str(data, 'description') ?? '';
  const known = Object.values(stripe.get().products).find(
    (p) => p.live === live && p.active && p.name === name && p.description === description
  );
  return (known ?? createProduct(live, { name, description })).id;
}

function inlinePrice(live: boolean, productId: string, input: PriceInput): string {
  const { interval = 'one_time', intervalCount = 1, amountCents, amountDecimal } = input;
  const known = pricesOf(productId).find(
    (p) =>
      p.amountCents === amountCents &&
      p.interval === interval &&
      p.intervalCount === intervalCount &&
      p.amountDecimal === amountDecimal
  );
  return (known ?? createPrice(live, productId, input)).id;
}

/** `line_items` of sessions, links and subscriptions, creating inline prices on the way. */
export function readItems(ctx: Context, key: string): LineItem[] {
  return objects(ctx.params, key).map((item, i) => {
    const at = `${key}[${i}]`;
    const quantity = cents(str(item, 'quantity'), `${at}[quantity]`, 1) ?? 1;
    const id = str(item, 'price');
    if (id) {
      const price = priceOf(ctx, id, `${at}[price]`);
      if (!price.active)
        throw invalid(
          'The price specified is inactive. This field only accepts active prices.',
          `${at}[price]`
        );
      return { priceId: price.id, quantity };
    }
    const data = obj(item, 'price_data');
    if (!Object.keys(data).length) throw missingParam(`${at}[price]`);
    const given = str(data, 'product');
    if (given && !stripe.get().products[given])
      throw notFound('product', given, `${at}[price_data][product]`);
    const productId = given ?? inlineProduct(ctx.live, obj(data, 'product_data'));
    return { priceId: inlinePrice(ctx.live, productId, priceInput(data, `${at}[price_data]`)), quantity };
  });
}

export const products: Handler = (ctx, id) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const active = bool(params, 'active');
      const ids = strings(params, 'ids');
      return page(
        newest(stripe.get().products).filter(
          (p) => (active === undefined || p.active === active) && (!ids.length || ids.includes(p.id))
        ),
        params,
        live,
        '/v1/products',
        apiProduct,
        (p) => p.createdAt
      );
    }
    const name = str(params, 'name');
    if (!name) throw missingParam('name');
    const wanted = str(params, 'id');
    if (wanted && stripe.get().products[wanted])
      throw invalid('Product already exists.', 'id', 'resource_already_exists');
    const price = obj(params, 'default_price_data');
    return apiProduct(
      createProduct(
        live,
        {
          id: wanted,
          name: name.slice(0, 250),
          description: str(params, 'description') ?? '',
          active: bool(params, 'active') ?? true,
          imageUrl: strings(params, 'images')[0],
          statementDescriptor: str(params, 'statement_descriptor'),
          unitLabel: str(params, 'unit_label'),
          metadata: metadataOf(params)
        },
        Object.keys(price).length ? priceInput(price, 'default_price_data') : undefined
      )
    );
  }
  const product = stripe.get().products[id];
  if (!product || product.live !== live) throw notFound('product', id);
  if (method === 'DELETE') {
    if (!deleteProduct(id))
      throw invalid('This product cannot be deleted because it has one or more user-created prices.');
    return { id, object: 'product', deleted: true };
  }
  if (method === 'POST')
    updateProduct(id, {
      name: str(params, 'name') ?? product.name,
      description: str(params, 'description') ?? product.description,
      active: bool(params, 'active') ?? product.active,
      imageUrl: strings(params, 'images')[0] ?? product.imageUrl,
      defaultPriceId: str(params, 'default_price') ?? product.defaultPriceId,
      metadata: metadataOf(params, product.metadata)
    });
  return apiProduct(stripe.get().products[id]);
};

export const prices: Handler = (ctx, id) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const active = bool(params, 'active');
      const product = str(params, 'product');
      const type = str(params, 'type');
      const keys = strings(params, 'lookup_keys');
      return page(
        newest(stripe.get().prices).filter(
          (p) =>
            (active === undefined || p.active === active) &&
            (!product || p.productId === product) &&
            (!type || (type === 'one_time') === (p.interval === 'one_time')) &&
            (!keys.length || keys.includes(p.lookupKey ?? ''))
        ),
        params,
        live,
        '/v1/prices',
        apiPrice,
        (p) => p.createdAt
      );
    }
    const input = priceInput(params);
    const productData = obj(params, 'product_data');
    const productId =
      str(params, 'product') ??
      (str(productData, 'name') ? createProduct(live, { name: str(productData, 'name')! }).id : undefined);
    if (!productId) throw missingParam('product');
    if (stripe.get().products[productId]?.live !== live) throw notFound('product', productId, 'product');
    return apiPrice(createPrice(live, productId, input));
  }
  const price = priceOf(ctx, id, 'id');
  if (method === 'POST') {
    if (params.unit_amount !== undefined)
      throw invalid('Received unknown parameter: unit_amount', 'unit_amount', 'parameter_unknown');
    updatePrice(id, {
      active: bool(params, 'active') ?? price.active,
      nickname: str(params, 'nickname') ?? price.nickname,
      lookupKey: str(params, 'lookup_key') ?? price.lookupKey,
      metadata: metadataOf(params, price.metadata)
    });
  }
  return apiPrice(stripe.get().prices[id]);
};

export const paymentLinks: Handler = (ctx, id, action) => {
  const { params, live, method } = ctx;
  if (!id) {
    if (method === 'GET') {
      const active = bool(params, 'active');
      return page(
        newest(stripe.get().links).filter((l) => active === undefined || l.active === active),
        params,
        live,
        '/v1/payment_links',
        apiLink,
        (l) => l.createdAt
      );
    }
    const items = readItems(ctx, 'line_items');
    if (!items.length) throw missingParam('line_items');
    const completion = obj(params, 'after_completion');
    return apiLink(
      createLink(live, items, {
        allowPromotionCodes: bool(params, 'allow_promotion_codes') ?? false,
        collectPhone: bool(obj(params, 'phone_number_collection'), 'enabled') ?? false,
        redirectUrl: str(obj(completion, 'redirect'), 'url'),
        confirmation: str(obj(completion, 'hosted_confirmation'), 'custom_message'),
        metadata: metadataOf(params)
      })
    );
  }
  const link = stripe.get().links[id];
  if (!link || link.live !== live) throw notFound('payment_link', id);
  if (action === 'line_items') return listOf(lineItems(id, link.items), `/v1/payment_links/${id}/line_items`);
  if (method === 'POST')
    updateLink(id, {
      active: bool(params, 'active') ?? link.active,
      allowPromotionCodes: bool(params, 'allow_promotion_codes') ?? link.allowPromotionCodes,
      metadata: metadataOf(params, link.metadata)
    });
  return apiLink(stripe.get().links[id]);
};

export const coupons: Handler = ({ params, live, method }, id) => {
  if (!id) {
    if (method === 'GET')
      return page(newest(stripe.get().coupons), params, live, '/v1/coupons', apiCoupon, (c) => c.createdAt);
    const percent = str(params, 'percent_off');
    const amount = cents(str(params, 'amount_off'), 'amount_off', 1);
    if (!percent && !amount) throw missingParam('percent_off');
    if (percent && !(Number(percent) > 0 && Number(percent) <= 100))
      throw invalid('Invalid percent_off: must be between 0 and 100', 'percent_off');
    const duration = str(params, 'duration') ?? 'once';
    if (duration !== 'once' && duration !== 'forever' && duration !== 'repeating')
      throw invalid('Invalid duration: must be one of forever, once, or repeating', 'duration');
    const wanted = str(params, 'id');
    if (wanted && stripe.get().coupons[wanted])
      throw invalid('Coupon already exists.', 'id', 'resource_already_exists');
    return apiCoupon(
      createCoupon(live, {
        id: wanted,
        name: str(params, 'name') ?? '',
        percentOff: percent ? Number(percent) : undefined,
        amountOff: amount,
        duration,
        months: cents(str(params, 'duration_in_months'), 'duration_in_months', 1),
        maxRedemptions: cents(str(params, 'max_redemptions'), 'max_redemptions', 1)
      })
    );
  }
  const coupon = stripe.get().coupons[id];
  if (!coupon || coupon.live !== live) throw notFound('coupon', id);
  if (method === 'DELETE') {
    removeCoupon(id);
    return { id, object: 'coupon', deleted: true };
  }
  return apiCoupon(coupon);
};

export const promotionCodes: Handler = ({ params, live, method }, id) => {
  const all = newest(stripe.get().coupons).filter((c) => c.code);
  if (id) {
    const found = all.find((c) => c.codeId === id && c.live === live);
    if (!found) throw notFound('promotion_code', id);
    return apiPromotionCode(found);
  }
  if (method === 'GET') {
    const code = str(params, 'code');
    return page(
      all.filter((c) => !code || c.code?.toUpperCase() === code.toUpperCase()),
      params,
      live,
      '/v1/promotion_codes',
      apiPromotionCode
    );
  }
  const couponId = str(params, 'coupon') ?? str(obj(params, 'promotion'), 'coupon');
  if (!couponId) throw missingParam('promotion[coupon]');
  if (stripe.get().coupons[couponId]?.live !== live) throw notFound('coupon', couponId, 'promotion[coupon]');
  stripe.set((s) => {
    s.coupons[couponId].code =
      str(params, 'code')?.toUpperCase() ?? stripeId('coupon').slice(6).toUpperCase();
    s.coupons[couponId].codeId ??= stripeId('promo_1');
  });
  return apiPromotionCode(stripe.get().coupons[couponId]);
};

export const billing: Handler = ({ params, live, method, path }, kind, id) => {
  if (kind === 'meters') {
    if (id) {
      const meter = stripe.get().meters[id];
      if (!meter || meter.live !== live) throw notFound('billing.meter', id);
      return apiMeter(meter);
    }
    if (method === 'GET')
      return page(newest(stripe.get().meters), params, live, '/v1/billing/meters', apiMeter);
    const name = str(params, 'display_name');
    const event = str(params, 'event_name');
    if (!name) throw missingParam('display_name');
    if (!event) throw missingParam('event_name');
    if (Object.values(stripe.get().meters).some((m) => m.live === live && m.eventName === event && m.active))
      throw invalid(`An active meter with event name ${event} already exists.`, 'event_name');
    return apiMeter(createMeter(live, name, event));
  }
  if (kind === 'meter_events' && method === 'POST') {
    const event = str(params, 'event_name');
    if (!event) throw missingParam('event_name');
    const meter = Object.values(stripe.get().meters).find((m) => m.live === live && m.eventName === event);
    if (!meter) throw invalid(`No active meter found with event name ${event}.`, 'event_name', 'no_meter');
    const payload = obj(params, 'payload');
    const customer = str(payload, 'stripe_customer_id');
    if (!customer) throw missingParam('payload[stripe_customer_id]');
    if (flows.get().customers[customer]?.live !== live) throw notFound('customer', customer, 'payload');
    const value = Number(str(payload, 'value') ?? '1');
    if (!Number.isFinite(value) || value < 0) throw invalid('Invalid value in payload.', 'payload[value]');
    recordUsage(meter.id, customer, value);
    const now = Math.floor(clock.now() / 1000);
    return {
      object: 'billing.meter_event',
      created: now,
      event_name: event,
      identifier: str(params, 'identifier') ?? stripeId('evt_'),
      livemode: live,
      payload: { stripe_customer_id: customer, value: String(value) },
      timestamp: Number(str(params, 'timestamp') ?? now)
    };
  }
  throw invalid(`Unrecognized request URL (${method}: /v1/${path.join('/')}).`, undefined, undefined, 404);
};
