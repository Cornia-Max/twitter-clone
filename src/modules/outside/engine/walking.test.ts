import { describe, expect, it } from 'vitest';
import { hoursText, openAt } from './hours';
import { sunPosition } from './sun';
import { localIso, parseLocal, spanText } from './localtime';
import { Obstacles } from './walking';
import type { Place } from '@/contracts/outside';
import type { Point } from './geo';

const block = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
  [x, y]
];

describe('solid buildings', () => {
  const town = new Obstacles();
  town.add('a', [block(0, 0, 20, 10)]);
  town.add('a', [block(0, 0, 20, 10)]);
  // A courtyard: walls with a hole one can stand in.
  town.add('b', [block(40, 0, 30, 30), block(50, 10, 10, 10)]);

  it('keeps every building once', () => expect(town.size).toBe(2));

  it('stops at walls and slides along them', () => {
    expect(town.blocked([10, 5])).toBe(true);
    expect(town.blocked([10, -1])).toBe(false);
    expect(town.blocked([55, 15])).toBe(false);
    let at: Point = [5, -2];
    for (let i = 0; i < 40; i++) at = town.step(at, [0.1, 0.15]);
    expect(at[1]).toBeLessThan(-0.4);
    expect(at[0]).toBeGreaterThan(8);
  });

  it('lets out whoever starts inside', () => {
    const at = town.free([10, 5]);
    expect(town.blocked(at)).toBe(false);
    expect(Math.hypot(at[0] - 10, at[1] - 5)).toBeLessThan(9);
  });

  it('finds a way around, never through', () => {
    const path = town.path([10, -5], [10, 15])!;
    expect(path.length).toBeGreaterThan(1);
    let from: Point = [10, -5];
    for (const to of path) {
      expect(town.clear(from, to)).toBe(true);
      from = to;
    }
    expect(from).toEqual([10, 15]);
    expect(town.path([10, -5], [30, -5])).toEqual([[30, -5]]);
    expect(town.path([-10, 5], [55, 15])).toBeNull();
  });

  it('sees as far as the next wall', () => {
    expect(town.sight([10, -5], 0, 30)).toBeCloseTo(5, 0);
    expect(town.sight([10, -5], Math.PI, 30)).toBe(30);
  });
});

describe('the sun', () => {
  it('stands where it really stands', () => {
    // Greenwich, summer solstice 2026, local noon: 90 - 51.48 + 23.44.
    const noon = sunPosition(Date.UTC(2026, 5, 21, 12, 2), 51.48, 0);
    expect(noon.altitude).toBeCloseTo(61.96, 1);
    expect(noon.azimuth).toBeCloseTo(180, 0);
    // San Francisco, 22 December: sunrise at 7:22, in the south-east.
    const rise = sunPosition(Date.UTC(2026, 11, 22, 15, 22), 37.77, -122.42);
    expect(Math.abs(rise.altitude + 0.8)).toBeLessThan(0.4);
    expect(rise.azimuth).toBeCloseTo(119.5, 0);
    expect(sunPosition(Date.UTC(2026, 11, 22, 8), 37.77, -122.42).altitude).toBeLessThan(-60);
    // South of the equator it passes through the north.
    expect(
      Math.cos((sunPosition(Date.UTC(2026, 11, 22, 2), -33.87, 151.2).azimuth * Math.PI) / 180)
    ).toBeGreaterThan(0);
  });
});

describe('clocks', () => {
  const zone = 'America/New_York';
  it('reads local times across daylight saving', () => {
    expect(parseLocal('2026-12-28T15:00', zone)).toBe(Date.UTC(2026, 11, 28, 20));
    expect(parseLocal('see you 2026-07-01 09:30 then', zone)).toBe(Date.UTC(2026, 6, 1, 13, 30));
    expect(parseLocal('next Tuesday', zone)).toBeNull();
    expect(localIso(Date.UTC(2026, 11, 28, 20), zone)).toBe('2026-12-28T15:00');
    expect(spanText(65 * 60_000)).toBe('1 hr 5 min');
  });

  it('keeps opening hours, also past midnight', () => {
    const place = (kind: Place['kind'], category: string): Place => ({
      id: `test:${category}`,
      name: category,
      kind,
      category,
      lat: 40.7,
      lon: -74,
      city: 'New York',
      region: 'New York',
      country: 'United States',
      countryCode: 'US',
      timezone: zone
    });
    const court = place('court', 'Courthouse');
    const at = (local: string): number => parseLocal(local, zone)!;
    expect(hoursText(court, at('2026-12-22T10:00'))).toMatchObject({ open: true, detail: 'Closes 4:30 PM' });
    expect(hoursText(court, at('2026-12-26T10:00'))).toMatchObject({
      open: false,
      detail: 'Opens 8:30 AM Mon'
    });
    expect(openAt(place('restaurant', 'Bar'), at('2026-12-26T00:30')).open).toBe(true);
    expect(openAt(place('home', 'Home'), at('2026-12-26T04:00'))).toEqual({ open: true });
  });
});
