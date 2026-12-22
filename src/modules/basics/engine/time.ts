import type { Ms } from '@/contracts/common';

/* Wall clocks and calendar days. A day is a string, '2026-03-29', so that it means the same in every time zone. */

export type Day = string;

export interface Wall {
  year: number;
  /** 1..12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

const formats = new Map<string, Intl.DateTimeFormat>();
function formatFor(zone: string): Intl.DateTimeFormat {
  let format = formats.get(zone);
  if (!format) {
    const fields = { year: 'numeric', month: 'numeric', day: 'numeric' } as const;
    const time = { hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' } as const;
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, era: 'short', ...fields, ...time });
    formats.set(zone, format);
  }
  return format;
}

export function wallAt(at: Ms, zone: string): Wall {
  const wall: Record<string, number> = {};
  for (const { type, value } of formatFor(zone).formatToParts(at)) wall[type] = Number(value);
  return wall as unknown as Wall;
}

/** Minutes the zone is ahead of UTC at that moment. */
export function offsetAt(at: Ms, zone: string): number {
  const { year, month, day, hour, minute, second } = wallAt(at, zone);
  return Math.round(
    (Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(at / 1000) * 1000) / 60_000
  );
}

/**
 * The moment a wall clock shows this time. In the hour that is skipped in spring it is the time an hour later, as every
 * clock and calendar does it; in the hour that happens twice in autumn it is the first one.
 */
export function momentOf(day: Day, minutes: number, zone: string): Ms {
  const naive = utcOf(day) + minutes * 60_000;
  const before = offsetAt(naive - 86_400_000, zone);
  const after = offsetAt(naive + 86_400_000, zone);
  const early = naive - before * 60_000;
  if (before === after || offsetAt(early, zone) === before) return early;
  const late = naive - after * 60_000;
  return offsetAt(late, zone) === after ? late : early;
}

export const utcOf = (day: Day): Ms => Date.parse(`${day}T00:00:00Z`);
export const dayOfUtc = (at: Ms): Day => new Date(at).toISOString().slice(0, 10);

const two = (n: number): string => String(n).padStart(2, '0');
export const dayFrom = (year: number, month: number, date: number): Day =>
  `${String(year).padStart(4, '0')}-${two(month)}-${two(date)}`;

export function dayAt(at: Ms, zone: string): Day {
  const { year, month, day } = wallAt(at, zone);
  return dayFrom(year, month, day);
}
export function minutesAt(at: Ms, zone: string): number {
  const { hour, minute } = wallAt(at, zone);
  return hour * 60 + minute;
}

export const addDays = (day: Day, n: number): Day => dayOfUtc(utcOf(day) + n * 86_400_000);
export const daysBetween = (from: Day, to: Day): number => Math.round((utcOf(to) - utcOf(from)) / 86_400_000);
/** 0 is Sunday. */
export const weekdayOf = (day: Day): number => new Date(utcOf(day)).getUTCDay();
export const partsOfDay = (day: Day): [number, number, number] =>
  day.split('-').map(Number) as [number, number, number];
export const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The same date `n` months on; the 31st becomes the last day where there is none. */
export function addMonths(day: Day, n: number): Day {
  const [year, month, date] = partsOfDay(day);
  const index = year * 12 + month - 1 + n;
  const y = Math.floor(index / 12);
  const m = (((index % 12) + 12) % 12) + 1;
  return dayFrom(y, m, Math.min(date, daysInMonth(y, m)));
}

export const startOfWeek = (day: Day, weekStart = 0): Day =>
  addDays(day, -((weekdayOf(day) - weekStart + 7) % 7));

export const monthStart = (day: Day): Day => `${day.slice(0, 7)}-01`;

/** The weeks a month is drawn in, without empty ones; `full` always gives six. */
export function monthGrid(day: Day, weekStart = 0, full = false): Day[][] {
  const first = monthStart(day);
  const start = startOfWeek(first, weekStart);
  const cells =
    daysBetween(start, first) + daysInMonth(...(partsOfDay(first).slice(0, 2) as [number, number]));
  return Array.from({ length: full ? 6 : Math.ceil(cells / 7) }, (_, week) =>
    Array.from({ length: 7 }, (__, i) => addDays(start, week * 7 + i))
  );
}

/** ISO week number; weeks belong to the year their Thursday is in. */
export function weekNumber(day: Day): number {
  const thursday = addDays(day, 3 - ((weekdayOf(day) + 6) % 7));
  return Math.floor(daysBetween(`${thursday.slice(0, 4)}-01-01`, thursday) / 7) + 1;
}

/** 'May 4', 'Monday, May 4, 2026' ... of a day, whatever zone the reader is in. */
export const dayText = (day: Day, options: Intl.DateTimeFormatOptions): string =>
  new Date(utcOf(day)).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });

export const clockText = (
  at: Ms,
  zone: string,
  options: { hour24?: boolean; short?: boolean } = {}
): string => {
  const { hour, minute } = wallAt(at, zone);
  return minutesText(hour * 60 + minute, options);
};

/** 545 → '9:05 AM'; short drops ':00', as calendars do. */
export function minutesText(minutes: number, { hour24 = false, short = false } = {}): string {
  const hour = Math.floor(minutes / 60) % 24;
  const minute = Math.floor(minutes) % 60;
  if (hour24) return `${two(hour)}:${two(minute)}`;
  const clock = `${hour % 12 || 12}${short && !minute ? '' : `:${two(minute)}`}`;
  return `${clock} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** 'GMT+5:30' */
export function offsetText(at: Ms, zone: string): string {
  const offset = offsetAt(at, zone);
  const minutes = Math.abs(offset);
  return `GMT${offset < 0 ? '-' : '+'}${two(Math.floor(minutes / 60))}${minutes % 60 ? `:${two(minutes % 60)}` : ''}`;
}

export const zoneName = (at: Ms, zone: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' })
    .formatToParts(at)
    .find(({ type }) => type === 'timeZoneName')?.value ?? zone;

export const cityOf = (zone: string): string => zone.split('/').at(-1)?.replace(/_/g, ' ') ?? zone;
