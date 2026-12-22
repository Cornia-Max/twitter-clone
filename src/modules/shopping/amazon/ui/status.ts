import { DAY } from '@/kernel/clock';
import { daysBetween, localText } from '../../shared/zone';
import type { Ms } from '@/contracts/common';
import type { ParcelStatus } from '../engine/shipping';
import type { Parcel } from '../engine/types';

const hour = (at: Ms): string => localText(at, { hour: 'numeric' });

/** 'Arriving today 10 AM - 3 PM', 'Delivered December 23' */
export function headline(parcel: Parcel, status: ParcelStatus, now: Ms): string {
  const [from, until] = status.window;
  if (status.stage === 'canceled') return 'Cancelled';
  if (status.stage === 'delivered') {
    const at = status.deliveredAt ?? parcel.deliveredAt ?? until;
    const days = daysBetween(at, now);
    const day =
      days <= 0 ? 'today' : days === 1 ? 'yesterday' : localText(at, { month: 'long', day: 'numeric' });
    return `Delivered ${day}`;
  }
  if (status.stage === 'lost') return 'Package may be lost';
  if (status.late && until < now) return 'Running late';
  const days = daysBetween(now, until);
  if (days <= 0)
    return until - from < DAY / 2
      ? `Arriving today ${hour(from)} - ${hour(until)}`
      : `Arriving today by ${hour(until)}`;
  if (daysBetween(from, until) > 0 && until - from > DAY)
    return `Arriving ${localText(from, { month: 'short', day: 'numeric' })} - ${localText(until, { month: 'short', day: 'numeric' })}`;
  if (days === 1)
    return until - from < DAY / 2 ? `Arriving tomorrow ${hour(from)} - ${hour(until)}` : 'Arriving tomorrow';
  return `Arriving ${days < 7 ? localText(until, { weekday: 'long' }) : localText(until, { month: 'long', day: 'numeric' })}`;
}
