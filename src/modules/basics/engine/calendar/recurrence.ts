import {
  addDays,
  addMonths,
  dayFrom,
  daysBetween,
  daysInMonth,
  dayText,
  monthStart,
  partsOfDay,
  startOfWeek,
  weekdayOf
} from '../time';
import type { Day } from '../time';

export interface Rule {
  freq: 'day' | 'week' | 'month' | 'year';
  every: number;
  /** Weekdays (0 Sunday) for weekly rules. */
  days?: number[];
  /** Monthly on the same weekday ("third Tuesday") instead of the same date. */
  byWeekday?: boolean;
  /** Last day it may fall on. */
  until?: Day;
  count?: number;
}

const nthOf = (day: Day): number => Math.ceil(partsOfDay(day)[2] / 7);
const isLast = (day: Day): boolean => {
  const [year, month, date] = partsOfDay(day);
  return date + 7 > daysInMonth(year, month);
};

/** The nth weekday of a month; `null` when a month has no fifth one. */
export function nthWeekday(year: number, month: number, weekday: number, nth: number): Day | null {
  const first = dayFrom(year, month, 1);
  if (nth < 0) {
    const last = dayFrom(year, month, daysInMonth(year, month));
    return addDays(last, -((weekdayOf(last) - weekday + 7) % 7) + (nth + 1) * 7);
  }
  const day = addDays(first, ((weekday - weekdayOf(first) + 7) % 7) + (nth - 1) * 7);
  return partsOfDay(day)[1] === month ? day : null;
}

/** The days a rule falls on, from the first one on. Days that do not exist (February 30) are left out, not moved. */
function* daysOf(first: Day, rule: Rule, from: Day): Generator<Day> {
  const every = Math.max(1, Math.floor(rule.every));
  // A rule that ends after a number of times has to be counted from its beginning.
  const skip = rule.count ? 0 : Math.max(0, daysBetween(first, from));
  if (rule.freq === 'day') {
    for (let i = Math.floor(skip / every); ; i++) yield addDays(first, i * every);
  } else if (rule.freq === 'week') {
    const week = startOfWeek(first, 1);
    const days = (rule.days?.length ? [...new Set(rule.days)] : [weekdayOf(first)])
      .map((d) => (d + 6) % 7)
      .sort((a, b) => a - b);
    for (let i = Math.floor(skip / 7 / every); ; i++)
      for (const d of days) {
        const day = addDays(week, i * every * 7 + d);
        if (day >= first) yield day;
      }
  } else {
    const [, month, date] = partsOfDay(first);
    const months = every * (rule.freq === 'year' ? 12 : 1);
    const nth = isLast(first) && nthOf(first) > 3 ? -1 : nthOf(first);
    for (let i = Math.max(0, Math.floor(skip / 31 / months)); i < 100_000; i++) {
      const [y, m] = partsOfDay(addMonths(monthStart(first), i * months));
      const day =
        rule.freq === 'month' && rule.byWeekday
          ? nthWeekday(y, m, weekdayOf(first), nth)
          : date <= daysInMonth(y, rule.freq === 'year' ? month : m)
            ? dayFrom(y, m, date)
            : null;
      if (day) yield day;
    }
  }
}

/** Start days between `from` and `to`, both included. */
export function occurrences(
  first: Day,
  rule: Rule | undefined,
  from: Day,
  to: Day,
  except: Day[] = []
): Day[] {
  if (!rule) return first >= from && first <= to ? [first] : [];
  const last = rule.until && rule.until < to ? rule.until : to;
  const found: Day[] = [];
  let n = 0;
  for (const day of daysOf(first, rule, from)) {
    if (day > last || (rule.count && ++n > rule.count) || found.length > 1500) break;
    if (day >= from && !except.includes(day)) found.push(day);
  }
  return found;
}

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const ORDINALS = ['', 'first', 'second', 'third', 'fourth'];

/** 'on the third Tuesday' */
export const weekdayInMonth = (day: Day): string =>
  `on the ${isLast(day) && nthOf(day) > 3 ? 'last' : ORDINALS[nthOf(day)]} ${NAMES[weekdayOf(day)]}`;

/** The rule in words, as the calendar shows it below the date. */
export function describeRule(rule: Rule, first: Day): string {
  const unit = { day: 'Daily', week: 'Weekly', month: 'Monthly', year: 'Annually' }[rule.freq];
  const start = rule.every > 1 ? `Every ${rule.every} ${rule.freq}s` : unit;
  const days = (rule.days?.length ? rule.days : [weekdayOf(first)])
    .slice()
    .sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  let when = '';
  if (rule.freq === 'week')
    when =
      days.join() === '1,2,3,4,5'
        ? rule.every > 1
          ? ' on weekdays'
          : ''
        : days.length === 7
          ? ' on all days'
          : ` on ${days.map((d) => NAMES[d]).join(', ')}`;
  else if (rule.freq === 'month')
    when = rule.byWeekday ? ` ${weekdayInMonth(first)}` : ` on day ${partsOfDay(first)[2]}`;
  else if (rule.freq === 'year') when = ` on ${dayText(first, { month: 'long', day: 'numeric' })}`;
  const weekdays = rule.freq === 'week' && days.join() === '1,2,3,4,5' && rule.every === 1;
  const head = weekdays ? 'Every weekday (Monday to Friday)' : `${start}${when}`;
  if (rule.count) return `${head}, ${rule.count} times`;
  return rule.until
    ? `${head}, until ${dayText(rule.until, { month: 'short', day: 'numeric', year: 'numeric' })}`
    : head;
}
