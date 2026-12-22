import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { SKY_LABEL, skyOf } from '@/os/shell/weather';
import type { Ms } from '@/contracts/common';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';

/** Local clock of a place, worked out from its midnights: they are known wherever the forecast is. */
export function offsetOf(midnight: Ms): Ms {
  const past = ((midnight % DAY) + DAY) % DAY;
  // Clocks run from 12 hours behind UTC to 14 ahead.
  return past === 0 ? 0 : past <= 12 * HOUR ? -past : DAY - past;
}

export function formatter(offset: Ms): {
  hour: (at: Ms) => string;
  time: (at: Ms) => string;
  weekday: (at: Ms, style?: 'short' | 'long') => string;
  date: (at: Ms) => string;
} {
  const make = (options: Intl.DateTimeFormatOptions): ((at: Ms) => string) => {
    const format = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
    return (at) => format.format(at + offset).replace(/\u202f/g, ' ');
  };
  const days = { short: make({ weekday: 'short' }), long: make({ weekday: 'long' }) };
  return {
    hour: make({ hour: 'numeric' }),
    time: make({ hour: 'numeric', minute: '2-digit' }),
    weekday: (at, style = 'short') => days[style](at),
    date: make({ month: 'short', day: 'numeric' })
  };
}

/* -------------------------------------------------------- units -------------------------------------------------- */

export interface Units {
  degrees: (celsius: number) => string;
  speed: (kph: number) => [string, string];
  distance: (km: number) => [string, string];
  pressure: (hpa: number) => [string, string];
}
export const unitsOf = (imperial: boolean): Units => ({
  // Never '-0°'.
  degrees: (c) => `${Math.round(imperial ? c * 1.8 + 32 : c) + 0}°`,
  speed: (kph) =>
    imperial ? [String(Math.round(kph / 1.609344)), 'mph'] : [String(Math.round(kph)), 'km/h'],
  distance: (km) => {
    const value = imperial ? km / 1.609344 : km;
    return [
      value < 10 ? String(Math.round(value * 10) / 10) : String(Math.round(value)),
      imperial ? 'mi' : 'km'
    ];
  },
  pressure: (hpa) =>
    imperial ? [(hpa * 0.0295299830714).toFixed(2), 'inHg'] : [String(Math.round(hpa)), 'hPa']
});

/* ------------------------------------------------------ sciences ------------------------------------------------ */

/** Magnus formula: the temperature at which this air would let go of its water. */
export function dewPoint(tempC: number, humidity: number): number {
  const g = Math.log(Math.max(1, humidity) / 100) + (17.62 * tempC) / (243.12 + tempC);
  return (243.12 * g) / (17.62 - g);
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
export const directionOf = (degrees: number): string =>
  COMPASS[Math.round((((degrees % 360) + 360) % 360) / 45) % 8];

/** Words of the Beaufort scale. */
export function windWord(kph: number): string {
  const steps: [number, string][] = [
    [2, 'Calm'],
    [12, 'Light'],
    [29, 'Moderate'],
    [50, 'Strong'],
    [75, 'Very strong'],
    [103, 'Storm']
  ];
  return steps.find(([below]) => kph < below)?.[1] ?? 'Violent storm';
}
export const uvWord = (uv: number): string =>
  uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme';
export const visibilityWord = (km: number): string =>
  km < 1 ? 'Very poor' : km < 4 ? 'Poor' : km < 10 ? 'Moderate' : km < 20 ? 'Good' : 'Excellent';

const LUNATION = 29.530588853 * DAY;
/** New moon of 6 January 2000, 18:14 UTC. */
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
/** 0 new, 0.5 full. Good to a few hours. */
export const moonPhase = (at: Ms): number =>
  ((((at - NEW_MOON) % LUNATION) + LUNATION) % LUNATION) / LUNATION;
export function moonWord(phase: number): string {
  const names = [
    'New moon',
    'Waxing crescent',
    'First quarter',
    'Waxing gibbous',
    'Full moon',
    'Waning gibbous',
    'Last quarter',
    'Waning crescent'
  ];
  // The four named moments last about a day each; the rest of the month lies between them.
  const near = Math.round(phase * 4) / 4;
  if (Math.abs(phase - near) < 0.02) return names[(near * 8) % 8];
  return names[Math.floor(phase * 4) * 2 + 1];
}

/* --------------------------------------------------------- text ------------------------------------------------- */

const WET = new Set(['rain', 'snow', 'storm']);

/** Hours from now on, the current one first. */
export const hoursFrom = (weather: WeatherNow, now: Ms, many = 24): WeatherNow['hourly'] =>
  weather.hourly.filter(({ at }) => at > now - HOUR).slice(0, many);

export function dayOf(weather: WeatherNow, now: Ms): WeatherNow['daily'][number] | undefined {
  return weather.daily.findLast(({ at }) => at <= now) ?? weather.daily[0];
}

/** The sky of most of the daylight that is left. The code of a whole day also counts its night. */
function skyAhead(weather: WeatherNow, now: Ms, until?: Ms): ReturnType<typeof skyOf> | undefined {
  const counts = new Map<ReturnType<typeof skyOf>, number>();
  const hours = hoursFrom(weather, now, 12).filter(({ at }) => until && at <= until);
  for (const { code } of hours) counts.set(skyOf(code), (counts.get(skyOf(code)) ?? 0) + 1);
  return hours.length < 3 ? undefined : [...counts].sort(([, a], [, b]) => b - a)[0][0];
}

/** Two or three sentences that say what the numbers say. */
export function brief(weather: WeatherNow, now: Ms, units: Units): string {
  const today = dayOf(weather, now);
  const show = formatter(offsetOf(weather.daily[0]?.at ?? 0));
  const evening = !weather.isDay && !!today?.sunsetAt && now > today.sunsetAt;
  const tomorrow = weather.daily.find(({ at }) => today && at > today.at);
  const lines: string[] = [];
  const day = evening ? tomorrow : today;
  const sky =
    (evening ? undefined : skyAhead(weather, now, today?.sunsetAt)) ?? (day ? skyOf(day.code) : 'clear');
  if (day)
    lines.push(
      `${evening ? 'Tomorrow' : 'Today'} will be ${SKY_LABEL[sky].toLowerCase()} with a high of ${units.degrees(day.maxC)} and a low of ${units.degrees(day.minC)}.`
    );
  const hours = hoursFrom(weather, now, 12);
  const wetNow = WET.has(skyOf(weather.code));
  const change = hours
    .slice(1)
    .find(({ code, precipProb }) =>
      wetNow ? !WET.has(skyOf(code)) && precipProb < 40 : WET.has(skyOf(code)) && precipProb >= 40
    );
  if (change)
    lines.push(
      wetNow
        ? `It should let up around ${show.hour(change.at)}.`
        : `${SKY_LABEL[skyOf(change.code)]} is likely around ${show.hour(change.at)}.`
    );
  else if (wetNow) lines.push('It stays wet for the next hours.');
  const from = weather.windDirection === undefined ? '' : ` from the ${directionOf(weather.windDirection)}`;
  if (weather.windKph >= 2) lines.push(`${windWord(weather.windKph)} wind${from}.`);
  return lines.join(' ');
}

/** Warnings that count now or soon, the worst first. Earthquakes of the past are not weather. */
export function alertsOf(hazards: HazardItem[], now: Ms): HazardItem[] {
  const weight = { extreme: 3, severe: 2, moderate: 1, minor: 0 };
  return hazards
    .filter((h) => h.kind !== 'quake' && (h.endsAt ?? h.startsAt + DAY) > now)
    .sort((a, b) => weight[b.severity] - weight[a.severity] || a.startsAt - b.startsAt);
}

export const STALE = 15 * MINUTE;
