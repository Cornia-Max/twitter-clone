import { clock, DAY, HOUR } from '@/kernel/clock';
import type { WeatherNow } from '@/contracts/mirror';
import type { Kind } from './store';

/* The real world's dates, in this world. After a skip the two calendars differ: what was really posted ten minutes ago
   is ten minutes old here too, and what was posted before the skip keeps its date (clock.fromReal). Everything that
   comes out of the mirror passes through here, so nobody else has to think of it. */

const MOMENTS = new Set([
  'at',
  'createdAt',
  'publishedAt',
  'updatedAt',
  'releasedAt',
  'newestAt',
  'joinedAt',
  'startsAt',
  'endsAt',
  /** MirrorXProfile.older: compared with the posts that are shown. */
  'than'
]);

const seen = new WeakMap<object, unknown>();

function moved(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(moved);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      typeof inner === 'number' && MOMENTS.has(key) ? clock.fromReal(inner) : moved(inner)
    ])
  );
}

const later = <T extends { at: number }>(list: T[]): T[] =>
  list.map((one) => ({ ...one, at: clock.sameAge(one.at) }));

/** Prices of one trading day belong together: they are moved as a whole, or a skip would tear a hole into the chart. */
function chart(data: { bars: { at: number }[] } & object): unknown {
  return { ...(moved(data) as object), bars: later(data.bars) };
}

export function worldDates<T>(kind: Kind, path: string, data: T): T {
  if (!data || typeof data !== 'object' || !clock.history().length) return data;
  if (kind === 'weather' && 'hourly' in data) return weatherHere(data as unknown as WeatherNow) as T;
  // The front page of Hacker News is what is on it right now, and everything there is as old as it really is.
  if (kind === 'hackerNews' && Array.isArray(data)) return later(data) as T;
  if (path === 'quotes/history' && 'range' in data && (data.range === '1D' || data.range === '1W'))
    return chart(data as never) as T;
  if (!seen.has(data)) seen.set(data, moved(data));
  return seen.get(data) as T;
}

/** For JSON of real services that write their dates as text: `JSON.parse(body, worldDate)`. */
export function worldDate(key: string, value: unknown): unknown {
  if (typeof value !== 'string' || !clock.history().length) return value;
  if (!/(_at|At|[dD]ate|Modified)$/.test(key) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) return value;
  const at = Date.parse(value);
  return Number.isFinite(at) ? new Date(clock.fromReal(at)).toISOString() : value;
}

const forecasts = new WeakMap<object, { hour: number; weather: WeatherNow }>();

/**
 * The weather at the moment this world has reached: what is forecast for it as far as the forecast goes, afterwards the
 * last forecast days once more, by whole days, so that the sun does not rise at midnight.
 */
export function weatherHere(real: WeatherNow): WeatherNow {
  const now = clock.now();
  const hour = Math.floor(now / HOUR);
  const known = forecasts.get(real);
  if (known?.hour === hour) return known.weather;
  const end = real.hourly.at(-1)?.at;
  let weather = real;
  if (end !== undefined && now - Date.now() > HOUR / 2) {
    const days = Math.max(0, Math.ceil((now + DAY - end) / DAY)) * DAY;
    const later = <T extends number | undefined>(at: T): T => (at === undefined ? at : at + days) as T;
    const hourly = real.hourly.map((h) => ({ ...h, at: later(h.at) })).filter(({ at }) => at > now - HOUR);
    const daily = real.daily
      .map((d) => ({
        ...d,
        at: later(d.at),
        sunriseAt: later(d.sunriseAt),
        sunsetAt: later(d.sunsetAt)
      }))
      .filter(({ at }) => at > now - DAY);
    const [current] = hourly;
    const [today] = daily;
    if (current)
      weather = {
        ...real,
        tempC: current.tempC,
        feelsLikeC: current.tempC + (real.feelsLikeC - real.tempC),
        code: current.code,
        isDay:
          today?.sunriseAt && today.sunsetAt ? now >= today.sunriseAt && now < today.sunsetAt : real.isDay,
        hourly,
        daily
      };
  }
  forecasts.set(real, { hour, weather });
  return weather;
}
