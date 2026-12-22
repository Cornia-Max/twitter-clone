import { rng } from '@/kernel/rng';
import type { Listing } from './listings';
import type { Cents, Ms } from '@/contracts/common';

export interface Month {
  at: Ms;
  /** What the seller's own accounts say. */
  statedCents: Cents;
  /** What customers really paid, as the payment provider counts it. */
  receivedCents: Cents;
}

/** Rounded month by month, and still the same sum. */
function wholeDollars(months: number[]): Cents[] {
  let carry = 0;
  return months.map((cents) => {
    const rounded = Math.round((cents + carry) / 100) * 100;
    carry += cents - rounded;
    return rounded;
  });
}

/**
 * The last twelve months before the listing went up. The seller's column adds up to what the page claims, the other one
 * to what is really there; with a dressed-up business the gap sits in a few months, where one-off money was counted in.
 */
export function booksOf(l: Listing): Month[] {
  const r = rng(`books:${l.id}`);
  const shape = Array.from({ length: 12 }, (_, i) => (1 + l.growth) ** (i - 11) * (0.94 + 0.12 * r.next()));
  const total = shape.reduce((sum, part) => sum + part, 0);
  const stated = shape.map((part) => (l.revenueCents * part) / total);
  const gap = Math.max(0, l.revenueCents - l.truth.revenueCents);
  const weight = stated.map((cents) => cents * (r.next() < 0.35 ? 6 : 1));
  const heavy = weight.reduce((sum, part) => sum + part, 0) || 1;
  const received = stated.map((cents, i) => Math.max(0, cents - (gap * weight[i]) / heavy));
  const scale = l.truth.revenueCents / (received.reduce((sum, cents) => sum + cents, 0) || 1);
  const posted = new Date(l.postedAt);
  const paid = wholeDollars(received.map((cents) => cents * scale));
  return wholeDollars(stated).map((statedCents, i) => ({
    at: Date.UTC(posted.getUTCFullYear(), posted.getUTCMonth() - 12 + i, 1, 12),
    statedCents,
    receivedCents: paid[i]
  }));
}

/** Everybody shows it to a buyer with a signed letter. Straight people connect the payment account at once. */
export const connectsPayments = (l: Listing): boolean => l.truth.honesty > 0.6;
