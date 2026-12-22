import { clamp, rng } from '@/kernel/rng';
import type { Utility } from './providers';
import type { GeoPlace, Ms } from '@/contracts/common';

const DAY = 86_400_000;

/** Yearly mean and half the distance between summer and winter, °C. Everywhere else the latitude has to do. */
const NORMALS: [RegExp, number, number][] = [
  [/kingston|jamaica|portmore|montego/i, 28, 1.6],
  [/new york|brooklyn|queens|bronx/i, 13.2, 12],
  [/san francisco|oakland/i, 14.4, 2.9],
  [/los angeles|san diego|santa monica/i, 18.6, 4.4],
  [/london/i, 11.8, 7],
  [/toronto|montreal/i, 8.6, 13.5],
  [/vancouver|seattle/i, 11.2, 7.2],
  [/miami|tampa|orlando/i, 24.8, 4.6],
  [/chicago|detroit/i, 10.6, 13.6],
  [/austin|houston|dallas/i, 20.6, 9.2],
  [/singapore/i, 27.8, 0.8],
  [/lagos|accra/i, 27.4, 1.6],
  [/nairobi/i, 18.8, 1.8],
  [/johannesburg/i, 16.2, 5],
  [/sydney/i, 18.4, 5.4],
  [/delhi/i, 25.2, 9.8],
  [/tokyo/i, 16.2, 10.8],
  [/mexico city|ciudad de m/i, 17.2, 2.6],
  [/s\u00e3o paulo|sao paulo/i, 20.2, 3.2]
];

/** How warm a usual day of the year is there. */
export function usualC(place: Pick<GeoPlace, 'lat' | 'city'>, at: Ms): number {
  const known = NORMALS.find(([name]) => name.test(place.city));
  const width = Math.abs(place.lat);
  const mean = known?.[1] ?? 28 - 0.0074 * width * width;
  const swing = known?.[2] ?? clamp((width - 8) * 0.27, 0.8, 16);
  // Coldest around 20 January in the north, half a year later in the south.
  const season = -Math.cos((2 * Math.PI * (at / DAY - 19)) / 365.25);
  return mean + swing * season * (place.lat < 0 ? -1 : 1);
}

export interface Household {
  seed: string;
  place: GeoPlace;
  /** Real daily means that were seen, by day ('2026-12-22'). */
  seen: Record<string, number>;
  /** Cooks and heats with gas. */
  gas: boolean;
  /** Runs the company from here. */
  atHome: boolean;
}

export const dayKey = (at: Ms): string => new Date(at).toISOString().slice(0, 10);

/** Mean temperature of a day: as it really was where that is known, otherwise the season with its passing weather. */
export function meanC({ seed, place, seen }: Pick<Household, 'seed' | 'place' | 'seen'>, at: Ms): number {
  const known = seen[dayKey(at)];
  if (known !== undefined) return known;
  const spell = rng(`${seed}:weather:${Math.floor(at / (4 * DAY))}`).gauss(
    0,
    clamp(Math.abs(place.lat) * 0.06, 0.5, 3)
  );
  return usualC(place, at) + spell;
}

/** Electricity of a flat without heating and cooling, kWh a day. */
const BASE_KWH: Record<string, number> = {
  US: 11,
  CA: 11,
  AU: 11,
  JM: 5.6,
  TT: 9,
  BB: 7,
  NG: 3.2,
  KE: 2.6,
  GH: 3.2,
  IN: 3.4
};
const AC_SHARE: Record<string, number> = {
  US: 0.75,
  JM: 0.4,
  TT: 0.6,
  BB: 0.5,
  SG: 0.8,
  JP: 0.7,
  AU: 0.6,
  IN: 0.35
};

/** What one day at home uses, in kWh, therms or cubic metres. Servers are metered on top. */
export function dailyUse(home: Household, kind: Utility, day: Ms): number {
  const { seed, place, gas, atHome } = home;
  const code = place.countryCode.toUpperCase();
  const r = rng(`${seed}:${kind}:${Math.floor(day / DAY)}`);
  const size = rng(`${seed}:size`).float(0.78, 1.25);
  const weekend = [0, 6].includes(new Date(day).getUTCDay()) ? 1.12 : 1;
  const mood = clamp(r.gauss(1, 0.11), 0.65, 1.5);
  const outside = meanC(home, day);
  if (kind === 'electricity') {
    const cooling = Math.max(0, outside - 21.5) * 1.35 * (AC_SHARE[code] ?? 0.12);
    const heating = Math.max(0, 15 - outside) * (gas ? 0.09 : 0.24);
    return size * ((BASE_KWH[code] ?? 6.4) * mood * weekend + cooling + heating + (atHome ? 1.6 : 0));
  }
  if (kind === 'gas') return size * mood * (0.16 + Math.max(0, 16 - outside) * 0.085);
  if (kind === 'water') return size * mood * weekend * (atHome ? 0.27 : 0.24);
  return 0;
}

/** Turns therms and cubic metres into what the meter of that company counts. */
export function inUnit(quantity: number, kind: Utility, unit: string): number {
  if (kind === 'gas')
    return unit === 'kWh' ? quantity * 29.3 : unit === 'm\u00b3' ? quantity * 2.83 : quantity;
  if (kind === 'water') return unit === 'CCF' ? quantity / 2.832 : quantity;
  return quantity;
}

/** Whole period, day by day, so a bill and the chart beside it always agree. */
export function usedBetween(home: Household, kind: Utility, from: Ms, to: Ms): number {
  let total = 0;
  for (let day = Math.floor(from / DAY) * DAY; day < Math.floor(to / DAY) * DAY; day += DAY)
    total += dailyUse(home, kind, day);
  return total;
}

/* ---------------------------------------------------------- rent -------------------------------------------------- */

/** Monthly rent of a one-bedroom flat, dollars. */
const RENTS: [RegExp, number][] = [
  [/new york|manhattan/i, 3650],
  [/san francisco/i, 3250],
  [/brooklyn|boston|cambridge/i, 3100],
  [/los angeles|santa monica|san jose|oakland|san diego|miami/i, 2450],
  [/seattle|washington|london|singapore/i, 2250],
  [/austin|chicago|denver|toronto|vancouver|sydney|dublin|amsterdam/i, 1850],
  [/kingston/i, 780],
  [/montego|portmore|mandeville/i, 560],
  [/berlin|munich|paris|madrid|barcelona|tokyo|melbourne/i, 1350],
  [/lagos|abuja|nairobi|accra/i, 420],
  [/johannesburg|cape town|s\u00e3o paulo|sao paulo|mexico city/i, 620],
  [/mumbai/i, 650],
  [/delhi|bengaluru|bangalore/i, 380]
];
const RENT_IN: Record<string, number> = {
  US: 1450,
  CA: 1350,
  GB: 1150,
  IE: 1500,
  AU: 1450,
  DE: 850,
  FR: 800,
  ES: 850,
  NL: 1350,
  JM: 520,
  TT: 600,
  BB: 800,
  NG: 260,
  KE: 280,
  GH: 300,
  ZA: 480,
  IN: 230,
  SG: 2250,
  JP: 650,
  BR: 380,
  MX: 480
};

export const rentLevel = ({ city, countryCode }: Pick<GeoPlace, 'city' | 'countryCode'>): number =>
  RENTS.find(([name]) => name.test(city))?.[1] ?? RENT_IN[countryCode.toUpperCase()] ?? 700;

/** What a square foot of business space costs a year, dollars. */
export const spaceLevel = (
  place: Pick<GeoPlace, 'city' | 'countryCode'>,
  kind: 'office' | 'hall' | 'warehouse'
): number => Math.max(4, rentLevel(place) / 55) * { office: 1, hall: 0.55, warehouse: 0.38 }[kind];
