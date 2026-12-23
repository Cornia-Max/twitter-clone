import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { changeAt, nearestAirport } from '../airports';
import { metresBetween } from '../geo';
import { offsetAt } from '../localtime';
import { airTime, flightFare, nextDeparture } from '../travel';
import type { Cents, GeoPlace, Ms } from '@/contracts/common';
import type { Airport } from '../airports';

export type Cabin = 'economy' | 'premium' | 'business' | 'first' | 'charter';

export interface Segment {
  carrier: string;
  number: string;
  /** Airport codes and what their towns are called. */
  from: string;
  to: string;
  fromCity: string;
  toCity: string;
  departAt: Ms;
  arriveAt: Ms;
}

/** One way there that is on sale. */
export interface Flight {
  id: string;
  segments: Segment[];
  departAt: Ms;
  arriveAt: Ms;
  international: boolean;
  /** What each cabin costs. Missing: the plane has none. */
  fares: Partial<Record<Cabin, Cents>>;
}

export const CABIN: Record<Cabin, string> = {
  economy: 'Economy',
  premium: 'Premium economy',
  business: 'Business',
  first: 'First',
  charter: 'Private jet'
};

/** Who flies there: the airlines most of the traffic of a country is on. */
// prettier-ignore
const CARRIERS: Record<string, [name: string, code: string][]> = {
  US: [['United', 'UA'], ['Delta', 'DL'], ['American', 'AA']], GB: [['British Airways', 'BA'], ['Virgin Atlantic', 'VS']],
  JM: [['Caribbean Airlines', 'BW']], TT: [['Caribbean Airlines', 'BW']], BS: [['Bahamasair', 'UP']],
  CA: [['Air Canada', 'AC'], ['WestJet', 'WS']], DE: [['Lufthansa', 'LH']], FR: [['Air France', 'AF']],
  NL: [['KLM', 'KL']], ES: [['Iberia', 'IB']], IT: [['ITA Airways', 'AZ']], CH: [['SWISS', 'LX']],
  AT: [['Austrian', 'OS']], PT: [['TAP Air Portugal', 'TP']], IE: [['Aer Lingus', 'EI']], TR: [['Turkish Airlines', 'TK']],
  AE: [['Emirates', 'EK'], ['Etihad', 'EY']], QA: [['Qatar Airways', 'QR']], SA: [['Saudia', 'SV']],
  IN: [['Air India', 'AI'], ['IndiGo', '6E']], CN: [['Air China', 'CA'], ['China Eastern', 'MU']],
  HK: [['Cathay Pacific', 'CX']], JP: [['ANA', 'NH'], ['Japan Airlines', 'JL']], KR: [['Korean Air', 'KE']],
  SG: [['Singapore Airlines', 'SQ']], TH: [['Thai Airways', 'TG']], MY: [['Malaysia Airlines', 'MH']],
  ID: [['Garuda Indonesia', 'GA']], PH: [['Philippine Airlines', 'PR']], VN: [['Vietnam Airlines', 'VN']],
  AU: [['Qantas', 'QF']], NZ: [['Air New Zealand', 'NZ']], MX: [['Aeromexico', 'AM']], PA: [['Copa Airlines', 'CM']],
  CO: [['Avianca', 'AV']], BR: [['LATAM', 'LA'], ['GOL', 'G3']], CL: [['LATAM', 'LA']], PE: [['LATAM', 'LA']],
  AR: [['Aerolineas Argentinas', 'AR']], KE: [['Kenya Airways', 'KQ']], ET: [['Ethiopian Airlines', 'ET']],
  ZA: [['South African Airways', 'SA'], ['Airlink', '4Z']], EG: [['EgyptAir', 'MS']], MA: [['Royal Air Maroc', 'AT']],
  SE: [['SAS', 'SK']], DK: [['SAS', 'SK']], NO: [['Norwegian', 'DY'], ['SAS', 'SK']], FI: [['Finnair', 'AY']],
  PL: [['LOT', 'LO']], IS: [['Icelandair', 'FI']], GR: [['Aegean', 'A3']], IL: [['El Al', 'LY']]
};

const carrierOf = (from: Airport, to: Airport, seed: string): [string, string] => {
  const both = [...(CARRIERS[from.country] ?? []), ...(CARRIERS[to.country] ?? [])];
  // Inside one country nobody else may fly.
  const own = from.country === to.country ? CARRIERS[from.country] : both;
  return rng(`carrier:${seed}`).pick(own?.length ? own : [['Copa Airlines', 'CM'] as [string, string]]);
};

/** Late buyers pay more, and whoever plans ahead less. */
const urgency = (departAt: Ms, now: Ms): number => {
  const days = (departAt - now) / DAY;
  return days < 2 ? 1.7 : days < 7 ? 1.35 : days < 21 ? 1 : 0.85;
};

const LONG = 3_000_000;
const CONNECTION = 1.4 * HOUR;

/** The airports of a trip, or null when there is no point in flying. */
export function airportsFor(from: GeoPlace, to: GeoPlace): { a: Airport; b: Airport } | null {
  const a = nearestAirport(from);
  const b = nearestAirport(to);
  return a.airport === b.airport || a.metres > 350_000 || b.metres > 350_000
    ? null
    : { a: a.airport, b: b.airport };
}

function segment(from: Airport, to: Airport, departAt: Ms, carrier?: [string, string]): Segment {
  const seed = `${from.code}${to.code}${Math.round(departAt / MINUTE)}`;
  const [name, code] = carrier ?? carrierOf(from, to, seed);
  return {
    carrier: name,
    number: `${code} ${rng(`number:${from.code}${to.code}${new Date(departAt).getUTCHours()}`).int(100, 1999)}`,
    from: from.code,
    to: to.code,
    fromCity: from.city,
    toCity: to.city,
    departAt,
    arriveAt: Math.ceil((departAt + airTime(metresBetween(from, to))) / (5 * MINUTE)) * 5 * MINUTE
  };
}

const hoursOff = (at: Ms, zone: string): number => offsetAt(at, zone) / HOUR;

/**
 * What is on sale from `after` until the end of that day there and the day behind it: the same timetable as everywhere else
 * in this world, so that whoever looks twice sees the same planes.
 */
export function flightsFor(from: GeoPlace, to: GeoPlace, after: Ms, now: Ms, most = 5): Flight[] {
  const ends = airportsFor(from, to);
  if (!ends) return [];
  const { a, b } = ends;
  const change = changeAt(a, b);
  const zone = hoursOff(after, from.timezone);
  // Nobody knows the clock at the connection better than its longitude does.
  const between = change ? Math.round(change.lon / 15) : 0;
  const found: Flight[] = [];
  let ready = after;
  while (found.length < most) {
    const departAt = nextDeparture(a, change ?? b, ready, zone);
    if (departAt - after > 40 * HOUR) break;
    ready = departAt + MINUTE;
    const segments = [segment(a, change ?? b, departAt)];
    if (change)
      segments.push(
        segment(change, b, nextDeparture(change, b, segments[0].arriveAt + CONNECTION, between), [
          segments[0].carrier,
          segments[0].number.split(' ')[0]
        ])
      );
    const metres = change ? metresBetween(a, change) + metresBetween(change, b) : metresBetween(a, b);
    const id = `${a.code}${b.code}${Math.round(departAt / MINUTE)}`;
    const base = flightFare(metres, !!change, id) * urgency(departAt, now);
    const at = (factor: number): Cents => Math.round((base * factor) / 100) * 100;
    found.push({
      id,
      segments,
      departAt,
      arriveAt: segments.at(-1)!.arriveAt,
      international: a.country !== b.country,
      fares: {
        economy: at(1),
        ...(metres > LONG && { premium: at(1.75) }),
        business: at(metres > LONG ? 4 : 2.6),
        ...(metres > 2 * LONG && a.hub && b.hub && { first: at(7) })
      }
    });
  }
  return found;
}

/** A chartered jet leaves when its passenger does. It has to come from somewhere first. */
export function charterFor(from: GeoPlace, to: GeoPlace, wish: Ms, now: Ms): Flight | null {
  const ends = airportsFor(from, to);
  if (!ends) return null;
  const { a, b } = ends;
  const departAt = Math.ceil(Math.max(wish, now + 5 * HOUR) / (15 * MINUTE)) * 15 * MINUTE;
  const only = segment(a, b, departAt, ['Charter', 'N']);
  const hours = (only.arriveAt - only.departAt) / HOUR;
  // Paid by the hour, and the empty way back as well.
  const rate = hours > 5.5 ? 1_150_000 : 780_000;
  return {
    id: `jet${a.code}${b.code}${Math.round(departAt / MINUTE)}`,
    segments: [{ ...only, number: `N${rng(`tail:${a.code}${b.code}`).int(100, 999)}QS` }],
    departAt,
    arriveAt: only.arriveAt,
    international: a.country !== b.country,
    fares: { charter: Math.round((rate * Math.max(1.5, hours) * 1.6 + 900_000) / 10_000) * 10_000 }
  };
}
