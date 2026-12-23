import { bus } from '@/kernel/bus';
import { clock, DAY, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp, rng } from '@/kernel/rng';
import { schedule } from '@/kernel/scheduler';
import { currentAccount } from '@/world/accounts';
import { charge, refund, resolveSource } from '@/world/money';
import { goToTheDoor } from './door';
import { mailOrdered, tellDelivered, tellOut, tellShipped } from './messages';
import { optionText, productById } from './products';
import { expected, freeOption, nextEvent, parcelStatus, planParcel, timeline } from './shipping';
import { amazon } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Quote } from './quote';
import type { Address, Order, OrderLine, Parcel } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The next thing that happens to a parcel is due. */
    'shopping.parcel': { orderId: Id; parcelId: Id };
  }
}

declare module '@/kernel/bus' {
  interface WorldEvents {
    'order.placed': Order;
    /** Something went back: whoever keeps a list of the player's things should cross it out. */
    'order.returned': {
      orderId: Id;
      at: Ms;
      items: { title: string; category: string; quantity: number; gpuSkuId?: string }[];
    };
    /** Somebody took a parcel from the player's door. Only a camera there sees it. */
    'order.stolen': { orderId: Id; at: Ms };
  }
}

export type StoredOrder = Order & { accountId: Id; token: string };

export const orderById = (id: Id): StoredOrder | undefined => amazon.get().orders.find((o) => o.id === id);

export const changeOrder = (id: Id, change: (order: StoredOrder) => void): void =>
  amazon.set((s) => {
    const order = s.orders.find((o) => o.id === id);
    if (order) change(order);
  });

/** '113-4829315-7726041' */
function orderNumber(token: string): Id {
  const r = rng(`order:${token}`);
  const digits = (count: number): string => Array.from({ length: count }, () => r.int(0, 9)).join('');
  return `${r.pick(['111', '112', '113', '114'])}-${digits(7)}-${digits(7)}`;
}

export type PlaceResult = { ok: true; order: StoredOrder } | { ok: false; message: string };

const cardText = (source: PaySource): string => {
  const { card, account } = resolveSource(source);
  if (card)
    return `${card.network === 'amex' ? 'American Express' : card.network === 'visa' ? 'Visa' : 'Mastercard'} ending in ${card.last4}`;
  return account ? `${account.name} ending in ${account.number.slice(-4)}` : 'Payment method';
};

/** Orders and pays. `token` stands for one visit to the checkout: pressing twice gives the same order again. */
export function placeOrder(input: {
  token: string;
  quote: Quote;
  address: Address;
  source: PaySource | null;
  useGiftBalance?: boolean;
  po?: string;
  gift?: boolean;
}): PlaceResult {
  const { token, quote, address, source } = input;
  const existing = amazon.get().orders.find((order) => order.token === token);
  if (existing) return { ok: true, order: existing };
  const account = currentAccount('amazon');
  if (!account) return { ok: false, message: 'Sign in to place your order.' };
  if (account.restriction && account.restriction.kind !== 'limited')
    return { ok: false, message: 'Your account is on hold. You can’t place orders right now.' };
  const lines = quote.parcels.flatMap((parcel) => parcel.lines);
  if (!lines.length) return { ok: false, message: 'Your cart is empty.' };
  const short = lines.find((line) => line.short !== undefined);
  if (short)
    return {
      ok: false,
      message: short.short
        ? `Only ${short.short} left of “${short.product.title.slice(0, 50)}…”. Change the quantity to continue.`
        : `“${short.product.title.slice(0, 50)}…” is out of stock.`
    };

  const at = clock.now();
  const id = orderNumber(token);
  const giftCents = input.useGiftBalance ? Math.min(amazon.get().giftCents, quote.totalCents) : 0;
  const toCharge = quote.totalCents - giftCents;
  let txnId: Id | undefined;
  if (toCharge > 0) {
    if (!source) return { ok: false, message: 'Choose a payment method.' };
    const computers = lines.some(({ product }) => product.dept === 'Computers');
    const paid = charge({
      source,
      amountCents: toCharge,
      merchant: 'Amazon.com',
      memo: `Order ${id}`,
      category: computers ? 'hardware' : 'shopping',
      ref: `order:${id}`
    });
    if (!paid.ok) return { ok: false, message: paid.message };
    txnId = paid.txn.id;
  }

  const orderLines = lines.map(({ line, product, unitCents }): OrderLine => ({
    productId: product.id,
    title: product.title,
    category: product.crumbs[product.crumbs.length - 1] ?? product.dept,
    choice: line.choice,
    ...(product.options && { optionText: optionText(product, line.choice) }),
    quantity: line.quantity,
    unitCents,
    seller: product.fulfilled ? 'Amazon.com' : product.seller,
    ...(product.skuId && { skuId: product.skuId }),
    gone: 0
  }));
  let index = 0;
  const parcels = quote.parcels.map((parcel, i) =>
    planParcel({
      id: `${id}-${i + 1}`,
      lines: parcel.lines.map(() => index++),
      at,
      option: parcel.chosen,
      address,
      products: parcel.lines.map(({ product }) => product)
    })
  );
  const business = amazon.get().business;
  const order: StoredOrder = {
    id,
    token,
    accountId: account.id,
    at,
    address,
    lines: orderLines,
    parcels,
    itemsCents: quote.itemsCents,
    shippingCents: quote.shippingCents,
    taxCents: quote.taxCents,
    importCents: quote.importCents,
    giftCents,
    chargedCents: toCharge,
    source: toCharge ? source : null,
    paidWith: toCharge && source ? cardText(source) : 'Amazon Gift Card balance',
    ...(txnId && { txnId }),
    refundedCents: 0,
    returns: [],
    ...(input.gift && { gift: true }),
    ...(business?.status === 'approved' && {
      business: { name: business.name, ...(input.po && { po: input.po }) }
    })
  };
  amazon.set((s) => {
    s.orders.unshift(order);
    if (giftCents) {
      s.giftCents -= giftCents;
      s.gifts.unshift({ at, text: `Applied to order ${id}`, cents: -giftCents, orderId: id });
    }
    const bought = new Set(lines.map(({ line }) => `${line.productId}/${line.choice.join()}`));
    s.cart = s.cart.filter((l) => l.saved || !bought.has(`${l.productId}/${l.choice.join()}`));
    s.checkout = null;
  });
  for (const parcel of parcels) follow(id, parcel, at);
  mailOrdered(order);
  bus.emit('order.placed', order);
  return { ok: true, order };
}

/** Wakes up when the parcel moves next. */
export function follow(orderId: Id, parcel: Parcel, after: Ms): void {
  const next = nextEvent(parcel, after);
  if (next)
    schedule(
      'shopping.parcel',
      { orderId, parcelId: parcel.id },
      { at: next.at, key: `parcel:${parcel.id}` }
    );
}

/** Tells the player what happened up to `at` and waits for the next step. */
export function advanceParcel(orderId: Id, parcelId: Id, at: Ms): void {
  const order = orderById(orderId);
  const parcel = order?.parcels.find((p) => p.id === parcelId);
  if (!order || !parcel || parcel.canceledAt || parcel.deliveredAt) return;
  const event = timeline(parcel).findLast((e) => e.at <= at && !e.delay);
  const first = (stage: string): boolean =>
    timeline(parcel).find((e) => e.stage === stage && !e.delay)?.at === event?.at;
  if (event?.stage === 'delivered') return deliver(order, parcel, event.at);
  if (event?.stage === 'out') tellOut(order, parcel, event.at);
  else if (event?.stage === 'shipped' && first('shipped')) tellShipped(order, parcel, event.at);
  follow(orderId, parcel, Math.max(at, event?.at ?? 0));
}

export const remaining = (order: Order, parcel: Parcel): { line: OrderLine; quantity: number }[] =>
  parcel.lines
    .map((i) => ({ line: order.lines[i], quantity: order.lines[i].quantity - order.lines[i].gone }))
    .filter(({ quantity }) => quantity > 0);

/** It is in the house and works: nobody took it from the door, and it was not crushed on the way. */
export const arrivedWell = ({ fate }: Parcel): boolean => fate !== 'stolen' && fate !== 'damaged';

function deliver(order: StoredOrder, parcel: Parcel, at: Ms): void {
  changeOrder(order.id, (o) => {
    const target = o.parcels.find((p) => p.id === parcel.id);
    if (target) target.deliveredAt = at;
  });
  const items = remaining(order, parcel);
  tellDelivered(order, parcel, at);
  goToTheDoor(order.id, parcel, at);
  if (items.length && arrivedWell(parcel))
    bus.emit('order.delivered', {
      orderId: order.parcels.length > 1 ? parcel.id : order.id,
      at,
      items: items.map(({ line, quantity }) => ({
        title: line.optionText ? `${line.title} (${line.optionText})` : line.title,
        category: line.category,
        quantity,
        priceCents: line.unitCents,
        ...(line.skuId && { gpuSkuId: line.skuId })
      }))
    });
}

/** Gives money back the way it came: the card first, what is left goes to the gift card balance. */
export function payBack(
  orderId: Id,
  cents: Cents,
  at: Ms,
  text: string,
  to: 'original' | 'balance' = 'original'
): Cents {
  const order = orderById(orderId);
  if (!order) return 0;
  const paid = order.chargedCents + order.giftCents;
  const amount = Math.round(clamp(cents, 0, paid - order.refundedCents));
  if (amount <= 0) return 0;
  const cardLeft = Math.max(0, order.chargedCents - order.refundedCents);
  const toCard = to === 'original' && order.txnId ? Math.min(amount, cardLeft) : 0;
  const reached = toCard > 0 && refund(order.txnId as Id, toCard) ? toCard : 0;
  const toBalance = amount - reached;
  amazon.set((s) => {
    const target = s.orders.find((o) => o.id === orderId);
    if (target) target.refundedCents += amount;
    if (toBalance > 0) {
      s.giftCents += toBalance;
      s.gifts.unshift({ at, text, cents: toBalance, orderId });
    }
  });
  return amount;
}

/** What one piece really cost, with its part of the tax. */
export const paidPerPiece = (order: Order, line: OrderLine): Cents =>
  Math.round(line.unitCents * (1 + (order.itemsCents ? order.taxCents / order.itemsCents : 0)));

export const canCancel = (parcel: Parcel, now: Ms = clock.now()): boolean =>
  !parcel.deliveredAt && parcelStatus(parcel, now).stage === 'ordered';

/** Until it has been packed, a parcel can be stopped and paid back in full. */
export function cancelParcel(orderId: Id, parcelId: Id): PlaceResult {
  const order = orderById(orderId);
  const parcel = order?.parcels.find((p) => p.id === parcelId);
  const at = clock.now();
  if (!order || !parcel) return { ok: false, message: 'We can’t find this order.' };
  if (!canCancel(parcel, at))
    return {
      ok: false,
      message: 'This item has already shipped, so it can’t be canceled. You can return it.'
    };
  const items = remaining(order, parcel);
  const cents = items.reduce((sum, { line, quantity }) => sum + paidPerPiece(order, line) * quantity, 0);
  const everything = order.parcels.every((p) => p.id === parcelId || p.canceledAt);
  changeOrder(orderId, (o) => {
    const target = o.parcels.find((p) => p.id === parcelId);
    if (target) target.canceledAt = at;
    for (const i of parcel.lines) o.lines[i].gone = o.lines[i].quantity;
  });
  payBack(orderId, everything ? Infinity : cents, at, `Canceled items from order ${orderId}`);
  return { ok: true, order: orderById(orderId) as StoredOrder };
}

/** Something keeps the vans off the road. Every parcel that has not arrived waits it out. */
export function delayParcels(reason: string, from: Ms, until: Ms, hazardId: Id): number {
  let hit = 0;
  for (const order of amazon.get().orders)
    for (const parcel of order.parcels) {
      if (parcel.deliveredAt || parcel.canceledAt || parcel.delays.some((d) => d.hazardId === hazardId))
        continue;
      const arrival = timeline(parcel).find((e) => e.stage === 'delivered')?.at;
      if (!arrival || arrival < from || order.at > until) continue;
      if (arrival > until + DAY) continue;
      const ms = Math.ceil(Math.max(DAY / 2, until - arrival) / DAY) * DAY;
      const at = Math.max(from, order.at + MINUTE);
      changeOrder(order.id, (o) => {
        o.parcels.find((p) => p.id === parcel.id)?.delays.push({ at, ms, reason, hazardId });
      });
      hit++;
      const changed = orderById(order.id)?.parcels.find((p) => p.id === parcel.id);
      if (changed) follow(order.id, changed, at);
    }
  return hit;
}

/** Sends the same thing again for free: something was lost, broken or sent back for an exchange. */
export function replace(
  orderId: Id,
  lineIndex: number,
  quantity: number,
  at: Ms = clock.now()
): StoredOrder | null {
  const original = orderById(orderId);
  const line = original?.lines[lineIndex];
  const product = line && productById(line.productId);
  if (!original || !line || !product) return null;
  const id = orderNumber(newId('replacement'));
  const parcel = planParcel({
    id: `${id}-1`,
    lines: [0],
    at,
    option: freeOption(at, original.address.countryCode, product),
    address: original.address,
    products: [product]
  });
  // A second loss in a row would only be cruel.
  delete parcel.fate;
  const order: StoredOrder = {
    id,
    token: id,
    accountId: original.accountId,
    at,
    address: original.address,
    lines: [{ ...line, quantity, unitCents: line.unitCents, gone: 0 }],
    parcels: [parcel],
    itemsCents: 0,
    shippingCents: 0,
    taxCents: 0,
    importCents: 0,
    giftCents: 0,
    chargedCents: 0,
    source: null,
    paidWith: 'Free replacement',
    refundedCents: 0,
    returns: [],
    replaces: orderId
  };
  amazon.set((s) => void s.orders.unshift(order));
  follow(id, parcel, at);
  return order;
}

/** When a lost parcel can be complained about, and what late ones say. */
export const lostSince = (parcel: Parcel): Ms | undefined =>
  parcel.fate === 'lost' ? expected(parcel)[1] + DAY : undefined;

/** A parcel that never came: money back, or the same things again. Works once. */
export function settleLost(orderId: Id, parcelId: Id, want: 'refund' | 'replacement'): boolean {
  const order = orderById(orderId);
  const parcel = order?.parcels.find((p) => p.id === parcelId);
  const at = clock.now();
  if (!order || !parcel || parcelStatus(parcel, at).stage !== 'lost') return false;
  const items = remaining(order, parcel);
  if (!items.length) return false;
  const cents = items.reduce((sum, { line, quantity }) => sum + paidPerPiece(order, line) * quantity, 0);
  const again = parcel.lines.map((i) => [i, order.lines[i].quantity - order.lines[i].gone] as const);
  changeOrder(orderId, (o) => {
    for (const i of parcel.lines) o.lines[i].gone = o.lines[i].quantity;
  });
  if (want === 'refund') payBack(orderId, cents, at, `Refund for order ${orderId}`);
  else for (const [i, quantity] of again) if (quantity > 0) replace(orderId, i, quantity, at);
  return true;
}
