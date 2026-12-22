import { bus } from '@/kernel/bus';
import { clock, MINUTE } from '@/kernel/clock';
import { announceSale } from './payments';
import type { Cents, Ms } from '@/contracts/common';
import type { Payment } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** People of this world have paid. `payments` holds those that were written down one by one. */
    'stripe.sold': { payments: Payment[]; at: Ms };
  }
}

/** Tells the phone and the world about sales to people. Payments the player types in or tests are not among them. */
export function sold(
  payments: Payment[],
  sale: { count: number; totalCents: Cents; description: string; ref: string; at: Ms }
): void {
  const { count, totalCents: amountCents, description, ref, at } = sale;
  bus.emit('billing.collected', { amountCents, payments: count, description, ref, at });
  bus.emit('stripe.sold', { payments, at });
  // What happened while nobody was there is told by the balance, not by hundreds of notifications.
  if (clock.now() - at < 30 * MINUTE) announceSale(payments);
}
