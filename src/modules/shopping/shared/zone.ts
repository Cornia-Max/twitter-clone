import { DAY, HOUR } from '@/kernel/clock';
import { getPlayer } from '@/world/player';
import type { Ms } from '@/contracts/common';

export interface LocalDate {
  year: number;
  /** 1..12 */
  month: number;
  day: number;
  /** 0 Sunday .. 6 Saturday */
  weekday: number;
  /** Hours since midnight, with fractions. */
  hour: number;
}

export const homeZone = (): string =>
  getPlayer()?.home.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (zone: string): Intl.DateTimeFormat => {
  let format = formats.get(zone);
  if (!format)
    formats.set(
      zone,
      (format = new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric'
      }))
    );
  return format;
};

/** What the calendar and the clock on the wall say at a moment. */
export function localDate(at: Ms, zone = homeZone()): LocalDate {
  const parts = Object.fromEntries(
    formatOf(zone)
      .formatToParts(at)
      .map(({ type, value }) => [type, value])
  );
  const [year, month, day] = [Number(parts.year), Number(parts.month), Number(parts.day)];
  return {
    year,
    month,
    day,
    weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(),
    hour: Number(parts.hour) + Number(parts.minute) / 60 + Number(parts.second) / 3600
  };
}

/** `hour` o'clock, `days` calendar days after the day of `at`. Right across daylight saving changes. */
export function atHour(at: Ms, days: number, hour: number, zone = homeZone()): Ms {
  const { year, month, day } = localDate(at, zone);
  const wanted = Date.UTC(year, month - 1, day + days) + hour * HOUR;
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const seen = localDate(guess, zone);
    guess += wanted - (Date.UTC(seen.year, seen.month - 1, seen.day) + Math.round(seen.hour * 3600) * 1000);
  }
  return guess;
}

/** Whole calendar days from one moment to another. */
export function daysBetween(from: Ms, to: Ms, zone = homeZone()): number {
  const [a, b] = [localDate(from, zone), localDate(to, zone)];
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / DAY);
}

export const localText = (at: Ms, format: Intl.DateTimeFormatOptions, zone = homeZone()): string =>
  new Date(at).toLocaleString('en-US', { ...format, timeZone: zone });

/** 'Tomorrow, Dec 23', 'Today', 'Mon, Dec 28', as shops write it. */
export function dayText(at: Ms, now: Ms, zone = homeZone()): string {
  const date = localText(at, { month: 'short', day: 'numeric' }, zone);
  const days = daysBetween(now, at, zone);
  if (days === 0) return 'Today';
  if (days === 1) return `Tomorrow, ${date}`;
  return `${localText(at, { weekday: 'short' }, zone)}, ${date}`;
}

/** The n-th weekday of a month: the fourth Thursday of November. `n` = -1 is the last one. */
export function nthWeekday(year: number, month: number, weekday: number, n: number): number {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  }
  const last = new Date(Date.UTC(year, month, 0));
  return last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7);
}

/** `hour` o'clock on the n-th working day after a moment: banks move money on those only. */
export function businessDay(at: Ms, n: number, hour = 9, zone = homeZone()): Ms {
  let day = 0;
  for (let left = n; left > 0;) {
    day++;
    const { weekday } = localDate(atHour(at, day, 12, zone), zone);
    if (weekday !== 0 && weekday !== 6) left--;
  }
  return atHour(at, day, hour, zone);
}
