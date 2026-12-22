import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import {
  alertsOf,
  brief,
  dewPoint,
  directionOf,
  formatter,
  hoursFrom,
  moonPhase,
  moonWord,
  offsetOf,
  unitsOf,
  uvWord
} from './sky';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';

describe('weather', () => {
  it('reads the clock of a place from its midnight', () => {
    const utc = Date.UTC(2026, 11, 22);
    for (const hours of [-11, -8, -3.5, 0, 1, 5.5, 5.75, 9, 11])
      expect(offsetOf(utc - hours * HOUR)).toBe(hours * HOUR + 0);
    const tokyo = formatter(offsetOf(utc - 9 * HOUR));
    expect(tokyo.time(utc + 30 * 60_000)).toBe('9:30 AM');
    expect(tokyo.weekday(utc + 16 * HOUR, 'long')).toBe('Wednesday');
  });
  it('shows both systems of units', () => {
    const us = unitsOf(true);
    const eu = unitsOf(false);
    expect([us.degrees(20), eu.degrees(-0.3), us.degrees(-17.9)]).toEqual(['68°', '0°', '0°']);
    expect([us.speed(16.1), eu.speed(16.1)]).toEqual([
      ['10', 'mph'],
      ['16', 'km/h']
    ]);
    expect(us.pressure(1013.25)).toEqual(['29.92', 'inHg']);
    expect(eu.distance(4.26)).toEqual(['4.3', 'km']);
  });
  it('knows the dew point', () => {
    expect(dewPoint(20, 100)).toBeCloseTo(20, 1);
    expect(dewPoint(25, 50)).toBeCloseTo(13.9, 0);
  });
  it('names winds, sun and moon', () => {
    expect([directionOf(0), directionOf(359), directionOf(225), directionOf(-90)]).toEqual([
      'north',
      'north',
      'southwest',
      'west'
    ]);
    expect([uvWord(0), uvWord(6), uvWord(12)]).toEqual(['Low', 'High', 'Extreme']);
    // Full moon of 24 December 2026, 01:28 UTC; new moon of 9 December, 00:52 UTC.
    expect(moonPhase(Date.UTC(2026, 11, 24, 1, 28))).toBeCloseTo(0.5, 1);
    expect(moonWord(moonPhase(Date.UTC(2026, 11, 9, 1)))).toBe('New moon');
    expect([moonWord(0.1), moonWord(0.4), moonWord(0.9), moonWord(0.99)]).toEqual([
      'Waxing crescent',
      'Waxing gibbous',
      'Waning crescent',
      'New moon'
    ]);
  });
  const midnight = Date.UTC(2026, 5, 1);
  const now = midnight + 9.5 * HOUR;
  const day: WeatherNow = {
    tempC: 18,
    feelsLikeC: 18,
    humidity: 50,
    windKph: 20,
    windDirection: 270,
    code: 1,
    isDay: true,
    hourly: Array.from({ length: 48 }, (_, i) => ({
      at: midnight + i * HOUR,
      tempC: 15,
      code: i >= 14 && i < 18 ? 61 : 1,
      precipProb: i >= 14 && i < 18 ? 80 : 5
    })),
    daily: [0, 1].map((i) => ({
      at: midnight + i * DAY,
      minC: 10,
      maxC: 20 + i,
      code: 1,
      precipProb: 10,
      sunsetAt: midnight + i * DAY + 20 * HOUR
    }))
  };
  it('tells what is coming', () => {
    expect(hoursFrom(day, now)[0].at).toBe(midnight + 9 * HOUR);
    expect(brief(day, now, unitsOf(false))).toBe(
      'Today will be partly cloudy with a high of 20° and a low of 10°. Rain is likely around 2 PM. Moderate wind from the west.'
    );
    expect(brief({ ...day, isDay: false }, midnight + 21 * HOUR, unitsOf(false))).toMatch(
      /^Tomorrow .* high of 21°/
    );
    expect(brief({ ...day, code: 63 }, midnight + 15 * HOUR, unitsOf(false))).toContain('let up around 6 PM');
  });
  it('sorts warnings and drops what is over', () => {
    const h = (
      id: string,
      severity: HazardItem['severity'],
      endsAt?: number,
      kind: HazardItem['kind'] = 'alert'
    ): HazardItem => ({ id, kind, title: id, detail: '', severity, startsAt: now - HOUR, endsAt });
    expect(
      alertsOf(
        [
          h('a', 'minor'),
          h('b', 'extreme', now + 1),
          h('c', 'severe', now - 1),
          h('q', 'extreme', undefined, 'quake')
        ],
        now
      ).map(({ id }) => id)
    ).toEqual(['b', 'a']);
  });
});
