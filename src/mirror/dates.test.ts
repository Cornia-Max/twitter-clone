import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { weatherHere, worldDate, worldDates } from './dates';
import type { WeatherNow } from '@/contracts/mirror';

const START = Date.UTC(2026, 11, 22, 12);
beforeEach(() => {
  vi.useFakeTimers({ now: START });
  clock.resetOffset();
});
afterEach(() => {
  clock.resetOffset();
  vi.useRealTimers();
});

test('without a skip an answer stays the very same object', () => {
  const posts = [{ id: '1', createdAt: START }];
  expect(worldDates('x.post', 'x/posts', posts)).toBe(posts);
});

test('what was posted before a skip keeps its date, what is posted after it is as fresh as it really is', () => {
  const before = START - HOUR;
  vi.setSystemTime(START + MINUTE);
  clock.advance(7 * DAY);
  vi.setSystemTime(START + 11 * MINUTE);
  const posts = [
    { id: 'old', createdAt: before, quote: { createdAt: before - DAY } },
    { id: 'new', createdAt: START + 6 * MINUTE }
  ];
  const [old, fresh] = worldDates('x.post', 'x/posts', posts);
  expect(old).toEqual(posts[0]);
  expect(clock.now() - fresh.createdAt).toBe(5 * MINUTE);
  // The page compares by identity.
  expect(worldDates('x.post', 'x/posts', posts)).toBe(worldDates('x.post', 'x/posts', posts));
  expect(posts[1].createdAt).toBe(START + 6 * MINUTE);
});

test('a front page of today is as old as it really is, also after a week was skipped', () => {
  const list = [{ id: '1', at: START - 2 * HOUR }];
  clock.advance(7 * DAY);
  const [first] = worldDates('hackerNews', 'hackernews', list);
  expect(clock.now() - first.at).toBe(2 * HOUR);
  clock.advance(DAY);
  expect(clock.now() - worldDates('hackerNews', 'hackernews', list)[0].at).toBe(2 * HOUR);
});

test('dates written as text move too, other words stay', () => {
  clock.advance(DAY);
  vi.setSystemTime(START + HOUR);
  const text = JSON.stringify({
    pushed_at: new Date(START + 30 * MINUTE).toISOString(),
    created_at: '2020-01-02T03:04:05Z',
    name: '2026-12-22T12:30:00Z'
  });
  expect(JSON.parse(text, worldDate)).toEqual({
    pushed_at: new Date(START + DAY + 30 * MINUTE).toISOString(),
    created_at: '2020-01-02T03:04:05.000Z',
    name: '2026-12-22T12:30:00Z'
  });
});

test('the weather is that of the hour the world has reached, by day and by night', () => {
  const midnight = START - 12 * HOUR;
  const real = {
    tempC: 20,
    feelsLikeC: 22,
    code: 0,
    isDay: true,
    hourly: Array.from({ length: 168 }, (_, i) => ({ at: midnight + i * HOUR, tempC: i, code: i % 4 })),
    daily: Array.from({ length: 7 }, (_, i) => ({
      at: midnight + i * DAY,
      sunriseAt: midnight + i * DAY + 6 * HOUR,
      sunsetAt: midnight + i * DAY + 18 * HOUR
    }))
  } as unknown as WeatherNow;
  expect(weatherHere(real)).toBe(real);
  clock.advance(2 * DAY + 11 * HOUR);
  const soon = weatherHere(real);
  expect(soon.tempC).toBe(2 * 24 + 23);
  expect(soon.feelsLikeC).toBe(soon.tempC + 2);
  expect(soon.isDay).toBe(false);
  expect(Math.abs(soon.hourly[0].at - clock.now())).toBeLessThan(HOUR);
  clock.advance(30 * DAY);
  const later = weatherHere(real);
  expect(Math.abs(later.hourly[0].at - clock.now())).toBeLessThan(HOUR);
  expect(later.hourly.length).toBeGreaterThan(12);
  expect(later.isDay).toBe(false);
  expect(later.daily[0].sunriseAt).toBeGreaterThan(clock.now() - DAY);
});
