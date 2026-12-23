import { DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '@/world/player';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { EntryRule } from './entry';
import type { Cabin, Flight, Segment } from './flights';

export type Way = 'out' | 'back';

export interface Ticket extends Omit<Flight, 'fares'> {
  cabin: Cabin;
  fareCents: Cents;
  txnId?: Id;
  seat: string;
  gate: string;
  /** Later than planned, and why. */
  delayMs: Ms;
  delayWhy?: string;
  checkedInAt?: Ms;
  status: 'booked' | 'left' | 'flown' | 'missed' | 'cancelled';
}

export interface Stay {
  place: Place;
  from: Ms;
  nights: number;
  nightCents: Cents;
  txnId?: Id;
  status: 'booked' | 'cancelled';
}

export type Payer =
  | { kind: 'own'; source: PaySource }
  /** `source` for a company of the player's own, which has a bank account; the others have books. */
  | { kind: 'firm'; companyId: Id; name: string; source?: PaySource };

export interface Journey {
  id: Id;
  /** What the airline calls it. */
  code: string;
  purpose: string;
  /** The appointment it is for. */
  visitId?: Id;
  from: Place;
  to: Place;
  bookedAt: Ms;
  out: Ticket;
  back?: Ticket;
  stay?: Stay;
  payer: Payer;
  entry: EntryRule & { passport: string; country: string };
  status: 'open' | 'there' | 'done' | 'cancelled';
  /** Entries in the calendar that go with it. */
  dates: Id[];
}

/** Leave to enter a country, asked for or given. */
export interface Permit {
  id: Id;
  passport: string;
  country: string;
  name: string;
  office: string;
  purpose: string;
  appliedAt: Ms;
  answerAt: Ms;
  status: 'applied' | 'granted' | 'refused';
  validUntil?: Ms;
  reason?: string;
}

export const journeys = createSlice(
  'journeys',
  () => ({
    /** Which passport the player holds. Moving house does not change it. */
    passport: null as string | null,
    items: [] as Journey[],
    permits: [] as Permit[]
  }),
  { compact: (s) => ({ ...s, items: s.items.slice(0, 60), permits: s.permits.slice(0, 40) }) }
);

export const passport = (): string => journeys.get().passport ?? getPlayer()?.home.countryCode ?? '';
export const setPassport = (code: string): void => journeys.set((s) => void (s.passport = code));

export const journeyOf = (id: Id | undefined): Journey | undefined =>
  journeys.get().items.find((one) => one.id === id);
export const editJourney = (id: Id, recipe: (journey: Journey) => void): void =>
  journeys.set((s) => {
    const journey = s.items.find((one) => one.id === id);
    if (journey) recipe(journey);
  });

/** The permit that counts for a country: one that is good on that day, else the newest one. */
export function permitFor(country: string, at: Ms, holder = passport()): Permit | undefined {
  const all = journeys.get().permits.filter((p) => p.country === country && p.passport === holder);
  return (
    all.find((p) => p.status === 'granted' && (p.validUntil ?? Infinity) > at) ??
    all.find((p) => p.status === 'applied') ??
    all.filter((p) => p.status === 'refused' && at - p.answerAt < 180 * DAY)[0]
  );
}

/** Departure and arrival as they are today, with every delay in them. */
export const departure = (ticket: Ticket): Ms => ticket.departAt + ticket.delayMs;
export const landing = (ticket: Ticket): Ms => ticket.arriveAt + ticket.delayMs;
export const segmentsOf = (ticket: Ticket): Segment[] =>
  ticket.segments.map((one) => ({
    ...one,
    departAt: one.departAt + ticket.delayMs,
    arriveAt: one.arriveAt + ticket.delayMs
  }));

/** The way that comes next, if any. */
export const nextWay = (journey: Journey): Way | null =>
  journey.status === 'cancelled' || journey.status === 'done'
    ? null
    : ['booked', 'left', 'missed'].includes(journey.out.status)
      ? 'out'
      : journey.back && ['booked', 'left', 'missed'].includes(journey.back.status)
        ? 'back'
        : null;
