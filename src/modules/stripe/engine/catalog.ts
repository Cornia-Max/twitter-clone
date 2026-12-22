import { clock } from '@/kernel/clock';
import { apiCoupon, apiLink, apiMeter, apiPrice, apiProduct } from './api-objects';
import { emitEvent } from './events';
import { slugId, stripeId } from './ids';
import { stripe } from './state';
import type { Cents, Id } from '@/contracts/common';
import type { Coupon, LineItem, Link, Meter, Price, Product } from './types';

export interface PriceInput {
  amountCents: Cents;
  interval?: Price['interval'];
  intervalCount?: number;
  nickname?: string;
  lookupKey?: string;
  trialDays?: number;
  meterId?: Id;
  amountDecimal?: string;
  metadata?: Record<string, string>;
}

export function createProduct(
  live: boolean,
  input: Partial<Omit<Product, 'live' | 'createdAt'>> & { name: string },
  price?: PriceInput
): Product {
  const now = clock.now();
  const product: Product = {
    description: '',
    active: true,
    metadata: {},
    ...input,
    id: input.id || stripeId('prod_'),
    live,
    createdAt: now,
    updatedAt: now
  };
  stripe.set((s) => void (s.products[product.id] = product));
  emitEvent(live, 'product.created', apiProduct(product));
  if (price) {
    const made = createPrice(live, product.id, price);
    updateProduct(product.id, { defaultPriceId: made.id }, true);
  }
  return stripe.get().products[product.id];
}

export function updateProduct(id: Id, patch: Partial<Omit<Product, 'id' | 'live'>>, quiet = false): void {
  const before = stripe.get().products[id];
  if (!before) return;
  stripe.set((s) => void Object.assign(s.products[id], patch, { updatedAt: clock.now() }));
  if (!quiet) emitEvent(before.live, 'product.updated', apiProduct(stripe.get().products[id]));
}

/** The same product with its prices for real customers. Everything gets new ids, as at Stripe. */
export function copyToLive(id: Id): Product | undefined {
  const { products, prices } = stripe.get();
  const product = products[id];
  if (!product || product.live) return undefined;
  const { name, description, imageUrl, metadata, defaultPriceId } = product;
  const copy = createProduct(true, { name, description, imageUrl, metadata });
  const mine = Object.values(prices).filter((p) => p.productId === id && p.active);
  for (const { id: old, live: _, productId: __, active: ___, createdAt: ____, meterId, ...rest } of mine) {
    if (meterId) continue;
    const price = createPrice(true, copy.id, rest);
    if (old === defaultPriceId) updateProduct(copy.id, { defaultPriceId: price.id }, true);
  }
  return stripe.get().products[copy.id];
}

/** Products with prices can only be archived, as in the real API. */
export function deleteProduct(id: Id): boolean {
  const product = stripe.get().products[id];
  if (!product || Object.values(stripe.get().prices).some((p) => p.productId === id)) return false;
  stripe.set((s) => void delete s.products[id]);
  emitEvent(product.live, 'product.deleted', apiProduct(product));
  return true;
}

export function createPrice(live: boolean, productId: Id, input: PriceInput): Price {
  const price: Price = {
    interval: 'one_time',
    intervalCount: 1,
    metadata: {},
    ...input,
    id: stripeId('price_1'),
    live,
    productId,
    active: true,
    createdAt: clock.now()
  };
  stripe.set((s) => {
    s.prices[price.id] = price;
    const product = s.products[productId];
    if (product) product.updatedAt = price.createdAt;
  });
  emitEvent(live, 'price.created', apiPrice(price));
  return price;
}

export function updatePrice(
  id: Id,
  patch: Partial<Pick<Price, 'active' | 'nickname' | 'lookupKey' | 'metadata'>>
): void {
  if (!stripe.get().prices[id]) return;
  stripe.set((s) => void Object.assign(s.prices[id], patch));
  emitEvent(stripe.get().prices[id].live, 'price.updated', apiPrice(stripe.get().prices[id]));
}

export function createLink(
  live: boolean,
  items: LineItem[],
  options: Partial<Omit<Link, 'id' | 'slug' | 'items' | 'live'>> = {}
): Link {
  const link: Link = {
    active: true,
    allowPromotionCodes: false,
    collectPhone: false,
    collectAddress: false,
    adjustableQuantity: false,
    submitType: 'auto',
    metadata: {},
    ...options,
    id: stripeId('plink_1'),
    slug: slugId(),
    live,
    items,
    createdAt: clock.now(),
    views: 0,
    uses: 0
  };
  stripe.set((s) => void (s.links[link.id] = link));
  emitEvent(live, 'payment_link.created', apiLink(link));
  return link;
}

export function updateLink(id: Id, patch: Partial<Omit<Link, 'id' | 'slug' | 'live'>>): void {
  if (!stripe.get().links[id]) return;
  stripe.set((s) => void Object.assign(s.links[id], patch));
  const link = stripe.get().links[id];
  emitEvent(link.live, 'payment_link.updated', apiLink(link));
}

export function createCoupon(
  live: boolean,
  input: Omit<Coupon, 'id' | 'live' | 'createdAt' | 'timesRedeemed' | 'valid' | 'codeId'> & { id?: string }
): Coupon {
  const coupon: Coupon = {
    ...input,
    id: input.id || stripeId('coupon').slice(6),
    codeId: input.code ? stripeId('promo_1') : undefined,
    live,
    createdAt: clock.now(),
    timesRedeemed: 0,
    valid: true
  };
  stripe.set((s) => void (s.coupons[coupon.id] = coupon));
  emitEvent(live, 'coupon.created', apiCoupon(coupon));
  return coupon;
}

export function removeCoupon(id: Id): void {
  const coupon = stripe.get().coupons[id];
  if (!coupon) return;
  stripe.set((s) => void delete s.coupons[id]);
  emitEvent(coupon.live, 'coupon.deleted', apiCoupon(coupon));
}

export const discountOf = (coupon: Coupon | undefined, amountCents: Cents): Cents =>
  !coupon?.valid
    ? 0
    : Math.min(amountCents, coupon.amountOff ?? Math.round((amountCents * (coupon.percentOff ?? 0)) / 100));

export const couponByCode = (code: string, live: boolean): Coupon | undefined =>
  Object.values(stripe.get().coupons).find(
    (c) => c.live === live && c.valid && c.code?.toUpperCase() === code.trim().toUpperCase()
  );

export function redeem(couponId: Id | undefined): void {
  if (!couponId) return;
  stripe.set((s) => {
    const coupon = s.coupons[couponId];
    if (!coupon) return;
    coupon.timesRedeemed++;
    if (coupon.maxRedemptions && coupon.timesRedeemed >= coupon.maxRedemptions) coupon.valid = false;
  });
}

export function createMeter(live: boolean, name: string, eventName: string): Meter {
  const meter: Meter = {
    id: stripeId(live ? 'mtr_' : 'mtr_test_'),
    live,
    name,
    eventName,
    createdAt: clock.now(),
    active: true,
    usage: {}
  };
  stripe.set((s) => void (s.meters[meter.id] = meter));
  emitEvent(live, 'billing.meter.created', apiMeter(meter));
  return meter;
}

const monthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);
export const usageOf = (meter: Meter, customerId: Id, at = clock.now()): number =>
  meter.usage[`${customerId}:${monthOf(at)}`] ?? 0;

export function recordUsage(meterId: Id, customerId: Id, units: number, at = clock.now()): void {
  stripe.set((s) => {
    const meter = s.meters[meterId];
    if (!meter) return;
    const key = `${customerId}:${monthOf(at)}`;
    meter.usage[key] = (meter.usage[key] ?? 0) + units;
    const keys = Object.keys(meter.usage);
    if (keys.length > 3000) for (const old of keys.slice(0, keys.length - 2500)) delete meter.usage[old];
  });
}
