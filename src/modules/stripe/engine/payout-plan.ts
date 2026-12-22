import { DAY, HOUR } from '@/kernel/clock';
import { addBusinessDays, dayStart, isBusinessDay } from './business-days';
import type { Cents, Ms } from '@/contracts/common';

/** When money of a sale may leave: a rolling delay of business days, counted from the day of the payment. */
export const availableAt = (paidAt: Ms, delayDays: number): Ms => addBusinessDays(paidAt, delayDays);

/** New accounts wait a week for their first payout. */
export const FIRST_PAYOUT_DELAY = 7 * DAY;
/** Bank transfers arrive at nine in the morning, Eastern. */
const ARRIVAL = 14 * HOUR;

export interface PlanEntry {
  netCents: Cents;
  at: Ms;
  availableAt: Ms;
}

export interface PayoutSchedule {
  interval: 'daily' | 'weekly' | 'monthly' | 'manual';
  /** 1 Monday to 5 Friday. */
  weekday: number;
  /** 1 to 31. */
  monthday: number;
}

export interface PlannedPayout {
  createdAt: Ms;
  arrivesAt: Ms;
  amountCents: Cents;
}

/** What may be paid out at a moment: everything available, less what later refunds already took. */
export function availableCents(entries: readonly PlanEntry[], base: Cents, at: Ms): Cents {
  let sum = base;
  for (const entry of entries)
    if (entry.at <= at && (entry.availableAt <= at || entry.netCents < 0)) sum += entry.netCents;
  return sum;
}
export const totalCents = (entries: readonly PlanEntry[], base: Cents, at: Ms): Cents =>
  entries.reduce((sum, entry) => (entry.at <= at ? sum + entry.netCents : sum), base);

function isPayoutDay(day: Ms, { interval, weekday, monthday }: PayoutSchedule): boolean {
  if (interval === 'manual' || !isBusinessDay(day)) return false;
  if (interval === 'daily') return true;
  // A payout day that is a holiday or weekend moves to the next business day.
  for (let back = day; ; back -= DAY) {
    const date = new Date(back);
    if (interval === 'weekly' && date.getUTCDay() === weekday) return true;
    if (interval === 'monthly') {
      const days = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      if (date.getUTCDate() === Math.min(monthday, days)) return true;
    }
    if (isBusinessDay(back - DAY)) return false;
  }
}

/**
 * Automatic payouts that fall due in (from, to]. The same whether the world was watched or closed: each business day the
 * available balance leaves; a negative one is collected from the bank.
 */
export function planPayouts(input: {
  entries: readonly PlanEntry[];
  base: Cents;
  from: Ms;
  to: Ms;
  schedule: PayoutSchedule;
  firstPaymentAt?: Ms;
}): PlannedPayout[] {
  const { from, to, schedule, firstPaymentAt } = input;
  if (firstPaymentAt === undefined) return [];
  const entries: PlanEntry[] = [...input.entries];
  const earliest = firstPaymentAt + FIRST_PAYOUT_DELAY;
  const out: PlannedPayout[] = [];
  for (let day = dayStart(from) + DAY; day <= to; day += DAY) {
    if (day < earliest || !isPayoutDay(day, schedule)) continue;
    const available = availableCents(entries, input.base, day);
    const total = totalCents(entries, input.base, day);
    const amountCents = available > 0 ? available : total < 0 ? total : 0;
    if (Math.abs(amountCents) < 100) continue;
    out.push({ createdAt: day, arrivesAt: day + ARRIVAL, amountCents });
    entries.push({ netCents: -amountCents, at: day, availableAt: day });
  }
  return out;
}

export const arrivalOf = (createdAt: Ms, method: 'standard' | 'instant'): Ms =>
  method === 'instant' ? createdAt + 12 * 60_000 : addBusinessDays(createdAt, 1) + ARRIVAL;
