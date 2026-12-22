import { DAY } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/** Banking and state business days in the United States. */

const nth = (year: number, month: number, weekday: number, n: number): number => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
};
const last = (year: number, month: number, weekday: number): number => {
  const days = new Date(Date.UTC(year, month + 1, 0));
  return days.getUTCDate() - ((days.getUTCDay() - weekday + 7) % 7);
};

/** Federal Reserve holidays. One that falls on a Sunday is kept on Monday. */
export function isHoliday(year: number, month: number, day: number): boolean {
  const fixed: [number, number][] = [
    [0, 1],
    [5, 19],
    [6, 4],
    [10, 11],
    [11, 25]
  ];
  for (const [m, d] of fixed) {
    if (m === month && d === day) return true;
    if (m === month && d + 1 === day && new Date(Date.UTC(year, m, d)).getUTCDay() === 0) return true;
  }
  return (
    (month === 0 && day === nth(year, 0, 1, 3)) ||
    (month === 1 && day === nth(year, 1, 1, 3)) ||
    (month === 4 && day === last(year, 4, 1)) ||
    (month === 8 && day === nth(year, 8, 1, 1)) ||
    (month === 9 && day === nth(year, 9, 1, 2)) ||
    (month === 10 && day === nth(year, 10, 4, 4))
  );
}

/** Midnight UTC of the day `at` falls on. */
export const dayStart = (at: Ms): Ms => Math.floor(at / DAY) * DAY;

export function isBusinessDay(at: Ms): boolean {
  const date = new Date(at);
  const weekday = date.getUTCDay();
  return (
    weekday !== 0 && weekday !== 6 && !isHoliday(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
}

/** Midnight UTC of the nth business day after the day of `at`. Weekends count as the next business day. */
export function addBusinessDays(at: Ms, days: number): Ms {
  let day = dayStart(at);
  while (!isBusinessDay(day)) day += DAY;
  for (let left = days; left > 0;) {
    day += DAY;
    if (isBusinessDay(day)) left--;
  }
  return day;
}

/** Hours between UTC and US Eastern time on that date: 4 in summer, 5 in winter. */
export function easternOffset(at: Ms): number {
  const year = new Date(at).getUTCFullYear();
  const begins = Date.UTC(year, 2, nth(year, 2, 0, 2), 7);
  const ends = Date.UTC(year, 10, nth(year, 10, 0, 1), 6);
  return at >= begins && at < ends ? 4 : 5;
}

/** A moment as Dover's wall clock shows it, encoded as if it were UTC. */
export const toEastern = (at: Ms): Ms => at - easternOffset(at) * 3_600_000;
export const fromEastern = (wall: Ms): Ms => wall + easternOffset(wall + 5 * 3_600_000) * 3_600_000;
