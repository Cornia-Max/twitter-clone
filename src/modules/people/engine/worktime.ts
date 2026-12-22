import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { getPlayer } from '@/world/player';
import type { Ms } from '@/contracts/common';

/* Office time, in the time zone of the company. Everything is worked out from dates, never counted while the tab is open. */

export const OPENS = 9;
export const CLOSES = 18;
/** An hour of lunch is part of the nine. */
export const HOURS_PER_DAY = 8;
const PACE = HOURS_PER_DAY / (CLOSES - OPENS);

export interface Day {
  year: number;
  /** 1 to 12 */
  month: number;
  day: number;
}

export const homeZone = (): string =>
  getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

const formats = new Map<string, Intl.DateTimeFormat>();
function partsIn(at: Ms, zone: string): Day & { hour: number; minute: number } {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23'
    });
    formats.set(zone, format);
  }
  const found: Record<string, number> = {};
  for (const { type, value } of format.formatToParts(at)) found[type] = Number(value);
  return {
    year: found.year,
    month: found.month,
    day: found.day,
    hour: found.hour,
    minute: found.minute
  };
}

export const dayAt = (at: Ms, zone = homeZone()): Day => {
  const { year, month, day } = partsIn(at, zone);
  return { year, month, day };
};
export const hourAt = (at: Ms, zone = homeZone()): number => {
  const { hour, minute } = partsIn(at, zone);
  return hour + minute / 60;
};

/** The moment a wall clock in `zone` shows this hour of this day. */
export function momentOf({ year, month, day }: Day, hour: number, zone = homeZone()): Ms {
  const wanted = Date.UTC(year, month - 1, day) + hour * HOUR;
  let at = wanted;
  // Twice, because the offset may change between the guess and the answer (summer time).
  for (let i = 0; i < 2; i++) {
    const seen = partsIn(at, zone);
    at += wanted - Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute);
  }
  return at;
}

export function addDays({ year, month, day }: Day, days: number): Day {
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}
export const weekday = ({ year, month, day }: Day): number =>
  new Date(Date.UTC(year, month - 1, day)).getUTCDay();
export const daysBetween = (a: Day, b: Day): number =>
  Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY);

const nth = (year: number, month: number, day: number, n: number): number =>
  1 + ((day - weekday({ year, month, day: 1 }) + 7) % 7) + (n - 1) * 7;

/** Federal holidays on which banks and most offices are closed, on the day they are observed. */
export function holidayOn(date: Day): string | null {
  const { year, month, day } = date;
  const fixed: [number, number, string][] = [
    [1, 1, "New Year's Day"],
    [6, 19, 'Juneteenth'],
    [7, 4, 'Independence Day'],
    [11, 11, 'Veterans Day'],
    [12, 25, 'Christmas Day']
  ];
  const w = weekday(date);
  for (const [m, d, name] of fixed) {
    if (m === month && d === day && w !== 0 && w !== 6) return name;
    // Falls on a Sunday: the Monday after. Banks do not move Saturdays.
    const before = addDays(date, -1);
    if (w === 1 && before.month === m && before.day === d) return `${name} (observed)`;
  }
  const floating: [number, number, number, string][] = [
    [1, 1, 3, 'Martin Luther King Jr. Day'],
    [2, 1, 3, "Presidents' Day"],
    [9, 1, 1, 'Labor Day'],
    [10, 1, 2, 'Columbus Day'],
    [11, 4, 4, 'Thanksgiving']
  ];
  for (const [m, wd, n, name] of floating) if (month === m && day === nth(year, m, wd, n)) return name;
  if (month === 5 && w === 1 && day > 24) return 'Memorial Day';
  return null;
}

export const isWorkday = (date: Day): boolean => {
  const w = weekday(date);
  return w !== 0 && w !== 6 && !holidayOn(date);
};

export function addWorkdays(date: Day, days: number): Day {
  let result = date;
  const step = Math.sign(days);
  for (let left = Math.abs(days); left > 0;) {
    result = addDays(result, step);
    if (isWorkday(result)) left--;
  }
  return result;
}
/** The day itself, or the last working day before it. */
export const workdayUntil = (date: Day): Day => (isWorkday(date) ? date : addWorkdays(date, -1));
export const workdayFrom = (date: Day): Day => (isWorkday(date) ? date : addWorkdays(date, 1));

/** Hours of work that fit between two moments. */
export function hoursBetween(from: Ms, to: Ms, zone = homeZone()): number {
  if (to <= from) return 0;
  const last = dayAt(to, zone);
  let total = 0;
  for (let date = dayAt(from, zone), i = 0; i < 800; date = addDays(date, 1), i++) {
    if (isWorkday(date)) {
      const opens = Math.max(from, momentOf(date, OPENS, zone));
      const closes = Math.min(to, momentOf(date, CLOSES, zone));
      total += Math.max(0, closes - opens);
    }
    if (daysBetween(date, last) <= 0) break;
  }
  return (total / HOUR) * PACE;
}

/** When `hours` of work are done that begin at `from`. */
export function afterHours(from: Ms, hours: number, zone = homeZone()): Ms {
  let left = Math.max(0, hours) / PACE;
  let end = from;
  for (let date = dayAt(from, zone), i = 0; i < 800; date = addDays(date, 1), i++) {
    if (!isWorkday(date)) continue;
    const opens = Math.max(from, momentOf(date, OPENS, zone));
    const room = (momentOf(date, CLOSES, zone) - opens) / HOUR;
    if (room <= 0) continue;
    if (left <= room) return Math.round(opens + left * HOUR);
    left -= room;
    end = opens + room * HOUR;
  }
  return end;
}

export const isOfficeTime = (at: Ms, zone = homeZone()): boolean => {
  const hour = hourAt(at, zone);
  return hour >= OPENS && hour < CLOSES && isWorkday(dayAt(at, zone));
};

/** The same moment, or the beginning of the next working day plus a few minutes to sit down. */
export const nextOfficeTime = (at: Ms, zone = homeZone()): Ms =>
  isOfficeTime(at, zone) ? at : afterHours(at, 0.02, zone) + MINUTE;

/** Nobody writes in the middle of their night what can wait: the same moment, or the next morning where they live. */
export function awakeAt(at: Ms, zone = homeZone()): Ms {
  const hour = hourAt(at, zone);
  if (hour >= 7 && hour < 23.5) return at;
  const day = dayAt(at, zone);
  const minutes = Math.floor((at / MINUTE) % 97);
  return momentOf(hour >= 23.5 ? addDays(day, 1) : day, 7.25, zone) + minutes * MINUTE;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** 'Apr 4', 'Apr 4, 2026', 'Fri, Apr 4' */
export const dayText = (date: Day, options: { year?: boolean; weekday?: boolean } = {}): string =>
  `${options.weekday ? `${WEEKDAYS[weekday(date)]}, ` : ''}${MONTHS[date.month - 1]} ${date.day}${options.year ? `, ${date.year}` : ''}`;
export const dayKey = ({ year, month, day }: Day): string =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
export const parseDay = (key: string): Day | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  return match ? { year: +match[1], month: +match[2], day: +match[3] } : null;
};
export const sameDay = (a: Day, b: Day): boolean => dayKey(a) === dayKey(b);
