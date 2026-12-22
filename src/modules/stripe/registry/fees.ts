import { addBusinessDays, fromEastern, isBusinessDay, toEastern } from '../engine/business-days';
import { DAY, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import type { Cents, Ms } from '@/contracts/common';
import type { Company } from '@/contracts/company';

/** Division of Corporations, fee schedule of August 1, 2026. */

export type FilingKind = 'formation' | 'amendment' | 'dissolution' | 'trade_name';
export type Speed = 'standard' | 'day' | 'same_day' | 'two_hour' | 'one_hour';

const isLlc = (type: Company['type']): boolean => type === 'LLC';

export const baseFee = (kind: FilingKind, type: Company['type']): Cents =>
  ({
    formation: isLlc(type) ? 11_000 : 10_900,
    amendment: isLlc(type) ? 22_000 : 21_400,
    dissolution: isLlc(type) ? 22_000 : 22_400,
    // Business licence through One Stop.
    trade_name: 7_500
  })[kind];

export const CERTIFIED_COPY: Cents = 5_000;
export const GOOD_STANDING: Cents = 5_000;

export function speedFee(speed: Speed | 'online', kind: FilingKind): Cents {
  if (speed === 'online') return 0;
  const double = kind === 'amendment' || kind === 'dissolution';
  return {
    standard: 0,
    day: double ? 10_000 : 5_000,
    same_day: double ? 20_000 : 10_000,
    two_hour: 50_000,
    one_hour: 100_000
  }[speed];
}

export const SPEEDS: Record<Speed, { label: string; note: string }> = {
  standard: {
    label: 'Regular service',
    note: 'Processed in the order received, about 5 to 10 business days.'
  },
  day: { label: '24-hour service', note: 'Received by 7:00 PM ET, completed the next business day.' },
  same_day: { label: 'Same-day service', note: 'Must be received by 2:00 PM ET.' },
  two_hour: { label: '2-hour service', note: 'Must be received by 7:00 PM ET.' },
  one_hour: { label: '1-hour service', note: 'Must be received by 9:00 PM ET.' }
};

/** Filed through an app that the register answers by machine, as several states do. Not offered at the counter. */
export const ONLINE = { label: 'Online, automatic review', note: 'Decided within seconds, day and night.' };
export const ONLINE_MS: Ms = 6 * SECOND;
export const speedLabel = (speed: Speed | 'online'): string =>
  speed === 'online' ? ONLINE.label : SPEEDS[speed].label;

const CUTOFF: Record<Speed, Ms> = {
  standard: 16.5 * HOUR,
  day: 19 * HOUR,
  same_day: 14 * HOUR,
  two_hour: 19 * HOUR,
  one_hour: 21 * HOUR
};
const OPENS = 8.5 * HOUR;

/** When the Division has the filing on its desk: now, or when it next opens. Eastern wall clock. */
export function receivedAt(submittedAt: Ms, speed: Speed): Ms {
  const wall = toEastern(submittedAt);
  const day = Math.floor(wall / DAY) * DAY;
  const time = wall - day;
  if (isBusinessDay(day)) {
    if (time < OPENS) return day + OPENS;
    if (time <= CUTOFF[speed]) return wall;
  }
  return addBusinessDays(day, isBusinessDay(day) ? 1 : 0) + OPENS;
}

/** When the clerk decides. Same answer for the same filing, however often it is asked. */
export function decisionAt(submittedAt: Ms, speed: Speed | 'online', seed: string): Ms {
  if (speed === 'online') return submittedAt + ONLINE_MS;
  const r = rng(`filing:${seed}`);
  const received = receivedAt(submittedAt, speed);
  const day = Math.floor(received / DAY) * DAY;
  const wall = {
    one_hour: received + r.int(28, 58) * MINUTE,
    two_hour: received + r.int(65, 116) * MINUTE,
    same_day: Math.min(day + 23.5 * HOUR, received + r.float(2.5, 7) * HOUR),
    day: addBusinessDays(day, 1) + Math.min(23 * HOUR, received - day + r.float(-1.5, 1.5) * HOUR),
    standard: addBusinessDays(day, r.int(5, 9)) + r.float(9, 16) * HOUR
  }[speed];
  return Math.max(submittedAt + 5 * MINUTE, fromEastern(wall));
}

/* ------------------------------------------------- annual taxes ---------------------------------------------------- */

export const LLC_TAX: Cents = 40_000;
export const REPORT_FEE: Cents = 5_000;
const CORP_MINIMUM: Cents = 17_500;
const ASSUMED_MINIMUM: Cents = 40_000;
const CORP_MAXIMUM: Cents = 20_000_000;

/** Authorized shares method: cheap for few shares, absurd for the ten million of a startup. */
export function authorizedSharesTax(shares: number): Cents {
  if (shares <= 5000) return CORP_MINIMUM;
  if (shares <= 10_000) return 25_000;
  return Math.min(CORP_MAXIMUM, 25_000 + Math.ceil((shares - 10_000) / 10_000) * 8_500);
}

/** Assumed par value capital method: $400 for every million of assumed par value capital. */
export function assumedParTax(input: {
  authorized: number;
  issued: number;
  grossAssetsCents: Cents;
  parCents: number;
}): Cents {
  if (!input.issued) return ASSUMED_MINIMUM;
  const assumedPar = Math.max(input.grossAssetsCents / 100 / input.issued, input.parCents / 100);
  const capital = assumedPar * input.authorized;
  return Math.min(CORP_MAXIMUM, Math.max(ASSUMED_MINIMUM, Math.ceil(capital / 1_000_000) * 40_000));
}

/** $200 at once, then 1.5% a month on tax and penalty. */
export function lateCharges(taxCents: Cents, dueAt: Ms, now: Ms): Cents {
  if (now <= dueAt) return 0;
  const months = Math.floor((now - dueAt) / (30.4 * DAY)) + 1;
  return 20_000 + Math.round((taxCents + 20_000) * 0.015 * months);
}

export const taxDueAt = (type: Company['type'], taxYear: number): Ms =>
  isLlc(type) ? Date.UTC(taxYear + 1, 5, 2, 3, 59) : Date.UTC(taxYear + 1, 2, 2, 4, 59);
