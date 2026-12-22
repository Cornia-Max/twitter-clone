import { DAY, HOUR } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/** Banking days in the United States. Banks, wires and the IRS all live on Eastern time. */

const nth = (year: number, month: number, weekday: number, n: number): number => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
};
const lastOf = (year: number, month: number, weekday: number): number => {
  const end = new Date(Date.UTC(year, month + 1, 0));
  return end.getUTCDate() - ((end.getUTCDay() - weekday + 7) % 7);
};

/** Hours between UTC and US Eastern time on that date: 4 in summer, 5 in winter. */
function easternOffset(at: Ms): number {
  const year = new Date(at).getUTCFullYear();
  const begins = Date.UTC(year, 2, nth(year, 2, 0, 2), 7);
  const ends = Date.UTC(year, 10, nth(year, 10, 0, 1), 6);
  return at >= begins && at < ends ? 4 : 5;
}

/** Wall clock in New York, encoded as if it were UTC. */
export const toEastern = (at: Ms): Ms => at - easternOffset(at) * HOUR;
export const fromEastern = (wall: Ms): Ms => wall + easternOffset(wall + 5 * HOUR) * HOUR;

/** A moment given by New York's calendar and clock. Days beyond the month roll over. */
export const eastern = (year: number, month: number, day: number, hour = 0, minute = 0): Ms =>
  fromEastern(Date.UTC(year, month, day, hour, minute));

export interface Day {
  year: number;
  month: number;
  day: number;
  weekday: number;
  hour: number;
}
export function dayOf(at: Ms): Day {
  const wall = new Date(toEastern(at));
  return {
    year: wall.getUTCFullYear(),
    month: wall.getUTCMonth(),
    day: wall.getUTCDate(),
    weekday: wall.getUTCDay(),
    hour: wall.getUTCHours()
  };
}

/** Federal Reserve holidays. One that falls on a Sunday is kept on Monday. */
export function isBankHoliday(at: Ms): boolean {
  const { year, month, day, weekday } = dayOf(at);
  const fixed: [number, number][] = [
    [0, 1],
    [5, 19],
    [6, 4],
    [10, 11],
    [11, 25]
  ];
  if (fixed.some(([m, d]) => m === month && (d === day || (d + 1 === day && weekday === 1)))) return true;
  return (
    (month === 0 && day === nth(year, 0, 1, 3)) ||
    (month === 1 && day === nth(year, 1, 1, 3)) ||
    (month === 4 && day === lastOf(year, 4, 1)) ||
    (month === 8 && day === nth(year, 8, 1, 1)) ||
    (month === 9 && day === nth(year, 9, 1, 2)) ||
    (month === 10 && day === nth(year, 10, 4, 4))
  );
}

export const isBankingDay = (at: Ms): boolean => {
  const { weekday } = dayOf(at);
  return weekday !== 0 && weekday !== 6 && !isBankHoliday(at);
};

/** The same New York day at another hour. */
export const atHour = (at: Ms, hour: number, minute = 0): Ms => {
  const { year, month, day } = dayOf(at);
  return eastern(year, month, day, hour, minute);
};

/** The nth banking day after the day of `at`, at that hour. 0: the same day, or the next one that is a banking day. */
export function addBankingDays(at: Ms, days: number, hour = 6): Ms {
  const { year, month, day } = dayOf(at);
  let offset = 0;
  const noon = (): Ms => eastern(year, month, day + offset, 12);
  while (!isBankingDay(noon())) offset++;
  for (let left = days; left > 0;) {
    offset++;
    if (isBankingDay(noon())) left--;
  }
  return eastern(year, month, day + offset, hour);
}

/** `months` later on that day of the month, or on the last one the month has. */
export function monthsLater(at: Ms, months: number, dayOfMonth = dayOf(at).day, hour = 0): Ms {
  const { year, month } = dayOf(at);
  const last = new Date(Date.UTC(year, month + months + 1, 0)).getUTCDate();
  return eastern(year, month + months, Math.min(dayOfMonth, last), hour);
}

/** Whole days between two moments, by New York's calendar. */
export const daysBetween = (from: Ms, to: Ms): number =>
  Math.floor(toEastern(to) / DAY) - Math.floor(toEastern(from) / DAY);

/** Wires sent before this leave the same day. */
export const WIRE_CUTOFF_HOUR = 16;
export function wireLeavesAt(now: Ms): Ms {
  return isBankingDay(now) && dayOf(now).hour < WIRE_CUTOFF_HOUR
    ? now
    : addBankingDays(isBankingDay(now) ? now : now - DAY, 1, 9);
}
