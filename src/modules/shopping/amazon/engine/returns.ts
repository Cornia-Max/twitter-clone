import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { businessDay, localDate } from '../../shared/zone';
import { mailRefunded, mailReturnStarted } from './messages';
import { arrivedWell, changeOrder, orderById, paidPerPiece, payBack, replace } from './orders';
import { productById } from './products';
import { hasWarehouses } from './shipping';
import type { Id, Ms } from '@/contracts/common';
import type { Order, OrderLine, Parcel, ReturnCase } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'shopping.return': { orderId: Id; returnId: Id; step: 'pickup' | 'done' };
  }
}

export const RETURN_REASONS = [
  'No longer needed',
  'Bought by mistake',
  'Better price available',
  'Product damaged, but shipping box OK',
  'Item arrived too late',
  'Missing or broken parts',
  'Product and shipping box both damaged',
  'Wrong item was sent',
  'Item defective or doesn’t work',
  'Inaccurate website description'
] as const;
/** The shop pays the way back when it is its fault. */
const OUR_FAULT = new Set<string>(RETURN_REASONS.slice(3));

/** 30 days; what was bought for the holidays until the end of January. */
export function returnableUntil(order: Order, parcel: Parcel): Ms | null {
  if (!parcel.deliveredAt) return null;
  const { month, year, hour } = localDate(order.at);
  const usual = parcel.deliveredAt + 30 * DAY;
  if (month < 11) return usual;
  const january = Date.UTC(year + 1, 0, 31, 23) - Date.UTC(year, month - 1, localDate(order.at).day, hour);
  return Math.max(usual, order.at + january);
}

export const parcelOfLine = (order: Order, line: number): Parcel | undefined =>
  order.parcels.find(({ lines }) => lines.includes(line));

export const leftOf = (line: OrderLine): number => line.quantity - line.gone;

export function returnState(
  order: Order,
  index: number,
  now: Ms = clock.now()
): { open: boolean; until: Ms | null } {
  const parcel = parcelOfLine(order, index);
  const until = parcel ? returnableUntil(order, parcel) : null;
  return { open: until !== null && now < until && leftOf(order.lines[index]) > 0, until };
}

export interface ReturnPlan {
  line: number;
  quantity: number;
  reason: string;
  comment?: string;
  want: ReturnCase['want'];
}

/** What comes back and what the way back costs. */
export function returnQuote(order: Order, plan: ReturnPlan): { refundCents: number; feeCents: number } {
  const line = order.lines[plan.line];
  const product = productById(line.productId);
  // From another country the customer pays the way back, unless the shop got it wrong.
  const wayBack = hasWarehouses(order.address.countryCode)
    ? product?.freight
      ? 14_900
      : 0
    : Math.round(1499 + (product?.kg ?? 1) * plan.quantity * 550);
  const feeCents = OUR_FAULT.has(plan.reason) ? 0 : wayBack;
  return { feeCents, refundCents: Math.max(0, paidPerPiece(order, line) * plan.quantity - feeCents) };
}

export function startReturn(orderId: Id, plan: ReturnPlan): ReturnCase | null {
  const order = orderById(orderId);
  if (!order || !returnState(order, plan.line).open || plan.quantity < 1) return null;
  const quantity = Math.min(plan.quantity, leftOf(order.lines[plan.line]));
  const at = clock.now();
  const abroad = !hasWarehouses(order.address.countryCode);
  const pickupAt = businessDay(at, localDate(at).hour < 15 ? 1 : 2, 13);
  const pallet = productById(order.lines[plan.line].productId)?.freight;
  const entry: ReturnCase = {
    id: newId('ret'),
    line: plan.line,
    quantity,
    reason: plan.reason,
    ...(plan.comment && { comment: plan.comment }),
    want: plan.want,
    startedAt: at,
    pickupAt,
    doneAt: pickupAt + (abroad ? 9 * DAY : pallet ? 8 * DAY : 3 * DAY) + 5 * HOUR,
    refundCents: plan.want === 'replacement' ? 0 : returnQuote(order, { ...plan, quantity }).refundCents,
    status: 'started'
  };
  changeOrder(orderId, (o) => {
    o.returns.unshift(entry);
    o.lines[plan.line].gone += quantity;
  });
  schedule(
    'shopping.return',
    { orderId, returnId: entry.id, step: 'pickup' },
    { at: pickupAt, key: `return:${entry.id}` }
  );
  if (plan.want === 'replacement') replace(orderId, plan.line, quantity, at);
  mailReturnStarted(order, entry);
  return entry;
}

/** Until the driver was there, it is only a plan. */
export function cancelReturn(orderId: Id, returnId: Id): boolean {
  const entry = orderById(orderId)?.returns.find((r) => r.id === returnId);
  if (!entry || entry.status !== 'started' || entry.want === 'replacement') return false;
  changeOrder(orderId, (o) => {
    const target = o.returns.find((r) => r.id === returnId);
    if (!target) return;
    target.status = 'canceled';
    o.lines[target.line].gone -= target.quantity;
  });
  return true;
}

export const listenForReturns = (): (() => void) =>
  onTask('shopping.return', ({ orderId, returnId, step }, { at }) => {
    const order = orderById(orderId);
    const entry = order?.returns.find((r) => r.id === returnId);
    if (!order || !entry || entry.status === 'canceled') return;
    const line = order.lines[entry.line];
    if (step === 'pickup' && entry.status === 'started') {
      changeOrder(orderId, (o) => {
        const target = o.returns.find((r) => r.id === returnId);
        if (target) target.status = 'picked_up';
      });
      const parcel = parcelOfLine(order, entry.line);
      if (parcel && arrivedWell(parcel))
        bus.emit('order.returned', {
          orderId,
          at,
          items: [
            {
              title: line.title,
              category: line.category,
              quantity: entry.quantity,
              ...(line.skuId && { gpuSkuId: line.skuId })
            }
          ]
        });
      schedule(
        'shopping.return',
        { orderId, returnId, step: 'done' },
        { at: entry.doneAt, key: `return:${returnId}` }
      );
    } else if (step === 'done' && entry.status === 'picked_up') {
      const exchange = entry.want === 'replacement';
      changeOrder(orderId, (o) => {
        const target = o.returns.find((r) => r.id === returnId);
        if (target) target.status = exchange ? 'replaced' : 'refunded';
      });
      if (exchange) return;
      const paid = payBack(
        orderId,
        entry.refundCents,
        at,
        `Refund for order ${orderId}`,
        entry.want === 'gift_balance' ? 'balance' : 'original'
      );
      mailRefunded(order, line.title, paid, at, entry.want === 'gift_balance');
    }
  });
