import { DAY, HOUR } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/** Trading days and hours of the New York exchanges, by their published rules. */
const ZONE = 'America/New_York';

interface Local {
  year: number;
  /** 1..12 */
  month: number;
  day: number;
  /** Minutes since midnight. */
  minute: number;
  /** 0 Sunday .. 6 Saturday */
  weekday: number;
}

const format = new Intl.DateTimeFormat('en-US', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  weekday: 'short'
});
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function inNewYork(at: Ms): Local {
  const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday)
  };
}

/** The moment it is this time in New York. */
export function newYorkTime(year: number, month: number, day: number, minute = 0): Ms {
  const guess = Date.UTC(year, month - 1, day, 0, minute);
  const seen = inNewYork(guess);
  const drift = Date.UTC(seen.year, seen.month - 1, seen.day, 0, seen.minute) - guess;
  const at = guess - drift;
  // Around a clock change the first guess can sit on the other side of it.
  const again = inNewYork(at);
  return at - (Date.UTC(again.year, again.month - 1, again.day, 0, again.minute) - guess);
}

const weekdayOf = (year: number, month: number, day: number): number =>
  new Date(Date.UTC(year, month - 1, day)).getUTCDay();
const nth = (year: number, month: number, weekday: number, n: number): number =>
  1 + ((7 + weekday - weekdayOf(year, month, 1)) % 7) + (n - 1) * 7;
const lastMonday = (year: number, month: number): number => {
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return days - ((weekdayOf(year, month, days) + 6) % 7);
};

function goodFriday(year: number): [number, number] {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const friday = new Date(Date.UTC(year, month - 1, day - 2));
  return [friday.getUTCMonth() + 1, friday.getUTCDate()];
}

const years = new Map<number, Map<string, string>>();

/** 'month-day' → name. A holiday on a Sunday moves to Monday, on a Saturday to Friday (New Year's Day does not). */
function holidaysOf(year: number): Map<string, string> {
  const known = years.get(year);
  if (known) return known;
  const list = new Map<string, string>();
  const fixed = (month: number, day: number, name: string, saturday = true): void => {
    const weekday = weekdayOf(year, month, day);
    if (weekday === 6 && !saturday) return;
    const date = new Date(Date.UTC(year, month - 1, day + (weekday === 0 ? 1 : weekday === 6 ? -1 : 0)));
    list.set(`${date.getUTCMonth() + 1}-${date.getUTCDate()}`, name);
  };
  fixed(1, 1, "New Year's Day", false);
  list.set(`1-${nth(year, 1, 1, 3)}`, 'Martin Luther King Jr. Day');
  list.set(`2-${nth(year, 2, 1, 3)}`, "Presidents' Day");
  list.set(goodFriday(year).join('-'), 'Good Friday');
  list.set(`5-${lastMonday(year, 5)}`, 'Memorial Day');
  fixed(6, 19, 'Juneteenth');
  fixed(7, 4, 'Independence Day');
  list.set(`9-${nth(year, 9, 1, 1)}`, 'Labor Day');
  list.set(`11-${nth(year, 11, 4, 4)}`, 'Thanksgiving Day');
  fixed(12, 25, 'Christmas Day');
  years.set(year, list);
  return list;
}

export function holidayName(at: Ms): string | undefined {
  const { year, month, day } = inNewYork(at);
  return holidaysOf(year).get(`${month}-${day}`);
}

export interface TradingDay {
  /** Early session, 7:00. */
  preAt: Ms;
  openAt: Ms;
  closeAt: Ms;
  /** End of the late session. */
  endAt: Ms;
  early: boolean;
}

/** The trading day on this New York date, or null when the exchanges stay closed. */
export function tradingDay(at: Ms): TradingDay | null {
  const { year, month, day, weekday } = inNewYork(at);
  const holidays = holidaysOf(year);
  if (weekday === 0 || weekday === 6 || holidays.has(`${month}-${day}`)) return null;
  const early =
    (month === 11 && holidays.has(`11-${day - 1}`) && weekday === 5) ||
    (month === 12 && day === 24) ||
    (month === 7 && day === 3);
  const time = (minute: number): Ms => newYorkTime(year, month, day, minute);
  return {
    preAt: time(7 * 60),
    openAt: time(9 * 60 + 30),
    closeAt: time(early ? 13 * 60 : 16 * 60),
    endAt: time(early ? 17 * 60 : 20 * 60),
    early
  };
}

export type Session = 'pre' | 'regular' | 'post' | 'overnight' | 'closed';

/**
 * Early and late sessions as brokers offer them. 'overnight' is the round-the-clock market for liquid shares, from
 * Sunday 8 pm to Friday 8 pm, with nights before a holiday closed.
 */
export function sessionAt(at: Ms): Session {
  const day = tradingDay(at);
  if (day) {
    if (at >= day.openAt && at < day.closeAt) return 'regular';
    if (at >= day.preAt && at < day.openAt) return 'pre';
    if (at >= day.closeAt && at < day.endAt) return 'post';
  }
  const { minute } = inNewYork(at);
  // The night belongs to the trading day it ends in.
  const morning = minute < 12 * 60 ? day : tradingDay(at + 12 * HOUR);
  return morning && (minute >= 20 * 60 || (minute < 12 * 60 && at < morning.preAt)) ? 'overnight' : 'closed';
}

/** The next regular opening, or `at` itself while the market is open. */
export function nextOpen(at: Ms): Ms {
  const today = tradingDay(at);
  if (today && at < today.closeAt) return Math.max(at, today.openAt);
  for (let i = 1; i < 12; i++) {
    const day = tradingDay(at + i * DAY);
    if (day) return day.openAt;
  }
  return at;
}

/** When an order placed now that is only good for the day runs out. */
export function endOfDay(at: Ms, extended: boolean): Ms {
  const day = tradingDay(nextOpen(at))!;
  return extended ? day.endAt : day.closeAt;
}

/** Moves on by business days, keeping the time of day. Used for settlement. */
export function addBusinessDays(at: Ms, days: number): Ms {
  let result = at;
  for (let left = days; left > 0;) {
    result += DAY;
    if (tradingDay(result)) left--;
  }
  return result;
}
