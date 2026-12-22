import { clock, DAY, HOUR, MINUTE, SECOND, useNow } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

const EN = 'en-US';
const MONTH_DAY = new Intl.DateTimeFormat(EN, { month: 'short', day: 'numeric' });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat(EN, { month: 'short', day: 'numeric', year: 'numeric' });
const TIME = new Intl.DateTimeFormat(EN, { hour: 'numeric', minute: '2-digit' });
const FULL = new Intl.DateTimeFormat(EN, { dateStyle: 'medium', timeStyle: 'short' });
const SHORT_NUMBER = new Intl.NumberFormat(EN, {
  notation: 'compact',
  maximumFractionDigits: 1,
  roundingMode: 'trunc'
} as Intl.NumberFormatOptions);

/** 1234 → '1.2K', 12_345_678 → '12.3M'. Truncates like X and YouTube do, so 999,999 is '999.9K' and never '1M'. */
export const compact = (n: number): string => (Number.isFinite(n) ? SHORT_NUMBER.format(n) : '0');

/** 1234567 → '1,234,567'. */
export const count = (n: number): string => (Number.isFinite(n) ? Math.round(n).toLocaleString(EN) : '0');

/** plural(1, 'reply', 'replies') → '1 reply'; plural(2100, 'follower') → '2,100 followers'. */
export const plural = (n: number, word: string, many = `${word}s`): string =>
  `${count(n)} ${Math.round(n) === 1 ? word : many}`;

/** 1_500_000 → '1.5 MB'. Decimal units like the Hub, macOS and Android; `binary` gives GiB as in nvidia-smi. */
export function bytes(n: number, options: { binary?: boolean; digits?: number } = {}): string {
  const base = options.binary ? 1024 : 1000;
  const units = options.binary
    ? ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
    : ['B', 'kB', 'MB', 'GB', 'TB', 'PB'];
  let value = Math.max(0, Number.isFinite(n) ? n : 0);
  let unit = 0;
  while (unit < units.length - 1 && value >= base - (unit ? 0.05 : 0)) {
    value /= base;
    unit++;
  }
  const digits = unit === 0 ? 0 : (options.digits ?? (value >= 100 ? 0 : value >= 10 ? 1 : 2));
  return `${Number(value.toFixed(digits)).toLocaleString(EN)} ${units[unit]}`;
}

/** An elapsed time: 420 → '420ms', 65_000 → '1m 5s', 9_000_000 → '2h 30m', 'clock' style → '2:30:00'. */
export function duration(ms: number, style: 'short' | 'clock' | 'long' = 'short'): string {
  const total = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const seconds = Math.floor(total / SECOND);
  if (style === 'clock') {
    const two = (n: number): string => String(n).padStart(2, '0');
    const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
    return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
  }
  if (style === 'short' && total < SECOND) return `${Math.round(total)}ms`;
  const parts: [number, string, string][] = [
    [Math.floor(seconds / 86_400), 'd', 'day'],
    [Math.floor(seconds / 3600) % 24, 'h', 'hour'],
    [Math.floor(seconds / 60) % 60, 'm', 'minute'],
    [seconds % 60, 's', 'second']
  ];
  const first = parts.findIndex(([n]) => n > 0);
  if (first < 0) return style === 'long' ? '0 seconds' : '0s';
  return parts
    .slice(first, first + 2)
    .filter(([n], i) => i === 0 || n > 0)
    .map(([n, short, long]) => (style === 'long' ? plural(n, long) : `${n}${short}`))
    .join(' ');
}

export type TimeStyle = 'short' | 'long' | 'chat';

/**
 * How long ago something happened. `at` is a moment (epoch ms), not a length of time.
 * - `short` X and Discord timelines: 'now', '42s', '5m', '3h', 'Dec 3', 'Dec 3, 2024'
 * - `long`  GitHub, the Hub, YouTube: 'just now', '5 minutes ago', 'yesterday', '3 weeks ago', '2 years ago'
 * - `chat`  message lists: '10:32 AM', 'Yesterday', 'Mon', 'Dec 3', 'Dec 3, 2024'
 * Moments in the future read 'in 5m' / 'in 5 minutes'.
 */
export function timeAgo(at: Ms, options: { style?: TimeStyle; now?: Ms } = {}): string {
  const { style = 'short', now = clock.now() } = options;
  if (style === 'chat') return chatTime(at, now);
  const past = now - at;
  const age = Math.abs(past);
  const future = past < -SECOND;

  if (style === 'long') {
    const units: [number, string][] = [
      [MINUTE, 'minute'],
      [HOUR, 'hour'],
      [DAY, 'day'],
      [7 * DAY, 'week'],
      [30.44 * DAY, 'month'],
      [365.25 * DAY, 'year']
    ];
    const unit = units.findLast(([ms]) => age >= ms);
    if (!unit) return future ? 'in a moment' : 'just now';
    const n = Math.floor(age / unit[0]);
    if (unit[1] === 'day' && n === 1) return future ? 'tomorrow' : 'yesterday';
    return future ? `in ${plural(n, unit[1])}` : `${plural(n, unit[1])} ago`;
  }

  const wrap = (text: string): string => (future ? `in ${text}` : text);
  if (age < 2 * SECOND) return 'now';
  if (age < MINUTE) return wrap(`${Math.floor(age / SECOND)}s`);
  if (age < HOUR) return wrap(`${Math.floor(age / MINUTE)}m`);
  if (age < DAY) return wrap(`${Math.floor(age / HOUR)}h`);
  return shortDate(at, now);
}

const startOfDay = (at: Ms): Ms => new Date(at).setHours(0, 0, 0, 0);

function chatTime(at: Ms, now: Ms): string {
  const days = Math.round((startOfDay(now) - startOfDay(at)) / DAY);
  if (days <= 0) return timeOfDay(at);
  if (days === 1) return 'Yesterday';
  if (days < 7) return new Date(at).toLocaleDateString(EN, { weekday: 'short' });
  return shortDate(at, now);
}

/** 'Dec 3', with the year once it is not this year's. */
export const shortDate = (at: Ms, now: Ms = clock.now()): string =>
  (new Date(at).getFullYear() === new Date(now).getFullYear() ? MONTH_DAY : MONTH_DAY_YEAR).format(at);
/** '10:32 AM'. */
export const timeOfDay = (at: Ms): string => TIME.format(at).replace(/\u202f/g, ' ');
/** 'Dec 3, 2026, 10:32 AM'. */
export const fullDate = (at: Ms): string => FULL.format(at).replace(/\u202f/g, ' ');

/** A timestamp that keeps itself up to date; hovering shows the exact time. */
export function RelativeTime({
  at,
  style = 'short',
  className
}: {
  at: Ms;
  style?: TimeStyle;
  className?: string;
}): React.JSX.Element {
  const age = clock.now() - at;
  const now = useNow(age < MINUTE ? (style === 'short' ? SECOND : 10 * SECOND) : age < DAY ? MINUTE : HOUR);
  return (
    <time dateTime={new Date(at).toISOString()} title={fullDate(at)} className={className}>
      {timeAgo(at, { style, now: Math.max(now, clock.now()) })}
    </time>
  );
}
