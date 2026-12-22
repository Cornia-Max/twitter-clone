import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE } from '@/kernel/clock';
import { AIRPORTS, changeAt } from './airports';
import { metresBetween, pathLength } from './geo';
import {
  bestOption,
  canStopHere,
  estimateStreets,
  planTrips,
  positionAt,
  trafficAt,
  turnBack
} from './travel';
import type { Place } from '@/contracts/outside';
import type { TravelOption, Trip } from './types';

const at = (name: string, lat: number, lon: number, countryCode: string, timezone: string): Place => ({
  id: name,
  name,
  kind: 'street',
  lat,
  lon,
  city: name,
  region: '',
  country: countryCode,
  countryCode,
  timezone
});
const sf = at('Mission', 37.76, -122.42, 'US', 'America/Los_Angeles');
const downtown = at('Downtown', 37.79, -122.4, 'US', 'America/Los_Angeles');
const la = at('Los Angeles', 34.05, -118.24, 'US', 'America/Los_Angeles');
const berlin = at('Berlin', 52.52, 13.4, 'DE', 'Europe/Berlin');
const kingston = at('Kingston', 18.0, -76.79, 'JM', 'America/Jamaica');
const montego = at('Montego Bay', 18.47, -77.92, 'JM', 'America/Jamaica');
/** Tuesday, 11 AM in San Francisco. */
const NOON = Date.UTC(2026, 11, 22, 19, 0);

const by = (options: TravelOption[], mode: string): TravelOption | undefined =>
  options.find((option) => option.mode === mode);
const tripOf = (option: TravelOption, from: Place, to: Place): Trip => ({
  ...option,
  id: 't',
  from,
  to,
  departAt: NOON,
  arriveAt: NOON + option.durationMs
});

describe('ways to get somewhere', () => {
  it('takes as long as it takes, across a city', () => {
    const options = planTrips(sf, downtown, NOON);
    expect(options.map(({ mode }) => mode)).toEqual(['walk', 'run', 'cab', 'transit']);
    const walk = by(options, 'walk')!;
    // 3.8 km as the crow flies, about 5 km through the streets, a good hour on foot.
    expect(walk.durationMs).toBeGreaterThan(50 * MINUTE);
    expect(walk.durationMs).toBeLessThan(75 * MINUTE);
    expect(walk.fareCents).toBe(0);
    const cab = by(options, 'cab')!;
    expect(cab.durationMs).toBeGreaterThan(10 * MINUTE);
    expect(cab.durationMs).toBeLessThan(40 * MINUTE);
    expect(cab.fareCents).toBeGreaterThan(1000);
    expect(cab.fareCents).toBeLessThan(4000);
    const bus = by(options, 'transit')!;
    expect(bus.fareCents).toBeLessThan(400);
    expect(bus.durationMs).toBeGreaterThan(cab.durationMs);
  });

  it('joins the legs without gaps', () => {
    for (const option of [...planTrips(sf, downtown, NOON), ...planTrips(sf, berlin, NOON)]) {
      expect(option.legs[0].from).toBe(0);
      expect(option.legs.at(-1)!.to).toBeCloseTo(option.durationMs, 3);
      for (let i = 1; i < option.legs.length; i++) expect(option.legs[i].from).toBe(option.legs[i - 1].to);
    }
  });

  it('offers trains and planes between cities, and no train where there is none', () => {
    const far = planTrips(sf, la, NOON);
    expect(by(far, 'walk')).toBeUndefined();
    expect(by(far, 'cab')).toBeUndefined();
    expect(by(far, 'train')!.durationMs).toBeGreaterThan(5 * HOUR);
    expect(by(far, 'flight')!.durationMs).toBeGreaterThan(3 * HOUR);
    expect(by(planTrips(kingston, montego, NOON), 'train')).toBeUndefined();
  });

  it('flies across an ocean with a change where airlines have one', () => {
    const [flight, ...others] = planTrips(sf, berlin, NOON);
    expect(others).toEqual([]);
    expect(flight.mode).toBe('flight');
    expect(flight.legs.filter(({ kind }) => kind === 'flight')).toHaveLength(2);
    expect(flight.durationMs).toBeGreaterThan(14 * HOUR);
    expect(flight.durationMs).toBeLessThan(48 * HOUR);
    expect(planTrips(sf, berlin, NOON)).toEqual([flight]);
  });

  it('waits for the first service of the morning and for traffic', () => {
    const night = Date.UTC(2026, 11, 22, 10, 0); // 2 AM
    const wait = by(planTrips(sf, downtown, night), 'transit')!.legs[1];
    expect(wait.to - wait.from).toBeGreaterThan(2.5 * HOUR);
    const rush = Date.UTC(2026, 11, 23, 1, 30); // 5:30 PM
    expect(trafficAt(rush, sf.timezone)).toBeGreaterThan(trafficAt(night, sf.timezone) + 0.4);
  });

  it('does not walk where no road leads', () => {
    const island = { ...estimateStreets(sf, downtown), connected: false };
    expect(planTrips(sf, { ...downtown, countryCode: 'US' }, NOON, island)).toEqual([]);
  });

  it('prefers walking when it hardly costs time', () => {
    const corner = { ...sf, lat: sf.lat + 0.004 };
    expect(bestOption(planTrips(sf, corner, NOON))?.mode).toBe('walk');
    expect(bestOption(planTrips(sf, downtown, NOON))?.mode).toBe('cab');
  });

  it('knows its airports', () => {
    expect(AIRPORTS.length).toBeGreaterThan(200);
    for (const airport of AIRPORTS) {
      expect(airport.code).toMatch(/^[A-Z]{3}$/);
      expect(Number.isFinite(airport.lat) && Number.isFinite(airport.lon)).toBe(true);
    }
    const code = (wanted: string) => AIRPORTS.find((airport) => airport.code === wanted)!;
    expect(changeAt(code('SFO'), code('JFK'))).toBeNull();
    expect(changeAt(code('KIN'), code('HAN'))).not.toBeNull();
    expect(metresBetween(code('JFK'), code('LHR')) / 1000).toBeCloseTo(5540, -2);
  });
});

describe('on the way', () => {
  const cab = by(planTrips(sf, downtown, NOON), 'cab')!;
  const trip = tripOf(cab, sf, downtown);

  it('is a pure function of time', () => {
    const start = positionAt(trip, NOON);
    expect(start.leg.kind).toBe('wait');
    expect(metresBetween(start.at, sf)).toBeLessThan(1);
    const half = NOON + (cab.legs[1].from + cab.legs[1].to) / 2;
    const middle = positionAt(trip, half);
    expect(middle.share).toBeCloseTo(0.5, 5);
    expect(metresBetween(middle.at, sf)).toBeCloseTo(metresBetween(middle.at, downtown), -1);
    expect(positionAt(trip, trip.arriveAt + 1)).toMatchObject({ arrived: true, at: { lat: downtown.lat } });
  });

  it('turns back: the same way takes the same time, and the cab wants its money', () => {
    const now = NOON + cab.legs[1].from + 6 * MINUTE;
    const back = turnBack(trip, now);
    if (typeof back === 'string') throw new Error(back);
    expect(back.durationMs / MINUTE).toBeCloseTo(6, 0);
    expect(back.fareCents).toBeGreaterThan(0);
    expect(canStopHere(trip, now)).toBe(true);
    expect(canStopHere(trip, NOON + 1000)).toBe(false);

    const waiting = turnBack(trip, NOON + 1000);
    expect(waiting).toMatchObject({ durationMs: 0, fareCents: 0 });
  });

  it('cannot turn a plane around', () => {
    const flight = planTrips(sf, berlin, NOON)[0];
    const plane = tripOf(flight, sf, berlin);
    const aloft = flight.legs.find(({ kind }) => kind === 'flight')!;
    expect(typeof turnBack(plane, NOON + aloft.from + HOUR)).toBe('string');
    const before = turnBack(plane, NOON + aloft.from - 5 * MINUTE);
    expect(before).toMatchObject({ mode: 'cab' });
    // Over the pole and still in one piece.
    expect(pathLength(aloft.path!)).toBeGreaterThan(100_000);
  });
});
