import { HOUR, MINUTE, SECOND, DAY } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { changeAt, nearestAirport } from './airports';
import { greatCircle, lonLat, metresBetween, pathLength, pointAlong } from './geo';
import type { Cents, GeoPlace, Ms } from '@/contracts/common';
import type { Airport } from './airports';
import type { LonLat, Spot } from './geo';
import type { Leg, Mode, TravelOption, Trip } from './types';

/** What the router knows about the way there. Null path and time: nobody could be asked, and we estimate. */
export interface Streets {
  /** False when no road leads there. */
  connected: boolean;
  metres: number;
  /** Driving on empty roads. */
  driveMs: Ms;
  path: LonLat[];
  foot?: { metres: number; path: LonLat[] };
}

const WALK = 1.35; // m/s
const RUN = 2.7;

/** The typical way is longer than the straight line, and long drives are faster than town traffic. */
export function estimateStreets(from: Spot, to: Spot): Streets {
  const crow = metresBetween(from, to);
  const metres = crow * (crow < 5000 ? 1.35 : crow < 60_000 ? 1.3 : 1.22);
  const kmh = 20 + 74 * (1 - Math.exp(-metres / 45_000));
  return {
    connected: true,
    metres,
    driveMs: (metres / 1000 / kmh) * HOUR,
    path: [lonLat(from), lonLat(to)]
  };
}

export function hourAt(at: Ms, timezone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      timeZone: timezone || 'UTC'
    }).formatToParts(at);
    const value = (type: string): number => Number(parts.find((part) => part.type === type)?.value ?? 0);
    return value('hour') + value('minute') / 60;
  } catch {
    return new Date(at).getUTCHours() + new Date(at).getUTCMinutes() / 60;
  }
}
export const isWeekend = (at: Ms, timezone: string): boolean =>
  ['Sat', 'Sun'].includes(
    new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timezone || 'UTC' }).format(at)
  );

/** How much longer than on empty roads a drive takes at this time of day. */
export function trafficAt(at: Ms, timezone: string): number {
  const hour = hourAt(at, timezone);
  if (isWeekend(at, timezone)) return hour > 10 && hour < 20 ? 1.25 : 1.05;
  const rush = (peak: number, width: number): number => Math.exp(-(((hour - peak) / width) ** 2));
  return 1.05 + 0.2 * Number(hour > 6 && hour < 21) + 0.45 * rush(8.3, 1.3) + 0.55 * rush(17.5, 1.6);
}

/** Fares relative to the United States. */
// prettier-ignore
const PRICE_LEVEL: Record<string, number> = {
  US: 1, CA: 0.9, GB: 1.1, IE: 1.05, CH: 1.7, NO: 1.4, DK: 1.3, SE: 1.05, FI: 1.05, IS: 1.4, DE: 1.05, FR: 0.95,
  NL: 1.1, BE: 1, AT: 0.95, IT: 0.85, ES: 0.7, PT: 0.55, GR: 0.55, PL: 0.45, CZ: 0.5, HU: 0.4, RO: 0.3, BG: 0.3,
  TR: 0.3, IL: 1, AE: 0.5, SA: 0.45, QA: 0.5, IN: 0.15, PK: 0.12, BD: 0.12, LK: 0.18, NP: 0.18, ID: 0.18, TH: 0.22,
  VN: 0.2, PH: 0.22, MY: 0.25, SG: 0.75, HK: 0.6, TW: 0.55, KR: 0.6, JP: 1, CN: 0.35, AU: 1.05, NZ: 0.95, ZA: 0.35,
  NG: 0.2, GH: 0.22, KE: 0.25, EG: 0.12, MA: 0.25, ET: 0.2, JM: 0.45, BS: 1, BB: 0.8, TT: 0.45, DO: 0.35, PR: 0.8,
  MX: 0.35, CO: 0.22, PE: 0.25, CL: 0.45, AR: 0.35, BR: 0.3, UY: 0.55, EC: 0.3, CR: 0.45, PA: 0.45, GT: 0.4
};
export const priceLevel = (countryCode: string): number => PRICE_LEVEL[countryCode.toUpperCase()] ?? 0.45;

/** Countries without passenger trains between towns. */
const NO_RAIL = new Set(
  'JM BS BB TT DO PR HT IS CY MT AE QA KW BH OM LB NP AF YE LY RW UG SO GT SV HN NI CR PA CO EC VE PY SR GY MU'.split(
    ' '
  )
);

const round = (cents: number, to: number): Cents => Math.max(to, Math.round(cents / to) * to);

export function cabFare(metres: number, rideMs: Ms, country: string): Cents {
  return round((450 + (metres / 1000) * 165 + (rideMs / MINUTE) * 45) * priceLevel(country), 5);
}

class Journey {
  legs: Leg[] = [];
  private at = 0;
  add(kind: Leg['kind'], label: string, durationMs: Ms, path?: LonLat[]): this {
    if (durationMs <= 0) return this;
    this.legs.push({ kind, label, from: this.at, to: this.at + durationMs, ...(path && { path }) });
    this.at += durationMs;
    return this;
  }
  get durationMs(): Ms {
    return this.at;
  }
  done(mode: Mode, fareCents: Cents): TravelOption {
    return { mode, legs: this.legs, durationMs: this.at, fareCents };
  }
}

/** Minutes until a cab is there: longer at night and in small places nobody could say, so it varies by the quarter hour. */
const pickupMs = (at: Ms, from: Spot, timezone: string): Ms => {
  const hour = hourAt(at, timezone);
  const r = rng(`cab:${from.lat.toFixed(3)},${from.lon.toFixed(3)}:${Math.floor(at / (15 * MINUTE))}`);
  return r.float(3, 8) * MINUTE + (hour < 5.5 || hour >= 23 ? 5 * MINUTE : 0);
};

/** Buses and trains sleep at night: the wait for the first one of the morning, or the usual one. */
function serviceWait(at: Ms, timezone: string, usual: Ms, firstHour = 5.2, lastHour = 0.5): Ms {
  const hour = hourAt(at, timezone);
  return hour >= lastHour && hour < firstHour ? (firstHour - hour) * HOUR + usual : usual;
}

/** Splits a street path so that the walk to the stop and from it are drawn as walks. */
function cut(path: LonLat[], from: number, to: number): LonLat[] {
  if (path.length < 2) return path;
  const start = pointAlong(path, from);
  const end = pointAlong(path, to);
  return [lonLat(start.at), ...path.slice(start.index, end.index), lonLat(end.at)];
}

const LANDING = 45 * MINUTE;

/** A few departures a day per route, at times that are the same whoever asks. */
export function nextDeparture(from: Airport, to: Airport, ready: Ms, offsetHours: number): Ms {
  const metres = metresBetween(from, to);
  const perDay = metres < 1_500_000 ? 7 : metres < 5_000_000 ? 4 : 2;
  const localDay = Math.floor((ready + offsetHours * HOUR) / DAY);
  for (let day = localDay; ; day++) {
    const r = rng(`flight:${from.code}${to.code}:${day}`);
    const times = Array.from({ length: perDay }, (_, i) => 6.2 + ((i + r.next()) * 16.5) / perDay)
      .map((hour) => Math.round((day * DAY + (hour - offsetHours) * HOUR) / (5 * MINUTE)) * 5 * MINUTE)
      .sort((a, b) => a - b);
    const next = times.find((time) => time >= ready);
    if (next !== undefined) return next;
  }
}

export const airTime = (metres: number): Ms => 0.5 * HOUR + (metres / 1000 / 840) * HOUR;

export function flightFare(metres: number, change: boolean, seed: string): Cents {
  const base = 6500 + (metres / 1000) * 8.5;
  return round(base * (change ? 0.92 : 1) * 1.35 * rng(`fare:${seed}`).float(0.85, 1.25), 100);
}

function flight(from: GeoPlace, to: GeoPlace, at: Ms): TravelOption | null {
  const a = nearestAirport(from);
  const b = nearestAirport(to);
  if (a.airport === b.airport || a.metres > 350_000 || b.metres > 350_000) return null;
  const change = changeAt(a.airport, b.airport);
  const international = a.airport.country !== b.airport.country;
  const offset = hourAt(at, from.timezone) - ((at / HOUR) % 24);
  const zone = offset > 14 ? offset - 24 : offset < -12 ? offset + 24 : offset;

  const toAirport = estimateStreets(from, a.airport);
  const fromAirport = estimateStreets(b.airport, to);
  const pickup = pickupMs(at, from, from.timezone);
  const drive = toAirport.driveMs * trafficAt(at, from.timezone);
  const atAirport = at + pickup + drive;
  const departure = nextDeparture(
    a.airport,
    change ?? b.airport,
    atAirport + (international ? 2 * HOUR : 75 * MINUTE),
    zone
  );
  const journey = new Journey()
    .add('wait', 'Waiting for the cab', pickup)
    .add('cab', `Cab to ${a.airport.code}`, drive, toAirport.path)
    .add('wait', `${a.airport.city} (${a.airport.code})`, departure - atAirport);
  if (change) {
    const first = metresBetween(a.airport, change);
    const second = metresBetween(change, b.airport);
    journey
      .add('flight', `${a.airport.code} to ${change.code}`, airTime(first), greatCircle(a.airport, change))
      .add('wait', `Connection in ${change.city} (${change.code})`, 2.2 * HOUR)
      .add('flight', `${change.code} to ${b.airport.code}`, airTime(second), greatCircle(change, b.airport));
  } else
    journey.add(
      'flight',
      `${a.airport.code} to ${b.airport.code}`,
      airTime(metresBetween(a.airport, b.airport)),
      greatCircle(a.airport, b.airport)
    );
  const landed = at + journey.durationMs;
  const last = fromAirport.driveMs * trafficAt(landed, to.timezone);
  journey
    .add('wait', `${b.airport.city} (${b.airport.code})`, international ? LANDING * 1.4 : LANDING * 0.6)
    .add('cab', `Cab from ${b.airport.code}`, last, fromAirport.path);
  const air = change
    ? metresBetween(a.airport, change) + metresBetween(change, b.airport)
    : metresBetween(a.airport, b.airport);
  return journey.done(
    'flight',
    flightFare(air, !!change, `${a.airport.code}${b.airport.code}${Math.floor(at / DAY)}`) +
      cabFare(toAirport.metres, drive, from.countryCode) +
      cabFare(fromAirport.metres, last, to.countryCode)
  );
}

/** Every sensible way to get from one place to another when leaving at a given moment. Pure: same input, same answer. */
export function planTrips(from: GeoPlace, to: GeoPlace, at: Ms, streets?: Streets): TravelOption[] {
  const way = streets ?? estimateStreets(from, to);
  const { timezone, countryCode } = from;
  const crow = metresBetween(from, to);
  const abroad = to.countryCode && countryCode && to.countryCode !== countryCode;
  // Without a router, a border or a very long way may be a sea.
  const byLand = way.connected && (!!streets || (!abroad && crow < 3_000_000) || crow < 300_000);
  const options: TravelOption[] = [];

  if (byLand) {
    const foot = way.foot ?? { metres: way.metres, path: way.path };
    if (foot.metres < 40_000)
      options.push(
        new Journey()
          .add('walk', `Walk to ${name(to)}`, (foot.metres / WALK) * SECOND, foot.path)
          .done('walk', 0)
      );
    if (foot.metres < 21_100 && foot.metres > 300)
      options.push(
        new Journey().add('run', `Run to ${name(to)}`, (foot.metres / RUN) * SECOND, foot.path).done('run', 0)
      );
    if (way.metres > 500 && way.metres < 160_000) {
      const wait = pickupMs(at, from, timezone);
      const ride = way.driveMs * trafficAt(at + wait, timezone);
      options.push(
        new Journey()
          .add('wait', 'Waiting for the cab', wait)
          .add('cab', `Cab to ${name(to)}`, ride, way.path)
          .done('cab', cabFare(way.metres, ride, countryCode))
      );
    }
    if (way.metres > 1200 && way.metres < 90_000) {
      const access = clamp(way.metres * 0.12, 250, 550);
      const ridden = Math.max(500, way.metres - 2 * access);
      const kmh = 15 + 27 * (1 - Math.exp(-ridden / 25_000));
      const changes = Math.min(2, Math.floor(ridden / 9000));
      const walk = (access / WALK) * SECOND;
      const share = access / way.metres;
      const wait = serviceWait(at + walk, timezone, 5 * MINUTE);
      options.push(
        new Journey()
          .add('walk', 'Walk to the stop', walk, cut(way.path, 0, share))
          .add('wait', wait > HOUR / 2 ? 'Waiting for the first service' : 'Waiting at the stop', wait)
          .add(
            'transit',
            changes
              ? `Public transport, ${changes === 1 ? '1 change' : `${changes} changes`}`
              : 'Public transport',
            (ridden / 1000 / kmh) * HOUR + changes * 6 * MINUTE,
            cut(way.path, share, 1 - share)
          )
          .add('walk', `Walk to ${name(to)}`, walk, cut(way.path, 1 - share, 1))
          .done('transit', round((225 + (way.metres / 1000) * 9) * priceLevel(countryCode), 5))
      );
    }
    if (
      way.metres > 45_000 &&
      way.metres < 2_000_000 &&
      !NO_RAIL.has(countryCode) &&
      !NO_RAIL.has(to.countryCode)
    ) {
      const kmh = (countryCode === 'US' || countryCode === 'CA' ? 78 : 105) + (way.metres > 200_000 ? 25 : 0);
      const access = 25 * MINUTE;
      const wait = serviceWait(at + access, timezone, 25 * MINUTE, 6);
      options.push(
        new Journey()
          .add('transit', 'To the station', access, cut(way.path, 0, 0.02))
          .add('wait', 'At the station', wait)
          .add('train', 'Train', (way.metres / 1000 / kmh) * HOUR, cut(way.path, 0.02, 0.98))
          .add('transit', `From the station to ${name(to)}`, access, cut(way.path, 0.98, 1))
          .done('train', round((600 + (way.metres / 1000) * 17) * priceLevel(countryCode), 50))
      );
    }
  }
  if (crow > 220_000 || (!byLand && crow > 30_000)) {
    const byAir = flight(from, to, at);
    if (byAir) options.push(byAir);
  }
  return options;
}

const name = (place: GeoPlace): string =>
  'name' in place && typeof place.name === 'string' ? place.name : place.city || 'the destination';

/** What a sensible person would take: the quickest way, unless walking costs only a few minutes more. */
export function bestOption(options: TravelOption[]): TravelOption | undefined {
  const quickest = [...options]
    .filter(({ mode }) => mode !== 'run')
    .sort((a, b) => a.durationMs - b.durationMs)[0];
  const walk = options.find(({ mode }) => mode === 'walk');
  return walk && quickest && walk.durationMs < quickest.durationMs + 8 * MINUTE ? walk : quickest;
}

/* ---------------------------------------------------- on the way --------------------------------------------------- */

export interface Whereabouts {
  at: Spot;
  heading: number;
  leg: Leg;
  legIndex: number;
  /** 0..1 of the current leg. */
  share: number;
  arrived: boolean;
}

/** Where a traveller is at any moment. A pure function of the timestamps, so closing the tab changes nothing. */
export function positionAt(trip: Pick<Trip, 'legs' | 'departAt' | 'from' | 'to'>, now: Ms): Whereabouts {
  const elapsed = Math.max(0, now - trip.departAt);
  const found = trip.legs.findIndex((leg) => elapsed < leg.to);
  const legIndex = found < 0 ? trip.legs.length - 1 : found;
  const leg = trip.legs[legIndex];
  const arrived = found < 0;
  if (arrived) return { at: trip.to, heading: 0, leg, legIndex, share: 1, arrived };
  const share = clamp((elapsed - leg.from) / (leg.to - leg.from), 0, 1);
  if (leg.path && leg.path.length > 1)
    return { ...pointAlong(leg.path, share), leg, legIndex, share, arrived };
  const before = trip.legs
    .slice(0, legIndex)
    .reverse()
    .find(({ path }) => path?.length)?.path;
  const at = before ? pointAlong(before, 1).at : { lat: trip.from.lat, lon: trip.from.lon };
  return { at, heading: 0, leg, legIndex, share, arrived };
}

/** The way back, from wherever they are now. A string says why it is not possible at this moment. */
export function turnBack(trip: Trip, now: Ms): TravelOption | string {
  if (trip.takenBy)
    return `You are in the back of the ${trip.takenBy.toLowerCase()}. It does not stop for you.`;
  if (trip.turnedBack) return 'You are already on your way back.';
  const { at, leg, legIndex, share, arrived } = positionAt(trip, now);
  if (arrived) return 'You have already arrived.';
  const moved = trip.legs.slice(0, legIndex + 1).some(({ kind }) => kind !== 'wait');
  if (!moved) return new Journey().done(trip.mode, 0);
  const elapsed = now - trip.departAt;

  if (trip.mode === 'walk' || trip.mode === 'run') {
    const path = [lonLat(at), ...cut(leg.path ?? [], 0, share).reverse()];
    return new Journey().add(trip.mode, `Back to ${trip.from.name}`, elapsed, path).done(trip.mode, 0);
  }
  if (trip.mode === 'flight') {
    const aloft = trip.legs.findIndex(({ kind }) => kind === 'flight');
    if (legIndex >= aloft) return 'Not from here. You can fly back once you have landed.';
    const ride = trip.legs.find(({ kind }) => kind === 'cab');
    if (!ride?.path) return new Journey().done('cab', 0);
    const ridden = leg === ride ? share : 1;
    const back = Math.max(MINUTE, (ride.to - ride.from) * ridden);
    const path = cut(ride.path, 0, ridden).reverse();
    return new Journey()
      .add('cab', `Cab back to ${trip.from.name}`, back, path)
      .done('cab', cabFare(pathLength(path), back, trip.from.countryCode));
  }
  // The stretches they covered, the other way round. Trains and buses have to be caught again.
  const covered = trip.legs.slice(0, legIndex + 1).filter(({ kind }) => kind !== 'wait');
  const journey = new Journey();
  if (trip.mode === 'transit') journey.add('wait', 'Waiting for the service back', 6 * MINUTE);
  if (trip.mode === 'train') journey.add('wait', 'Getting off, waiting for a train back', 35 * MINUTE);
  for (const past of covered.reverse()) {
    const part = past === leg ? share : 1;
    journey.add(
      past.kind,
      past.kind === 'walk' ? 'Walk back' : `Back to ${trip.from.name}`,
      (past.to - past.from) * part,
      past.path && cut(past.path, 0, part).reverse()
    );
  }
  const length = covered.reduce((sum, { path }) => sum + (path ? pathLength(path) : 0), 0);
  return journey.done(
    trip.mode,
    trip.mode === 'cab'
      ? round(
          ((length / 1000) * 165 + (journey.durationMs / MINUTE) * 45) * priceLevel(trip.from.countryCode),
          5
        )
      : Math.round(trip.fareCents * clamp(elapsed / trip.durationMs, 0.2, 1))
  );
}

/** Walkers can stop anywhere, cab passengers can get out. Everybody else has to wait for the next stop. */
export const canStopHere = (trip: Trip, now: Ms): boolean => {
  const { leg, arrived } = positionAt(trip, now);
  return !arrived && !trip.takenBy && (leg.kind === 'walk' || leg.kind === 'run' || leg.kind === 'cab');
};
