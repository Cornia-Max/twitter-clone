import { bus } from '@/kernel/bus';
import { HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { notify } from '@/world/comms';
import { record } from '@/world/journal';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { localText } from '../../shared/zone';
import { changeOrder, orderById, remaining } from './orders';
import { shortTitle } from './products';
import type { Id, Ms } from '@/contracts/common';
import type { Parcel } from './types';

/* What the shop does not see: a box that is gone when the player gets to the door, or one that was crushed on the way. */

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** 'taken': somebody walks up to the door. 'found': the player opens it. */
    'shopping.door': { orderId: Id; parcelId: Id; step: 'taken' | 'found' };
  }
}

/** The driver has left. Sooner or later the player opens the door. */
export function goToTheDoor(orderId: Id, parcel: Parcel, at: Ms): void {
  if (parcel.fate !== 'stolen' && parcel.fate !== 'damaged') return;
  const r = rng(`door:${parcel.id}`);
  const stolen = parcel.fate === 'stolen';
  schedule(
    'shopping.door',
    { orderId, parcelId: parcel.id, step: stolen ? 'taken' : 'found' },
    { at: at + (stolen ? r.int(12, 90) : r.int(4, 40)) * MINUTE, key: `door:${parcel.id}` }
  );
}

export const watchTheDoor = (): (() => void) =>
  onTask('shopping.door', ({ orderId, parcelId, step }, { at }) => {
    const order = orderById(orderId);
    const parcel = order?.parcels.find(({ id }) => id === parcelId);
    if (!order || !parcel?.deliveredAt || parcel.noticedAt) return;
    if (step === 'taken') {
      bus.emit('order.stolen', { orderId, at });
      const later = at + rng(`home:${parcelId}`).float(0.3, 4) * HOUR;
      schedule('shopping.door', { orderId, parcelId, step: 'found' }, { at: later, key: `door:${parcelId}` });
      return;
    }
    changeOrder(orderId, (o) => {
      const target = o.parcels.find(({ id }) => id === parcelId);
      if (target) target.noticedAt = at;
    });
    const items = remaining(order, parcel);
    if (!items.length) return;
    const what = items.map(({ line }) => shortTitle(line.title, 44)).join(', ');
    const stolen = parcel.fate === 'stolen';
    const time = localText(parcel.deliveredAt, { hour: 'numeric', minute: '2-digit' });
    notify({
      appId: 'outside',
      title: stolen ? 'There is no package at your door' : 'The box is crushed',
      body: stolen
        ? `Amazon says it was delivered at ${time}. The doorstep is empty: ${what}.`
        : `One side is torn open, and it does not work any more: ${what}.`,
      path: '/',
      group: `door:${parcel.id}`,
      at
    });
    record({
      text: stolen
        ? `A package of ${playerName()} from Amazon was gone from the door before they got to it: ${what}, worth ${usd(items.reduce((sum, { line, quantity }) => sum + line.unitCents * quantity, 0))}. Amazon's tracking says delivered. Nobody saw who took it.`
        : `A package from Amazon reached ${playerName()} crushed, and what was in it is broken: ${what}.`,
      weight: 0.35,
      at,
      key: `door:${parcel.id}`
    });
  });
