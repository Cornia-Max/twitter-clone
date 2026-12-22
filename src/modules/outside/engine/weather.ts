import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { sunPosition } from './sun';
import type { WeatherNow } from '@/contracts/mirror';
import type { Ms } from '@/contracts/common';
import type { Spot } from './geo';

export interface Sky {
  tempC?: number;
  /** WMO weather code. */
  code: number;
  /** 0..1 */
  clouds: number;
  rain: number;
  snow: number;
  fog: number;
  /** m/s */
  wind: number;
  azimuth: number;
  altitude: number;
}

const cache = new Map<string, { at: Ms; weather: WeatherNow | null }>();

export async function weatherAt({ lat, lon }: Spot): Promise<WeatherNow | null> {
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const known = cache.get(key);
  if (known && clock.now() - known.at < 20 * MINUTE && known.weather) return known.weather;
  const weather = await mirror.weather(lat, lon);
  cache.set(key, { at: clock.now(), weather });
  return weather;
}

export function skyFrom(weather: WeatherNow | null | undefined, at: Ms, spot: Spot): Sky {
  const sun = sunPosition(at, spot.lat, spot.lon);
  const hour = weather?.hourly.findLast((entry) => entry.at <= at && at - entry.at < 2 * HOUR);
  const code = hour?.code ?? weather?.code ?? 1;
  const heavy = [55, 65, 67, 82, 95, 96, 99].includes(code) ? 1 : [53, 63, 66, 81].includes(code) ? 0.6 : 0.3;
  const wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
  const white = (code >= 71 && code <= 77) || code === 85 || code === 86;
  return {
    ...sun,
    code,
    tempC: hour?.tempC ?? weather?.tempC,
    clouds: code === 0 ? 0.05 : code === 1 ? 0.2 : code === 2 ? 0.5 : 0.95,
    rain: wet ? heavy : 0,
    snow: white ? ([75, 86].includes(code) ? 1 : 0.5) : 0,
    fog: code === 45 || code === 48 ? 1 : 0,
    wind: (weather?.windKph ?? 8) / 3.6
  };
}

const WORDS: [number[], string][] = [
  [[0], 'clear'],
  [[1], 'mostly clear'],
  [[2], 'partly cloudy'],
  [[3], 'cloudy'],
  [[45, 48], 'fog'],
  [[51, 53, 55, 56, 57], 'drizzle'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'rain'],
  [[71, 73, 75, 77, 85, 86], 'snow'],
  [[95, 96, 99], 'thunderstorm']
];
export const skyWord = (code: number): string =>
  WORDS.find(([codes]) => codes.includes(code))?.[1] ?? 'cloudy';
