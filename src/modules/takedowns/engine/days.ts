import { DAY, HOUR } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/* Business days as American platforms count them: Monday to Friday, without federal holidays. */

const nth = (year: number, month: number, weekday: number, n: number): number => {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
};
const last = (year: number, month: number, weekday: number): number => {
  const end = new Date(Date.UTC(year, month + 1, 0));
  return end.getUTCDate() - ((end.getUTCDay() - weekday + 7) % 7);
};
const key = (year: number, month: number, day: number): string =>
  new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** A holiday on a Saturday is kept on Friday, one on a Sunday on Monday (5 U.S.C. 6103). */
function observed(year: number, month: number, day: number): string {
  const weekday = new Date(Date.UTC(year, month, day)).getUTCDay();
  return key(year, month, day + (weekday === 6 ? -1 : weekday === 0 ? 1 : 0));
}

const years = new Map<number, Set<string>>();
export function federalHolidays(year: number): Set<string> {
  let set = years.get(year);
  if (!set) {
    set = new Set([
      observed(year, 0, 1),
      key(year, 0, nth(year, 0, 1, 3)),
      key(year, 1, nth(year, 1, 1, 3)),
      key(year, 4, last(year, 4, 1)),
      observed(year, 5, 19),
      observed(year, 6, 4),
      key(year, 8, nth(year, 8, 1, 1)),
      key(year, 9, nth(year, 9, 1, 2)),
      observed(year, 10, 11),
      key(year, 10, nth(year, 10, 4, 4)),
      observed(year, 11, 25),
      // New Year's Day of the next year can be kept on 31 December.
      observed(year + 1, 0, 1)
    ]);
    years.set(year, set);
  }
  return set;
}

const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', dateStyle: 'short' });
/** Midnight UTC of the date it is in California, where all of these offices are: a day that has no clock changes. */
const dateOf = (at: Ms): Ms => Date.parse(`${pacific.format(at)}T00:00:00Z`);

function worked(date: Ms): boolean {
  const day = new Date(date);
  const weekday = day.getUTCDay();
  return (
    weekday !== 0 &&
    weekday !== 6 &&
    !federalHolidays(day.getUTCFullYear()).has(day.toISOString().slice(0, 10))
  );
}

export const isBusinessDay = (at: Ms): boolean => worked(dateOf(at));

/** The same time of day, that many business days later. The day itself never counts. */
export function addBusinessDays(at: Ms, days: number): Ms {
  const start = dateOf(at);
  let passed = 0;
  for (let left = days; left > 0;) if (worked(start + ++passed * DAY)) left--;
  const result = at + passed * DAY;
  // When the clocks change on the way, an hour around midnight decides which date it is.
  return result + Math.sign(start + passed * DAY - dateOf(result)) * HOUR;
}

export function businessDaysBetween(from: Ms, to: Ms): number {
  const [start, end] = [dateOf(from), dateOf(to)];
  let count = 0;
  for (let date = start + DAY; date <= end; date += DAY) if (worked(date)) count++;
  return count;
}
