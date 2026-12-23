import { clock, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule, cancelTask } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { os } from '@/os/api';
import { record } from '@/world/journal';
import { charge, usd } from '@/world/money';
import { notify } from '@/world/comms';
import { playerName } from '@/world/player';
import { offsetAt, spanText } from './localtime';
import { currentPlace, currentSpot, outside, rememberPlace } from './state';
import { streetsBetween } from './routes';
import { bestOption, canStopHere, planTrips, positionAt, turnBack } from './travel';
import type { Cents, GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type {} from '@/contracts/justice';
import type { PaySource } from '@/contracts/money';
import type { Place } from '@/contracts/outside';
import type { Mode, TravelOption, Trip } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'outside.arrive': { tripId: Id };
  }
}

/** Every journey with what it cost, like the receipts in a ride app. */
export interface Receipt {
  id: Id;
  at: Ms;
  arrivedAt?: Ms;
  mode: Mode;
  from: string;
  to: string;
  fareCents: Cents;
  merchant: string;
  txnId?: Id;
}
export const receipts = createSlice('outsideReceipts', () => ({ items: [] as Receipt[] }), {
  compact: (s) => ({ items: s.items.slice(0, 100) })
});

const ARRIVAL = 'outside:arrival';

export const currentTrip = (): Trip | null => outside.get().trip;

/** From where they stand now, which on a journey is only known when it ends. */
function start(): Place {
  const place = currentPlace();
  const spot = currentSpot();
  return { ...place, lat: spot.lat, lon: spot.lon };
}

export async function optionsTo(to: Place, at: Ms = clock.now()): Promise<TravelOption[]> {
  const from = start();
  return planTrips(from, to, at, await streetsBetween(from, to));
}

/** Without asking a router: good enough to say when to leave. */
export const quickOption = (to: GeoPlace, at: Ms = clock.now()): TravelOption | undefined => {
  const trip = currentTrip();
  return bestOption(planTrips(trip ? trip.to : start(), to, at));
};

export function travelTime(to: GeoPlace): Ms {
  const trip = currentTrip();
  const now = clock.now();
  return (trip ? Math.max(0, trip.arriveAt - now) : 0) + (quickOption(to)?.durationMs ?? 0);
}

const merchantOf = (mode: Mode, place: Place, legs: TravelOption['legs']): string => {
  const town = place.city || place.region;
  if (mode === 'cab') return `Taxi ${town}`.trim();
  if (mode === 'train') return `Rail ticket ${town}`.trim();
  if (mode === 'flight')
    return `Air ticket ${legs
      .filter(({ kind }) => kind === 'flight')
      .map(({ label }) => label.replace(' to ', '-'))
      .join(' ')}`;
  return `${town} Transit`.trim();
};

export type Outcome = { ok: true } | { ok: false; message: string };

function pay(option: TravelOption, from: Place, to: Place, source?: PaySource): Outcome {
  const merchant = merchantOf(option.mode, from, option.legs);
  let txnId: Id | undefined;
  if (option.fareCents > 0) {
    if (!source) return { ok: false, message: 'Choose how to pay.' };
    const paid = charge({
      source,
      amountCents: option.fareCents,
      merchant,
      memo: `${from.name} to ${to.name}`,
      category: 'other',
      ref: 'outside:trip'
    });
    if (!paid.ok) return { ok: false, message: paid.message };
    txnId = paid.txn.id;
  }
  receipts.set(
    (s) =>
      void s.items.unshift({
        id: newId('ride'),
        at: clock.now(),
        mode: option.mode,
        from: from.name,
        to: to.name,
        fareCents: option.fareCents,
        merchant,
        txnId
      })
  );
  return { ok: true };
}

function depart(option: TravelOption, from: Place, to: Place, extra: Partial<Trip> = {}): void {
  const now = clock.now();
  const trip: Trip = {
    ...option,
    id: newId('trip'),
    from,
    to,
    departAt: now,
    arriveAt: now + option.durationMs,
    ...extra
  };
  outside.set((s) => {
    s.trip = trip;
    s.indoors = false;
    s.outSince = now;
    s.encounter = null;
    // A room they have already left does not travel along.
    if (s.scene?.status === 'over') s.scene = null;
  });
  if (option.durationMs <= 0) return arrive(trip.id, now);
  schedule('outside.arrive', { tripId: trip.id }, { at: trip.arriveAt, key: ARRIVAL });
}

/** Leaves now. Fares are paid on leaving; a declined card means standing where one was. */
export function setOff(option: TravelOption, to: Place, source?: PaySource): Outcome {
  if (currentTrip()) return { ok: false, message: 'You are already on your way somewhere.' };
  const held = tryService('justice')?.held();
  if (held) return { ok: false, message: held.why };
  const from = start();
  const paid = pay(option, from, to, source);
  if (!paid.ok) return paid;
  rememberPlace(to);
  depart(option, from, to);
  if (option.mode === 'flight' || option.mode === 'train')
    record({
      text: `${playerName()} left ${from.city || from.name} by ${option.mode === 'flight' ? 'plane' : 'train'} for ${to.name}${to.city && !to.name.includes(to.city) ? `, ${to.city}` : ''}${option.fareCents ? ` (${usd(option.fareCents)})` : ''}.`,
      weight: 0.12
    });
  return { ok: true };
}

/** On a way that is paid already, with its times fixed by a timetable: see ./journey. */
export function embark(option: TravelOption, to: Place, extra: Partial<Trip> = {}): void {
  const from = start();
  rememberPlace(to);
  depart(option, from, to, extra);
}

/** In somebody else's vehicle, on their terms: nobody pays and nobody gets out on the way. */
export async function ride(to: Place, by: string): Promise<void> {
  const from = start();
  const streets = await streetsBetween(from, to);
  if (currentTrip()) return;
  const durationMs = Math.max(2 * MINUTE, streets.driveMs * 1.1);
  rememberPlace(to);
  depart(
    {
      mode: 'cab',
      legs: [{ kind: 'cab', label: by, from: 0, to: durationMs, path: streets.path }],
      durationMs,
      fareCents: 0
    },
    from,
    to,
    { takenBy: by }
  );
}

/** What it takes to go back to where this journey began, or why that is impossible right now. */
export const wayBack = (now: Ms = clock.now()): TravelOption | string => {
  const trip = currentTrip();
  return trip ? turnBack(trip, now) : 'You are not travelling.';
};

export function goBack(source?: PaySource): Outcome {
  const trip = currentTrip();
  const back = wayBack();
  if (!trip || typeof back === 'string') return { ok: false, message: String(back) };
  const paid = back.fareCents ? pay(back, trip.to, trip.from, source) : ({ ok: true } as const);
  if (!paid.ok) return paid;
  depart(back, trip.from, trip.from, { turnedBack: true });
  return { ok: true };
}

/** Walkers stop, passengers of a cab get out: the player stands in the street there. */
export function stopHere(now: Ms = clock.now()): Outcome {
  const trip = currentTrip();
  if (!trip || !canStopHere(trip, now)) return { ok: false, message: 'You cannot get out here.' };
  const { at, heading } = positionAt(trip, now);
  cancelTask(ARRIVAL);
  outside.set((s) => {
    s.trip = null;
    s.place = {
      ...trip.from,
      ...at,
      id: 'street',
      name: 'Outdoors',
      kind: 'street',
      category: undefined,
      address: undefined
    };
    s.spot = { ...at, heading };
    s.since = now;
    s.indoors = false;
  });
  closeReceipt(now);
  return { ok: true };
}

const closeReceipt = (at: Ms): void =>
  receipts.set((s) => {
    if (s.items[0] && !s.items[0].arrivedAt) s.items[0].arrivedAt = at;
  });

const arrivalListeners = new Set<(place: Place, at: Ms) => string | undefined>();
/** What waits for the player at a place; the text goes into the notification. */
export function onArrival(listener: (place: Place, at: Ms) => string | undefined): Unsubscribe {
  arrivalListeners.add(listener);
  return () => void arrivalListeners.delete(listener);
}

function arrive(tripId: Id, at: Ms): void {
  const trip = currentTrip();
  if (!trip || trip.id !== tripId) return;
  cancelTask(ARRIVAL);
  const { heading } = positionAt(trip, trip.arriveAt - 1);
  outside.set((s) => {
    s.trip = null;
    s.place = trip.to;
    s.since = at;
    s.indoors = trip.to.kind === 'home';
    s.outSince = at;
    s.spot = s.indoors ? null : { lat: trip.to.lat, lon: trip.to.lon, heading };
  });
  closeReceipt(at);
  const waiting = [...arrivalListeners].map((listener) => listener(trip.to, at)).find(Boolean);
  if (
    os.get().front === 'outside' &&
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible'
  )
    return;
  notify({
    appId: 'outside',
    title: trip.to.kind === 'home' ? 'You are home' : `You have arrived at ${trip.to.name}`,
    body: waiting ?? `${spanText(trip.arriveAt - trip.departAt)} from ${trip.from.name}`,
    path: '/',
    group: 'outside:trip',
    at
  });
}

/** Arrivals are due by the clock, whether or not anybody was looking. */
export function settleTrip(now: Ms): void {
  const trip = currentTrip();
  if (trip && now >= trip.arriveAt) arrive(trip.id, trip.arriveAt);
}

export const startTrips = (): Unsubscribe[] => [
  onTask('outside.arrive', ({ tripId }, task) => arrive(tripId, task.at))
];

/** Clocks move with the traveller: hours between here and there, for "arrives 9:40 PM (+3 hr)". */
export const zoneShift = (from: GeoPlace, to: GeoPlace, at: Ms): number =>
  Math.round(((offsetAt(at, to.timezone) - offsetAt(at, from.timezone)) / (60 * MINUTE)) * 2) / 2;
