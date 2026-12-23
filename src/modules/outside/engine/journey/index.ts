import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { oneLine } from '@/brain/quote';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos, clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { tryService } from '@/kernel/services';
import { contributeBrief, worldBrief } from '@/world/brief';
import { deliverEmail, notify } from '@/world/comms';
import { companies } from '@/world/company';
import { countryName } from '@/world/governments';
import { here } from '@/world/here';
import { record } from '@/world/journal';
import { charge, refund, usd } from '@/world/money';
import { player, playerName } from '@/world/player';
import { activeSeat, forTheBoard } from '@/world/seats';
import { AIRPORTS } from '../airports';
import { greatCircle, metresBetween } from '../geo';
import { dateTime, spanText, timeOf } from '../localtime';
import { placesOf } from '../places';
import { currentPlace, homePlace, outside, sameArea } from '../state';
import { cabFare, estimateStreets, priceLevel, trafficAt } from '../travel';
import { currentTrip, embark, onArrival, receipts } from '../trips';
import { visitOf, visits } from '../visits';
import { weatherAt } from '../weather';
import { CABIN, charterFor, flightsFor } from './flights';
import { entryRule, procedureFor, theCountry } from './entry';
import {
  departure,
  editJourney,
  journeyOf,
  journeys,
  landing,
  nextWay,
  passport,
  permitFor,
  setPassport,
  segmentsOf
} from './state';
import type {} from '@/contracts/justice';
import type {} from '@/contracts/passes';
import type { Cents, GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { Leg } from '../types';
import type { EntryRule, Need } from './entry';
import type { Cabin, Flight } from './flights';
import type { Journey, Payer, Permit, Stay, Ticket, Way } from './state';

type Step = 'checkin' | 'weather' | 'leave' | 'gone';
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'journey.step': { id: Id; way: Way; step: Step };
    'journey.permit': { id: Id };
  }
}

export type Done<T = object> = ({ ok: true } & T) | { ok: false; message: string };
const no = (message: string): { ok: false; message: string } => ({ ok: false, message });

/* --------------------------------------------------- what is on sale ----------------------------------------------- */

export interface Room {
  place: Place;
  nightCents: Cents;
}

/** Real hotels around where one has to be, at what a night costs in that country. */
export async function roomsNear(place: GeoPlace): Promise<Room[]> {
  let found: Place[] = [];
  // In the streets around first, in a small town also further out.
  for (const radius of [0.03, 0.12, 0.4]) {
    found = ((await placesOf('[tourism=hotel]', place, radius, 14)) ?? []).filter(
      (hotel) => hotel.name.length > 2 && metresBetween(hotel, place) < 45_000
    );
    if (found.length > 2) break;
  }
  return found
    .sort((a, b) => metresBetween(a, place) - metresBetween(b, place))
    .slice(0, 8)
    .map((hotel) => ({
      place: { ...hotel, kind: 'hotel' as const },
      nightCents:
        Math.round(
          (rng(`room:${hotel.id}`).float(13_000, 42_000) * (0.35 + 0.65 * priceLevel(place.countryCode))) /
            100
        ) * 100
    }))
    .sort((a, b) => a.nightCents - b.nightCents);
}

/** How long before departure one leaves the house: the way there, and the queues. */
export function leaveAt(ticket: Ticket, from: Place): Ms {
  const drive = driveTo(ticket, from, departure(ticket));
  const margin = ticket.cabin === 'charter' ? 40 * MINUTE : ticket.international ? 2.5 * HOUR : 1.4 * HOUR;
  return departure(ticket) - margin - drive.ms - 6 * MINUTE;
}
const airport = (code: string) => AIRPORTS.find((one) => one.code === code)!;
const driveTo = (ticket: Ticket, from: Place, at: Ms) => {
  const streets = estimateStreets(from, airport(ticket.segments[0].from));
  return { ...streets, ms: streets.driveMs * trafficAt(at, from.timezone) };
};
/** The gate is shut twenty minutes before. */
const GATE = 20 * MINUTE;

/* ------------------------------------------------------- booking --------------------------------------------------- */

function pay(payer: Payer, cents: Cents, merchant: string, memo: string): Done<{ txnId?: Id }> {
  if (cents <= 0) return { ok: true };
  const { source } = payer;
  if (source) {
    const paid = charge({
      source,
      amountCents: cents,
      merchant,
      memo,
      category: 'other',
      ref: 'outside:journey'
    });
    return paid.ok ? { ok: true, txnId: paid.txn.id } : no(paid.message);
  }
  if (payer.kind !== 'firm') return no('Choose how to pay.');
  if (companies.get().items[payer.companyId]) return no(`Choose the account ${payer.name} pays with.`);
  return tryService('hq')?.book({
    companyId: payer.companyId,
    cents: -cents,
    what: `${merchant}, ${memo}`,
    kind: 'other'
  })
    ? { ok: true }
    : no(`${payer.name} does not have the money for this.`);
}

function giveBack(payer: Payer, txnId: Id | undefined, cents: Cents, what: string): void {
  if (cents <= 0) return;
  if (txnId) refund(txnId, cents);
  else if (payer.kind === 'firm')
    tryService('hq')?.book({ companyId: payer.companyId, cents, what: `Refund: ${what}`, kind: 'other' });
}

export interface Wanted {
  to: Place;
  purpose: string;
  visitId?: Id;
  out: Flight;
  outCabin: Cabin;
  back?: Flight;
  backCabin?: Cabin;
  stay?: Omit<Stay, 'status' | 'txnId'>;
  payer: Payer;
  entry: EntryRule;
}

const route = (flight: Pick<Flight, 'segments'>): string =>
  `${flight.segments[0].from}-${flight.segments.at(-1)!.to}`;

function ticketFor(flight: Flight, cabin: Cabin, id: string): Ticket {
  const { fares, ...rest } = flight;
  const r = rng(`ticket:${id}:${flight.id}`);
  const rows = { economy: [24, 48], premium: [18, 23], business: [3, 14], first: [1, 2], charter: [1, 1] }[
    cabin
  ];
  return {
    ...rest,
    cabin,
    fareCents: fares[cabin] ?? fares.economy ?? 0,
    seat: cabin === 'charter' ? 'Any' : `${r.int(rows[0], rows[1])}${r.pick([...'ACDFHK'])}`,
    gate: cabin === 'charter' ? 'Private terminal' : `${r.pick(['A', 'B', 'C', 'E', ''])}${r.int(1, 48)}`,
    delayMs: 0,
    status: 'booked'
  };
}

export const wholePrice = (wanted: Pick<Wanted, 'out' | 'outCabin' | 'back' | 'backCabin' | 'stay'>): Cents =>
  (wanted.out.fares[wanted.outCabin] ?? 0) +
  (wanted.back?.fares[wanted.backCabin ?? wanted.outCabin] ?? 0) +
  (wanted.stay ? wanted.stay.nightCents * wanted.stay.nights : 0);

/** Flights, hotel, calendar, confirmation. Everything is paid now, or nothing is booked. */
export function book(wanted: Wanted): Done<{ journey: Journey }> {
  const now = clock.now();
  if (wanted.out.departAt < now + GATE) return no('That plane is about to leave. Choose a later one.');
  const id = newId('journey');
  const out = ticketFor(wanted.out, wanted.outCabin, id);
  const back = wanted.back && ticketFor(wanted.back, wanted.backCabin ?? wanted.outCabin, id);
  const { payer, to, stay } = wanted;
  const flights = out.fareCents + (back?.fareCents ?? 0);
  const merchant =
    out.cabin === 'charter' ? 'Private jet charter' : `${out.segments[0].carrier} ${route(out)}`;
  const flown = pay(payer, flights, merchant, `${playerName()}, ${CABIN[out.cabin].toLowerCase()}`);
  if (!flown.ok) return flown;
  out.txnId = flown.txnId;
  if (back) back.txnId = flown.txnId;
  let room: Stay | undefined;
  if (stay) {
    const slept = pay(
      payer,
      stay.nightCents * stay.nights,
      stay.place.name,
      `${stay.nights} nights, ${playerName()}`
    );
    if (!slept.ok) {
      giveBack(payer, flown.txnId, flights, merchant);
      return slept;
    }
    room = { ...stay, status: 'booked', ...(slept.txnId && { txnId: slept.txnId }) };
  }
  const from = currentPlace();
  const journey: Journey = {
    id,
    code: Array.from({ length: 6 }, () => chaos.pick([...'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'])).join(''),
    purpose: wanted.purpose.trim().slice(0, 200),
    ...(wanted.visitId && { visitId: wanted.visitId }),
    from,
    to,
    bookedAt: now,
    out,
    ...(back && { back }),
    ...(room && { stay: room }),
    payer,
    entry: { ...wanted.entry, passport: passport(), country: to.countryCode },
    status: 'open',
    dates: []
  };
  journeys.set((s) => void s.items.unshift(journey));
  receipts.set(
    (s) =>
      void s.items.unshift({
        id: newId('ride'),
        at: now,
        // Bought, not travelled: the way itself is noted when it is done.
        arrivedAt: now,
        mode: 'flight',
        from: from.city || from.name,
        to: to.city || to.name,
        fareCents: flights,
        merchant,
        ...(flown.txnId && { txnId: flown.txnId })
      })
  );
  intoCalendar(journey);
  for (const way of ['out', 'back'] as const) plan(journey, way);
  confirm(journey);
  if (payer.kind === 'firm') {
    const total = flights + (room ? room.nightCents * room.nights : 0);
    const text = `${playerName()} travels to ${to.city || to.name} on the bill of ${payer.name}: ${CABIN[out.cabin].toLowerCase()}, ${room ? `${room.nights} nights at ${room.place.name}, ` : ''}${usd(total)}. Given reason: "${journey.purpose || 'none'}".`;
    record({ text, who: [payer.companyId], weight: clamp(total / 10_000_000, 0.12, 0.5), mine: true });
    // Whoever reads the books decides what they think of it.
    if (activeSeat(payer.companyId))
      forTheBoard(payer.companyId, now, text, clamp(total / 8_000_000, 0.1, 0.6));
  }
  return { ok: true, journey };
}

const zoneOf = (journey: Journey, way: Way, end: 'departs' | 'lands'): string =>
  (way === 'out') === (end === 'departs') ? journey.from.timezone : journey.to.timezone;

function intoCalendar(journey: Journey): void {
  const calendar = tryService('calendar');
  if (!calendar) return;
  const link = `outside:/travel/${journey.id}`;
  const dates = (['out', 'back'] as const).flatMap((way) => {
    const ticket = journey[way];
    if (!ticket) return [];
    const [first, last] = [ticket.segments[0], ticket.segments.at(-1)!];
    return [
      calendar.add({
        title: `${first.number} ${first.fromCity} to ${last.toCity}`,
        startsAt: departure(ticket),
        endsAt: landing(ticket),
        location: `${first.fromCity} Airport (${first.from})`,
        notes: `Leaves ${dateTime(departure(ticket), zoneOf(journey, way, 'departs'))} in ${first.fromCity}, lands ${dateTime(landing(ticket), zoneOf(journey, way, 'lands'))} in ${last.toCity}, local times. Booking ${journey.code}, seat ${ticket.seat}.`,
        link,
        remindBefore: 180,
        source: 'invite'
      }).id
    ];
  });
  if (journey.stay)
    dates.push(
      calendar.add({
        title: `Hotel: ${journey.stay.place.name}`,
        startsAt: journey.stay.from,
        endsAt: journey.stay.from + HOUR,
        location: [journey.stay.place.address, journey.to.city].filter(Boolean).join(', '),
        notes: `${journey.stay.nights} nights`,
        link,
        source: 'invite'
      }).id
    );
  editJourney(journey.id, (j) => void (j.dates = dates));
}
const outOfCalendar = (journey: Journey): void => {
  for (const id of journeyOf(journey.id)?.dates ?? []) tryService('calendar')?.remove(id);
  editJourney(journey.id, (j) => void (j.dates = []));
};

function confirm({ code, out, back, stay, from, to }: Journey): void {
  const line = (ticket: Ticket, departs: GeoPlace, lands: GeoPlace): string =>
    `${ticket.segments.map(({ number, fromCity, toCity }) => `${number} ${fromCity} to ${toCity}`).join(', then ')}\nLeaves ${dateTime(ticket.departAt, departs.timezone)}, lands ${dateTime(ticket.arriveAt, lands.timezone)} (local times)\n${CABIN[ticket.cabin]}, seat ${ticket.seat}, ${usd(ticket.fareCents)}`;
  const { carrier } = out.segments[0];
  deliverEmail({
    from: {
      name: carrier === 'Charter' ? 'Jet charter desk' : carrier,
      email: `bookings@${carrier.toLowerCase().replace(/[^a-z]/g, '')}.example`
    },
    subject: `Your trip to ${to.city || to.name}, booking ${code}`,
    text: [
      `Your booking ${code} is confirmed.`,
      line(out, from, to),
      back && line(back, to, from),
      stay &&
        `${stay.place.name}, ${stay.nights} ${stay.nights === 1 ? 'night' : 'nights'} from ${dateTime(stay.from, to.timezone)}, ${usd(stay.nightCents * stay.nights)}`,
      'Check-in opens 24 hours before departure. You find your trip in the app Outside, under Travel.'
    ]
      .filter(Boolean)
      .join('\n\n'),
    provenance: 'system'
  });
}

/* ------------------------------------------------- before the departure -------------------------------------------- */

const keyOf = (id: Id, way: Way, step: Step): string => `journey:${id}:${way}:${step}`;
const STEPS: Step[] = ['checkin', 'weather', 'leave', 'gone'];

function plan(journey: Journey, way: Way): void {
  const ticket = journey[way];
  if (ticket?.status !== 'booked') return;
  const from = way === 'out' ? journey.from : (journey.stay?.place ?? journey.to);
  const leaves = departure(ticket);
  const times: Record<Step, Ms> = {
    checkin: leaves - DAY,
    weather: ticket.departAt - 5 * HOUR,
    leave: leaveAt(ticket, from) - 15 * MINUTE,
    gone: leaves - GATE
  };
  for (const step of STEPS)
    if (step !== 'checkin' || !ticket.checkedInAt)
      schedule(
        'journey.step',
        { id: journey.id, way, step },
        { at: Math.max(times[step], clock.now()), key: keyOf(journey.id, way, step) }
      );
}
const unplan = (id: Id, way: Way): void => STEPS.forEach((step) => cancelTask(keyOf(id, way, step)));

const tell = (journey: Journey, title: string, body: string, at?: Ms): void =>
  void notify({
    appId: 'outside',
    title,
    body,
    path: `/travel/${journey.id}`,
    group: `journey:${journey.id}`,
    ...(at && { at })
  });

/** What the airline looks at before it lets anybody on a plane across a border. */
export function papers(journey: Journey, way: Way): Admission {
  const { need, passport: holder, country } = journey.entry;
  // Nobody is refused at the door of their own country.
  return way === 'back' ? { ok: true } : admission(country, need, holder, landing(journey.out));
}

/** The same question before a ticket is bought: who may board a plane to this country and be there at `at`. */
export async function borderTo(country: string, at: Ms): Promise<Admission> {
  const { need } = await entryRule(passport(), country);
  return admission(country, need, passport(), at);
}

interface Admission {
  ok: boolean;
  why?: string;
  permit?: Permit;
}

function admission(country: string, need: Need, holder: string, at: Ms): Admission {
  if (need === 'none' || need === 'on_arrival' || need === 'unknown') return { ok: true };
  const name = theCountry(country);
  if (need === 'barred') return { ok: false, why: `${name} does not let in holders of your passport.` };
  const permit = permitFor(country, at, holder);
  if (permit?.status === 'granted') return { ok: true, permit };
  const wanted = procedureFor(need, country)?.name ?? 'visa';
  return {
    ok: false,
    permit,
    why:
      permit?.status === 'applied'
        ? `Your ${wanted} for ${name} is not decided yet.`
        : permit?.status === 'refused'
          ? `${name} refused your ${wanted}.`
          : `You need a permit for ${name}: ${wanted}.`
  };
}

export function checkIn(id: Id, way: Way): Done {
  const journey = journeyOf(id);
  const ticket = journey?.[way];
  if (!journey || ticket?.status !== 'booked') return no('There is nothing to check in for.');
  if (ticket.checkedInAt) return { ok: true };
  if (clock.now() < departure(ticket) - DAY)
    return no(`Check-in opens ${dateTime(departure(ticket) - DAY, currentPlace().timezone)}.`);
  const allowed = papers(journey, way);
  if (!allowed.ok) return no(allowed.why!);
  editJourney(id, (j) => void (j[way]!.checkedInAt = clock.now()));
  boardingPass(journeyOf(id)!, way);
  return { ok: true };
}

const passId = (id: Id, way: Way): Id => `boarding:${id}:${way}`;
function boardingPass(journey: Journey, way: Way): void {
  const ticket = journey[way]!;
  const segments = segmentsOf(ticket);
  const [first, last] = [segments[0], segments.at(-1)!];
  const zone = zoneOf(journey, way, 'departs');
  tryService('passes')?.put({
    id: passId(journey.id, way),
    issuer: first.carrier === 'Charter' ? 'Private jet' : first.carrier,
    title: `${first.from} to ${last.to}, ${CABIN[ticket.cabin]}`,
    number: `${journey.code}${first.number.replace(/\W/g, '')}${ticket.seat}`.toUpperCase(),
    colour: '#123a5e',
    notes: [
      `Passenger: ${playerName()}`,
      ...segments.map(({ number, fromCity, toCity }) => `Flight ${number}: ${fromCity} to ${toCity}`),
      `Departure: ${dateTime(first.departAt, zone)}`,
      `Boarding: ${timeOf(first.departAt - 45 * MINUTE, zone)}, gate ${ticket.gate}`,
      `Seat: ${ticket.seat}`,
      `Booking: ${journey.code}`
    ].join('\n')
  });
}

/** Weather in which planes wait: thunder, heavy snow, freezing rain, fog, storm. */
async function lookAtSky(journey: Journey, way: Way): Promise<void> {
  const ticket = journey[way];
  if (ticket?.status !== 'booked' || ticket.delayMs) return;
  const ends = [ticket.segments[0].from, ticket.segments.at(-1)!.to].map(airport);
  for (const [i, end] of ends.entries()) {
    const weather = await weatherAt(end);
    const at = i ? ticket.arriveAt : ticket.departAt;
    const hour = weather?.hourly.findLast((one) => one.at <= at);
    const code = hour?.code ?? weather?.code;
    if (!weather || code === undefined) continue;
    const why =
      code >= 95
        ? 'thunderstorms'
        : code === 75 || code === 86
          ? 'heavy snow'
          : code === 66 || code === 67 || code === 57
            ? 'freezing rain'
            : code === 45 || code === 48
              ? 'fog'
              : (weather.gustKph ?? 0) > 80
                ? 'storm'
                : null;
    if (!why) continue;
    const delayMs = Math.round(rng(`delay:${ticket.id}`).float(5, 44)) * 5 * MINUTE;
    editJourney(journey.id, (j) => {
      j[way]!.delayMs = delayMs;
      j[way]!.delayWhy = `${why} in ${end.city}`;
    });
    const now = journeyOf(journey.id)!;
    plan(now, way);
    if (now[way]!.checkedInAt) boardingPass(now, way);
    outOfCalendar(now);
    intoCalendar(now);
    return tell(
      now,
      `${ticket.segments[0].number} is ${spanText(delayMs)} late`,
      `${why.charAt(0).toUpperCase()}${why.slice(1)} in ${end.city}. New departure ${timeOf(departure(now[way]!), zoneOf(now, way, 'departs'))}.`
    );
  }
}

async function step(id: Id, way: Way, what: Step, at: Ms): Promise<void> {
  const journey = journeyOf(id);
  const ticket = journey?.[way];
  if (!journey || !ticket || ticket.status !== 'booked' || nextWay(journey) !== way) return;
  const zone = zoneOf(journey, way, 'departs');
  const flight = ticket.segments[0].number;
  if (what === 'weather') return lookAtSky(journey, way);
  if (what === 'checkin')
    return tell(
      journey,
      `Check in for ${flight}`,
      `${ticket.segments[0].fromCity} to ${ticket.segments.at(-1)!.toCity}, ${dateTime(departure(ticket), zone)}. ${papers(journey, way).why ?? 'Your boarding pass goes into the Wallet.'}`,
      at
    );
  if (what === 'leave')
    return tell(
      journey,
      `Time to go to the airport`,
      `${flight} leaves at ${timeOf(departure(ticket), zone)} from ${ticket.segments[0].fromCity} (${ticket.segments[0].from}).`,
      at
    );
  editJourney(id, (j) => void (j[way]!.status = 'missed'));
  record({
    text: `${playerName()} missed ${flight} to ${ticket.segments.at(-1)!.toCity}.`,
    weight: 0.2,
    at
  });
  tell(journey, `${flight} left without you`, 'Tap to take the next one.', at);
}

/* ----------------------------------------------------- on the way -------------------------------------------------- */

/** Where the cab goes after landing: straight to the door when somebody waits there, else to the hotel. */
export function goesTo(journey: Journey, way: Way): Place {
  if (way === 'back') return sameArea(homePlace(), journey.from) ? homePlace() : journey.from;
  const visit = visitOf(journey.visitId);
  const soon =
    visit?.status === 'open' && visit.at !== undefined && visit.at - landing(journey.out) < 3 * HOUR;
  return (soon ? visit.place : undefined) ?? journey.stay?.place ?? visit?.place ?? journey.to;
}

/** Leaves for the airport. From there on the plane, the border and the cab follow by themselves. */
export function setOffFor(id: Id, way: Way): Done {
  const journey = journeyOf(id);
  const ticket = journey?.[way];
  if (!journey || ticket?.status !== 'booked') return no('There is no plane to catch.');
  if (currentTrip()) return no('You are already on your way somewhere.');
  const held = tryService('justice')?.held();
  if (held) return no(held.why);
  const allowed = papers(journey, way);
  if (!allowed.ok) return no(allowed.why!);
  const from = currentPlace();
  const start = airport(ticket.segments[0].from);
  if (metresBetween(from, start) > 400_000)
    return no(`Your plane leaves from ${start.city}. You are in ${from.city || from.name}.`);
  const now = clock.now();
  const drive = driveTo(ticket, from, now);
  const pickup = 5 * MINUTE;
  const there = now + pickup + drive.ms;
  if (there > departure(ticket) - GATE)
    return no(`It takes ${spanText(pickup + drive.ms)} to the airport. The gate shuts before you are there.`);
  if (departure(ticket) - there > 9 * HOUR)
    return no(`Too early. Leave around ${dateTime(leaveAt(ticket, from), from.timezone)}.`);
  const cab = pay(
    journey.payer,
    cabFare(drive.metres, drive.ms, from.countryCode),
    `Taxi ${from.city}`,
    `To ${start.city} Airport`
  );
  if (!cab.ok) return cab;

  // Whoever is wanted is known at every passport desk, and there is one before the plane.
  const wanted = ticket.international && tryService('justice')?.wanted?.();
  const legs: Leg[] = [];
  let clockAt = now;
  const add = (kind: Leg['kind'], label: string, until: Ms, path?: Leg['path']): void => {
    if (until <= clockAt) return;
    legs.push({ kind, label, from: clockAt - now, to: until - now, ...(path && { path }) });
    clockAt = until;
  };
  add('wait', 'Waiting for the cab', now + pickup);
  add('cab', `Cab to ${start.code}`, there, drive.path);
  if (wanted) {
    const gate: Place = {
      ...from,
      id: `airport:${start.code}`,
      name: `${start.city} Airport (${start.code})`,
      kind: 'airport',
      category: 'Airport',
      address: undefined,
      lat: start.lat,
      lon: start.lon
    };
    embark({ mode: 'cab', legs, durationMs: there - now, fareCents: 0 }, gate, { journey: { id, way } });
    return { ok: true };
  }
  if (!ticket.checkedInAt) {
    editJourney(id, (j) => void (j[way]!.checkedInAt = now));
    boardingPass(journeyOf(id)!, way);
  }
  for (const [i, one] of segmentsOf(ticket).entries()) {
    add(
      'wait',
      i
        ? `Connection in ${one.fromCity} (${one.from})`
        : `${one.fromCity} (${one.from}), gate ${ticket.gate}`,
      one.departAt
    );
    add(
      'flight',
      `${one.number} to ${one.toCity}`,
      one.arriveAt,
      greatCircle(airport(one.from), airport(one.to))
    );
  }
  const to = goesTo(journey, way);
  const land = airport(ticket.segments.at(-1)!.to);
  const last = estimateStreets(land, to);
  add(
    'wait',
    ticket.international ? `Passport control, ${land.city} (${land.code})` : `${land.city} (${land.code})`,
    clockAt + (ticket.cabin === 'charter' ? 15 : ticket.international ? 60 : 25) * MINUTE
  );
  add('cab', `Cab to ${to.name}`, clockAt + last.driveMs * trafficAt(clockAt, to.timezone), last.path);
  const ride = cabFare(last.metres, last.driveMs, to.countryCode);
  pay(journey.payer, ride, `Taxi ${land.city}`, `To ${to.name}`);
  editJourney(id, (j) => void (j[way]!.status = 'left'));
  unplan(id, way);
  embark({ mode: 'flight', legs, durationMs: clockAt - now, fareCents: 0 }, to, { journey: { id, way } });
  record({
    text: `${playerName()} left ${from.city || from.name} for ${to.city || to.name} on ${ticket.segments[0].number} (${CABIN[ticket.cabin].toLowerCase()})${journey.purpose ? `: ${journey.purpose}` : ''}.`,
    weight: 0.2
  });
  return { ok: true };
}

/** Another plane instead of one that is gone or no longer suits. The old ticket is worth part of its price. */
export function rebook(id: Id, way: Way, flight: Flight, cabin: Cabin): Done {
  const journey = journeyOf(id);
  const old = journey?.[way];
  if (!journey || !old || old.status === 'flown' || old.status === 'left')
    return no('This cannot be changed any more.');
  const worth =
    old.status === 'missed' ? 0 : Math.round(old.fareCents * (old.cabin === 'economy' ? 0.5 : 0.9));
  const ticket = ticketFor(flight, cabin, id + chaos.int(1, 1e6));
  const due = Math.max(old.status === 'missed' ? 15_000 : 0, ticket.fareCents - worth);
  const paid = pay(
    journey.payer,
    due,
    `${flight.segments[0].carrier} ${route(flight)}`,
    `Changed booking ${journey.code}`
  );
  if (!paid.ok) return paid;
  unplan(id, way);
  tryService('passes')?.archive(passId(id, way));
  outOfCalendar(journey);
  editJourney(id, (j) => void (j[way] = { ...ticket, ...(paid.txnId && { txnId: paid.txnId }) }));
  const now = journeyOf(id)!;
  intoCalendar(now);
  plan(now, way);
  return { ok: true };
}

/** What comes back when the rest of a trip is called off now. */
export function worthNow(journey: Journey, now: Ms = clock.now()): Cents {
  const seat = (ticket?: Ticket): Cents =>
    ticket?.status !== 'booked'
      ? 0
      : now - journey.bookedAt < DAY && ticket.departAt - now > 7 * DAY
        ? ticket.fareCents
        : Math.round(
            ticket.fareCents *
              { economy: 0.25, premium: 0.5, business: 0.8, first: 0.9, charter: 0.6 }[ticket.cabin]
          );
  const { stay } = journey;
  const bed =
    stay?.status === 'booked' && stay.from - now > DAY && journey.out.status !== 'flown'
      ? stay.nightCents * stay.nights
      : 0;
  return seat(journey.out) + seat(journey.back) + bed;
}

export function callOffTrip(id: Id): Done<{ backCents: Cents }> {
  const journey = journeyOf(id);
  if (!journey || journey.status === 'done' || journey.status === 'cancelled')
    return no('This trip is over.');
  if (journey.out.status === 'left' || journey.back?.status === 'left') return no('You are on the plane.');
  const backCents = worthNow(journey);
  const { stay, payer } = journey;
  const bed =
    stay?.status === 'booked' && stay.from - clock.now() > DAY && journey.out.status !== 'flown'
      ? stay.nightCents * stay.nights
      : 0;
  giveBack(payer, journey.out.txnId, backCents - bed, `trip ${journey.code}`);
  if (bed) giveBack(payer, stay?.txnId, bed, stay!.place.name);
  for (const way of ['out', 'back'] as const) {
    unplan(id, way);
    tryService('passes')?.archive(passId(id, way));
  }
  outOfCalendar(journey);
  editJourney(id, (j) => {
    for (const ticket of [j.out, j.back])
      if (ticket && ticket.status !== 'flown') ticket.status = 'cancelled';
    if (j.stay) j.stay.status = 'cancelled';
    j.status = j.out.status === 'flown' ? 'there' : 'cancelled';
    if (j.status === 'there') delete j.back;
  });
  return { ok: true, backCents };
}

/** Somebody got off before the plane left: the seat is still theirs for as long as the gate is open. */
function lookAfter(now: Ms): void {
  const trip = currentTrip();
  for (const journey of journeys.get().items)
    for (const way of ['out', 'back'] as const) {
      const ticket = journey[way];
      if (ticket?.status !== 'left') continue;
      if (trip?.journey?.id === journey.id && !trip.turnedBack) continue;
      // Landed is settled by the arrival itself; this is for those who never took off.
      if (now > departure(ticket) + 5 * MINUTE && !trip?.turnedBack && isNear(goesTo(journey, way))) {
        landed(journey, way, now);
        continue;
      }
      editJourney(journey.id, (j) => void (j[way]!.status = 'booked'));
      plan(journeyOf(journey.id)!, way);
    }
}
const isNear = (place: Place): boolean => !currentTrip() && metresBetween(currentPlace(), place) < 500;

function landed(journey: Journey, way: Way, at: Ms): string {
  editJourney(journey.id, (j) => {
    j[way]!.status = 'flown';
    j.status = way === 'out' ? 'there' : 'done';
  });
  tryService('passes')?.archive(passId(journey.id, way));
  const place = currentPlace();
  const text =
    way === 'out'
      ? `It is ${timeOf(at, place.timezone)} in ${place.city || place.name}. Your phone shows the time here now.`
      : 'You are back.';
  const { visitId, to } = journey;
  record({
    text: `${playerName()} ${way === 'out' ? `arrived in ${to.city || to.name}` : `came back from ${to.city || to.name}`}.`,
    who: visitOf(visitId)?.withIds,
    weight: 0.15,
    at
  });
  return text;
}

/** Not let into the country: on the next plane back, the rest of the trip is gone, and the refusal stays on file. */
export function sentHome(reason: string): string {
  const trip = currentTrip();
  const journey = journeyOf(trip?.journey?.id);
  if (!trip || !journey || trip.journey?.way !== 'out') return '';
  const now = clock.now();
  const { country, passport: holder } = journey.entry;
  for (const way of ['out', 'back'] as const) {
    unplan(journey.id, way);
    tryService('passes')?.archive(passId(journey.id, way));
  }
  outOfCalendar(journey);
  editJourney(journey.id, (j) => {
    j.out.status = 'flown';
    if (j.back) j.back.status = 'cancelled';
    if (j.stay) j.stay.status = 'cancelled';
    j.status = 'done';
  });
  journeys.set((s) => {
    for (const permit of s.permits)
      if (permit.country === country && permit.passport === holder && permit.status === 'granted')
        Object.assign(permit, { status: 'refused', reason, answerAt: now });
  });
  const legs: Leg[] = [];
  let at = 0;
  const add = (kind: Leg['kind'], label: string, ms: Ms, path?: Leg['path']): void => {
    legs.push({ kind, label, from: at, to: at + ms, ...(path && { path }) });
    at += ms;
  };
  const land = journey.out.segments.at(-1)!;
  add('wait', `Held until the next flight, ${land.toCity} (${land.to})`, 3 * HOUR);
  for (const leg of trip.legs.filter(({ kind }) => kind === 'flight').reverse())
    add(
      'flight',
      `Flight back to ${trip.from.city || trip.from.name}`,
      leg.to - leg.from,
      leg.path?.toReversed()
    );
  embark({ mode: 'flight', legs, durationMs: at, fareCents: 0 }, trip.from, { turnedBack: true });
  return `${playerName()} was refused entry to ${theCountry(country)} at ${land.toCity} and put on the next plane back: ${reason}`;
}

/* ------------------------------------------------------- permits --------------------------------------------------- */

export function applyFor(journeyId: Id, purpose: string): Done<{ permit: Permit }> {
  const journey = journeyOf(journeyId);
  if (!journey) return no('This trip is gone.');
  const { country, need, passport: holder } = journey.entry;
  const procedure = procedureFor(need, country);
  if (!procedure) return no('You need no permit for this trip.');
  const now = clock.now();
  if (permitFor(country, now, holder)?.status === 'applied')
    return no('Your application is being looked at.');
  const paid = pay(journey.payer, procedure.feeCents, procedure.office, procedure.name);
  if (!paid.ok) return paid;
  const permit: Permit = {
    id: newId('permit'),
    passport: holder,
    country,
    name: procedure.name,
    office: procedure.office,
    purpose: purpose.trim().slice(0, 400) || journey.purpose,
    appliedAt: now,
    answerAt: now + chaos.float(...procedure.takes),
    status: 'applied'
  };
  journeys.set((s) => void s.permits.unshift(permit));
  schedule('journey.permit', { id: permit.id }, { at: permit.answerAt, key: `permit:${permit.id}` });
  return { ok: true, permit };
}

const OFFICER = `You are the consular officer who decides on one application for a permit to enter a country. Judge it as such an officer really does: is the reason believable and does it fit the traveller, will they go home again, is there a criminal record, a warrant, a public scandal that touches this country? A plain business trip or holiday of somebody with work, money and ties at home is granted. A reason that is missing, empty, contradictory or a joke is refused; so is somebody wanted by the police. granted: your decision. reason: one or two sentences in the official's dry voice, as printed on the letter.`;

async function decide(id: Id, at: Ms): Promise<{ retryIn: Ms } | undefined> {
  const permit = journeys.get().permits.find((one) => one.id === id);
  if (permit?.status !== 'applied') return undefined;
  const journey = journeys
    .get()
    .items.find(({ entry, status }) => entry.country === permit.country && status !== 'cancelled');
  const procedure = procedureFor(journey?.entry.need ?? 'visa', permit.country);
  const wanted = tryService('justice')?.wanted?.();
  let granted = !wanted;
  let reason = wanted ? 'The applicant is subject to an outstanding warrant.' : 'Approved.';
  if (procedure?.judged && !wanted) {
    if (!brainAvailable('react')) return { retryIn: 20 * MINUTE };
    try {
      const file = tryService('justice')?.file('police').slice(-6) ?? [];
      const said = await brain.json({
        task: 'journey.permit',
        lane: 'react',
        system: OFFICER,
        schema: z.object({ granted: z.boolean(), reason: z.string() }),
        maxTokens: 300,
        prompt: [
          worldBrief({ news: 5, at }),
          `Applicant: ${playerName()}, passport of ${countryName(permit.passport)}, lives in ${homePlace().city}, ${homePlace().country}.`,
          `For: ${countryName(permit.country)}, ${permit.name}.`,
          journey &&
            `Trip: ${dateTime(journey.out.departAt, journey.from.timezone)} to ${journey.to.city}, ${journey.back ? `back ${dateTime(journey.back.departAt, journey.to.timezone)}` : 'no return ticket'}${journey.stay ? `, hotel booked for ${journey.stay.nights} nights` : ''}.`,
          `Reason given: "${oneLine(permit.purpose) || 'none'}"`,
          file.length && `Police file:\n${file.map(({ text }) => `- ${oneLine(text)}`).join('\n')}`
        ]
          .filter(Boolean)
          .join('\n\n')
      });
      granted = said.granted;
      reason = oneLine(said.reason).slice(0, 400);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 15 * MINUTE };
      throw error;
    }
  }
  journeys.set((s) => {
    const one = s.permits.find((p) => p.id === id);
    if (!one) return;
    one.status = granted ? 'granted' : 'refused';
    one.answerAt = at;
    one.reason = reason;
    if (granted) one.validUntil = at + (procedure?.validDays ?? 90) * DAY;
  });
  notify({
    appId: 'outside',
    title: `${permit.name}: ${granted ? 'granted' : 'refused'}`,
    body: reason,
    path: journey ? `/travel/${journey.id}` : '/travel',
    group: `permit:${id}`,
    at
  });
  record({
    text: `${theCountry(permit.country).replace(/^the/, 'The')} ${granted ? 'granted' : 'refused'} ${playerName()} the ${permit.name}. ${reason}`,
    weight: 0.2,
    mine: true,
    at
  });
  return undefined;
}

/* ------------------------------------------------------ the world -------------------------------------------------- */

/** Appointments too far away to walk to, for which nothing is booked yet. */
export const farVisits = () =>
  visits().filter(
    (visit) =>
      visit.status === 'open' &&
      !visit.byVideo &&
      !visit.arrival &&
      metresBetween(visit.place, currentPlace()) > 200_000 &&
      !journeys.get().items.some((j) => j.visitId === visit.id && nextWay(j) === 'out')
  );

const away = (): boolean => !sameArea(currentPlace(), homePlace());

function brief(): string[] {
  const lines: string[] = [];
  const now = clock.now();
  const trip = currentTrip();
  const place = currentPlace();
  if (trip?.mode === 'flight')
    lines.push(
      `${playerName()} is in the air or at an airport on the way to ${trip.to.city || trip.to.name}, there at ${dateTime(trip.arriveAt, trip.to.timezone)} local time.`
    );
  else if (away())
    lines.push(
      `${playerName()} is not at home but in ${place.city || place.name}, ${place.country}. It is ${dateTime(now, place.timezone)} there. Whoever does not know that calls and writes by the clock at home.`
    );
  for (const journey of journeys
    .get()
    .items.filter((j) => nextWay(j) === 'out')
    .slice(0, 2))
    lines.push(
      `${playerName()} has booked a trip to ${journey.to.city || journey.to.name} for ${dateTime(journey.out.departAt, journey.from.timezone)}${journey.purpose ? `: ${oneLine(journey.purpose)}` : ''}.`
    );
  return lines;
}

/** A phone away from home shows the time of where it is. */
function followClock(): void {
  const { place, trip } = outside.get();
  const zone = place && away() ? place.timezone : null;
  if (!trip && here.get().timezone !== zone) here.set((s) => void (s.timezone = zone));
}

/** Whoever moves to another country still travels on the passport they came with. */
function keepPassport(): void {
  const home = player.get().me?.home.countryCode;
  if (home && !journeys.get().passport) setPassport(home);
}

export function startJourneys(): Unsubscribe[] {
  keepPassport();
  contributeBrief('journey', brief);
  followClock();
  return [
    outside.subscribe(followClock),
    player.subscribe(keepPassport),
    onTask('journey.step', ({ id, way, step: what }, task) => step(id, way, what, task.at)),
    onTask('journey.permit', ({ id }, task) => decide(id, task.at)),
    onArrival((place, at) => {
      // Caught at the passport desk: the police are called there.
      if (place.id.startsWith('airport:') && tryService('justice')?.wanted?.()) {
        tryService('justice')?.seen?.(place);
        return 'The officer at the passport desk looks at the screen for a long time and picks up the phone.';
      }
      const journey = journeys
        .get()
        .items.find((j) => (['out', 'back'] as const).some((way) => j[way]?.status === 'left'));
      if (!journey) return undefined;
      const way = journey.out.status === 'left' ? 'out' : 'back';
      return metresBetween(place, goesTo(journey, way)) < 3000 ? landed(journey, way, at) : undefined;
    })
  ];
}

/** Planes for a day, the jet among them when somebody can pay for one. */
export function planesFor(from: Place, to: GeoPlace, after: Ms): Flight[] {
  const now = clock.now();
  return flightsFor(from, to, Math.max(after, now + 75 * MINUTE), now);
}

export { lookAfter as settleJourneys };
export { charterFor, entryRule };
