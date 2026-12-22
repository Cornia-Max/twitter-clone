import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newYorkTime } from './calendar';
import { asLastSession, scattered, shifted, today } from './session';

beforeEach(() => {
  vi.useFakeTimers({ now: newYorkTime(2026, 12, 22, 10 * 60) });
  clock.resetOffset();
});
afterEach(() => {
  clock.resetOffset();
  vi.useRealTimers();
});

const start = newYorkTime(2026, 12, 22, 4 * 60);
const session = (): { at: number }[] =>
  Array.from({ length: Math.floor((Date.now() - start) / (5 * MINUTE)) + 1 }, (_, i) => ({
    at: clock.fromReal(start + i * 5 * MINUTE)
  }));

it('shows the real session as one day, however often time was skipped during it', () => {
  clock.advance(6 * DAY);
  vi.advanceTimersByTime(2 * HOUR);
  clock.advance(30 * DAY);
  vi.advanceTimersByTime(3 * HOUR);
  const bars = session();
  expect(bars.at(-1)!.at - bars[0].at).toBeGreaterThan(30 * DAY);
  const shown = asLastSession(bars, clock.now(), scattered);
  expect(shown.length).toBeGreaterThan(bars.length - 3);
  expect(shown.at(-1)!.at - shown[0].at).toBeLessThan(12 * HOUR);
  expect(shown[0].at).toBeGreaterThanOrEqual(today(clock.now()).from);
  expect(shown.at(-1)!.at).toBeLessThanOrEqual(clock.now());
  for (const [i, { at }] of shown.slice(1).entries()) expect(at - shown[i].at).toBeCloseTo(5 * MINUTE, -4);
});

it('puts bars that were moved as a whole on the last trading day as well', () => {
  vi.advanceTimersByTime(3 * HOUR);
  clock.advance(60 * DAY);
  const bars = [0, 1, 2].map((i) => ({ at: clock.sameAge(start + i * HOUR) }));
  const { from } = today(clock.now());
  expect(asLastSession(bars, clock.now(), shifted).map(({ at }) => Math.round((at - from) / HOUR))).toEqual([
    0, 1, 2
  ]);
});

it('leaves the day alone while nothing was skipped', () => {
  const bars = session();
  expect(asLastSession(bars, clock.now(), scattered)).toBe(bars);
});
