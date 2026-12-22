import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

/** Numbers, sizes and times exactly as the Hub writes them. */

const three = (value: number): string => String(Number(value.toPrecision(3)));

/** 987, 1.59k, 24.5k, 134k, 1.54M */
export function short(n: number): string {
  if (n < 1000) return String(Math.round(n));
  for (const [unit, size] of [
    ['k', 1e3],
    ['M', 1e6],
    ['B', 1e9]
  ] as const)
    if (Number(three(n / size)) < 1000) return `${three(n / size)}${unit}`;
  return `${three(n / 1e12)}T`;
}

/** 728 Bytes, 1.57 kB, 4 GB */
export function fileSize(n: number): string {
  if (n < 1000) return `${n} Bytes`;
  for (const [unit, size] of [
    ['kB', 1e3],
    ['MB', 1e6],
    ['GB', 1e9],
    ['TB', 1e12]
  ] as const)
    if (Number(three(n / size)) < 1000) return `${three(n / size)} ${unit}`;
  return `${three(n / 1e15)} PB`;
}

/** 8B, 26.8M, 0.6B stays 0.6B as on the model page. */
export function paramCount(n: number): string {
  if (n >= 1e12) return `${three(n / 1e12)}T`;
  if (n >= 1e9) return `${n >= 1e10 ? Math.round(n / 1e9) : Number((n / 1e9).toFixed(n >= 2e9 ? 0 : 1))}B`;
  if (n >= 1e8) return `${Number((n / 1e9).toFixed(1))}B`;
  if (n >= 1e6) return `${three(n / 1e6)}M`;
  return n >= 1e3 ? `${three(n / 1e3)}k` : String(n);
}

const some = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** 'about 22 hours ago', '8 days ago', 'over 1 year ago' */
export function ago(at: Ms, now: Ms): string {
  const gone = Math.max(0, now - at);
  if (gone < 45_000) return 'less than a minute ago';
  if (gone < 45 * MINUTE) return `${some(Math.max(1, Math.round(gone / MINUTE)), 'minute')} ago`;
  if (gone < DAY) return `about ${some(Math.max(1, Math.round(gone / HOUR)), 'hour')} ago`;
  const days = Math.round(gone / DAY);
  if (days < 30) return `${some(days, 'day')} ago`;
  const months = Math.round(days / 30.4);
  if (days < 60) return `about ${some(Math.max(1, months), 'month')} ago`;
  if (months < 12) return `${some(months, 'month')} ago`;
  const years = Math.floor(days / 365);
  const rest = days / 365 - years;
  if (years < 1 || rest < 0.25) return `about ${some(Math.max(1, years), 'year')} ago`;
  return rest < 0.75 ? `over ${some(years, 'year')} ago` : `almost ${some(years + 1, 'year')} ago`;
}

const DATE = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const DATE_YEAR = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** In lists: relative for four weeks, then the date. */
export function listed(at: Ms, now: Ms): string {
  if (now - at < 28 * DAY) return ago(at, now);
  return (new Date(at).getFullYear() === new Date(now).getFullYear() ? DATE : DATE_YEAR).format(at);
}
export const dateOf = (at: Ms): string => DATE_YEAR.format(at);

export const plural = (n: number, word: string): string =>
  `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
