import { describe, expect, it } from 'vitest';
import {
  addBusinessDays,
  endOfDay,
  holidayName,
  inNewYork,
  newYorkTime,
  nextOpen,
  sessionAt,
  tradingDay
} from './calendar';

const t = newYorkTime;
const ten = 10 * 60;

describe('exchange calendar', () => {
  it('knows New York time on both sides of a clock change', () => {
    expect(new Date(t(2026, 12, 22, 570)).toISOString()).toBe('2026-12-22T14:30:00.000Z');
    expect(new Date(t(2026, 7, 1, 570)).toISOString()).toBe('2026-07-01T13:30:00.000Z');
    expect(new Date(t(2026, 3, 8, 570)).toISOString()).toBe('2026-03-08T13:30:00.000Z');
    expect(inNewYork(t(2026, 11, 1, 570)).minute).toBe(570);
  });

  it('closes on holidays, also when they are observed on another day', () => {
    expect(holidayName(t(2026, 4, 3, ten))).toBe('Good Friday');
    expect(holidayName(t(2026, 11, 26, ten))).toBe('Thanksgiving Day');
    // The Fourth is a Saturday in 2026, Juneteenth a Saturday in 2027, New Year's Day a Saturday in 2028.
    expect(tradingDay(t(2026, 7, 3, ten))).toBeNull();
    expect(tradingDay(t(2027, 6, 18, ten))).toBeNull();
    expect(tradingDay(t(2027, 12, 31, ten))).not.toBeNull();
    expect(tradingDay(t(2026, 5, 25, ten))).toBeNull();
  });

  it('closes early before Christmas and after Thanksgiving', () => {
    expect(tradingDay(t(2026, 12, 24, ten))?.closeAt).toBe(t(2026, 12, 24, 13 * 60));
    expect(tradingDay(t(2026, 11, 27, ten))?.early).toBe(true);
    expect(tradingDay(t(2026, 12, 23, ten))?.early).toBe(false);
  });

  it('tells the sessions apart', () => {
    const at = (day: number, minute: number) => sessionAt(t(2026, 12, day, minute));
    expect(at(22, 3 * 60)).toBe('overnight');
    expect(at(22, 7 * 60)).toBe('pre');
    expect(at(22, 9 * 60 + 30)).toBe('regular');
    expect(at(22, 16 * 60)).toBe('post');
    expect(at(22, 20 * 60)).toBe('overnight');
    // Friday 18th at 8 pm the week is over; Sunday 20th at 8 pm the next one begins.
    expect(at(18, 21 * 60)).toBe('closed');
    expect(at(19, ten)).toBe('closed');
    expect(at(20, 19 * 60)).toBe('closed');
    expect(at(20, 20 * 60)).toBe('overnight');
    // Christmas is a Friday.
    expect(at(24, 21 * 60)).toBe('closed');
  });

  it('finds the next opening and the end of the day', () => {
    expect(nextOpen(t(2026, 12, 24, 14 * 60))).toBe(t(2026, 12, 28, 570));
    expect(nextOpen(t(2026, 12, 22, 600))).toBe(t(2026, 12, 22, 600));
    expect(endOfDay(t(2026, 12, 24, 14 * 60), false)).toBe(t(2026, 12, 28, 16 * 60));
    expect(endOfDay(t(2026, 12, 22, 600), true)).toBe(t(2026, 12, 22, 20 * 60));
  });

  it('counts settlement in business days', () => {
    expect(addBusinessDays(t(2026, 12, 23, ten), 1)).toBe(t(2026, 12, 24, ten));
    expect(addBusinessDays(t(2026, 12, 24, ten), 1)).toBe(t(2026, 12, 28, ten));
    expect(addBusinessDays(t(2026, 12, 18, ten), 5)).toBe(t(2026, 12, 28, ten));
  });
});
