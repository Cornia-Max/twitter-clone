import { HOUR, MINUTE } from '@/kernel/clock';
import type { Ms } from '@/contracts/common';

const PARTS = {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23'
} as const;

/** How far a time zone is ahead of UTC at a moment. */
export function offsetAt(at: Ms, timezone: string): Ms {
  const parts = new Intl.DateTimeFormat('en-US', { ...PARTS, timeZone: timezone || 'UTC' }).formatToParts(at);
  const [year, month, day, hour, minute] = ['year', 'month', 'day', 'hour', 'minute'].map((type) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0)
  );
  return Date.UTC(year, month - 1, day, hour, minute) - Math.floor(at / MINUTE) * MINUTE;
}

/** '2026-12-28T15:00' on the clocks of a time zone. Null when it is no date. */
export function parseLocal(text: string, timezone: string): Ms | null {
  const [, y, mo, d, h, mi] = /(\d{4})-(\d{1,2})-(\d{1,2})[T ]+(\d{1,2}):(\d{2})/.exec(text) ?? [];
  if (!y) return null;
  const asUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi));
  if (Number(mo) > 12 || Number(d) > 31 || Number(h) > 24 || Number.isNaN(asUtc)) return null;
  // The offset is the one valid at that moment, which one only knows afterwards: look twice.
  const first = asUtc - offsetAt(asUtc, timezone);
  return asUtc - offsetAt(first, timezone);
}

/** 'Mon, Dec 28, 3:00 PM' */
export const dateTime = (at: Ms, timezone?: string): string =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone || undefined
  }).format(at);

export const timeOf = (at: Ms, timezone?: string): string =>
  new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone || undefined
  }).format(at);

/** '2026-12-28T15:00', for prompts. */
export function localIso(at: Ms, timezone: string): string {
  return new Date(at + offsetAt(at, timezone)).toISOString().slice(0, 16);
}

/** The first letter of a sentence. */
export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** 24 min, 1 hr 5 min, 2 days 3 hr: as a map app writes it. */
export function spanText(ms: Ms): string {
  const minutes = Math.max(1, Math.round(ms / MINUTE));
  if (minutes < 60) return `${minutes} min`;
  if (ms < 24 * HOUR) {
    const rest = minutes % 60;
    return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ''}`;
  }
  const hours = Math.round(minutes / 60);
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}${hours % 24 ? ` ${hours % 24} hr` : ''}`;
}
