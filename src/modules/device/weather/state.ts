import { useEffect, useMemo } from 'react';
import { createSlice } from '@/kernel/slice';
import { clock, useNow } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import { player } from '@/world/player';
import { tryService } from '@/kernel/services';
import { metresBetween, standing } from '../shared/places';
import { STALE } from './sky';
import type { GeoPlace, Ms } from '@/contracts/common';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';

export type City = Pick<GeoPlace, 'lat' | 'lon' | 'city' | 'region' | 'country'>;

interface Reading {
  at: Ms;
  now: WeatherNow;
  hazards: HazardItem[];
}
export const weather = createSlice('device_weather', () => ({
  saved: [] as City[],
  recent: [] as City[],
  /** The last reading of each place, so that the app opens with something, also offline. */
  readings: {} as Record<string, Reading>
}));
const problems = createSlice(
  'device_weather_problems',
  () => ({ failed: {} as Record<string, Ms>, busy: {} as Record<string, true> }),
  {
    persist: false
  }
);

export const keyOf = ({ lat, lon }: Pick<City, 'lat' | 'lon'>): string =>
  `${lat.toFixed(2)},${lon.toFixed(2)}`;
export const samePlace = (a: City, b: City): boolean => metresBetween(a, b) < 15_000;

export function useHere(): City | null {
  // The home can change, and so can where the player is.
  player.use((s) => s.me?.home.lat);
  useNow(60_000);
  const here = standing();
  return here && { ...here.city, city: here.name };
}

/** Cities of appointments outside this area. */
export function plannedCities(here: City | null, now: Ms): { city: City; title: string; at?: Ms }[] {
  let visits: ReturnType<NonNullable<ReturnType<typeof tryService<'outside'>>>['visits']> = [];
  try {
    visits = tryService('outside')?.visits() ?? [];
  } catch {
    return [];
  }
  const out: { city: City; title: string; at?: Ms }[] = [];
  for (const { place, title, at, status } of visits) {
    if (status !== 'open' || (at && at < now) || !place.city) continue;
    if ((here && metresBetween(here, place) < 50_000) || out.some(({ city }) => samePlace(city, place)))
      continue;
    out.push({ city: place, title, at });
  }
  return out.slice(0, 3);
}

export function toggleSaved(city: City): boolean {
  const on = !weather.get().saved.some((other) => samePlace(other, city));
  const { lat, lon, region, country, city: name } = city;
  weather.set(
    (s) =>
      void (s.saved = on
        ? [...s.saved, { lat, lon, region, country, city: name }]
        : s.saved.filter((other) => !samePlace(other, city)))
  );
  return on;
}

export async function load(city: City, force = false): Promise<void> {
  const key = keyOf(city);
  const age = clock.now() - (weather.get().readings[key]?.at ?? 0);
  if ((age < STALE && !force) || problems.get().busy[key]) return;
  problems.set((s) => void (s.busy[key] = true));
  let early: HazardItem[] | undefined;
  try {
    if (!isOnline()) throw new Error('Offline');
    // Warnings come from slower offices: the forecast does not wait for them.
    void mirror.hazards(city.lat, city.lon).then(
      (hazards) => {
        const list = hazards.filter(({ kind }) => kind !== 'quake').slice(0, 12);
        early = list;
        weather.set((s) => void (s.readings[key] && (s.readings[key].hazards = list)));
      },
      () => undefined
    );
    const now = await mirror.weather(city.lat, city.lon);
    if (!now) throw new Error('No reading');
    weather.set((s) => {
      s.readings[key] = {
        at: clock.now(),
        now,
        hazards: early ?? s.readings[key]?.hazards ?? []
      };
      // Only places that somebody looks at are worth the storage.
      const old = Object.entries(s.readings).sort(([, a], [, b]) => b.at - a.at);
      for (const [place] of old.slice(16)) delete s.readings[place];
    });
    problems.set((s) => void delete s.failed[key]);
  } catch {
    problems.set((s) => void (s.failed[key] = clock.now()));
  } finally {
    problems.set((s) => void delete s.busy[key]);
  }
}

const WEATHER = new Set(['hurricane', 'storm', 'flood', 'heatwave', 'winter_storm', 'wildfire']);
/** What this world itself has going on near a city: the same storm that takes the power of a data centre there. */
export function worldWarnings({ lat, lon }: Pick<City, 'lat' | 'lon'>): HazardItem[] {
  const compute = tryService('compute');
  if (!compute) return [];
  const regions = new Map(compute.regions().map((region) => [region.id, region]));
  return compute.hazards({ active: true }).flatMap((h) => {
    const region = h.regionId ? regions.get(h.regionId) : undefined;
    if (h.source !== 'simulated' || !WEATHER.has(h.kind) || !region) return [];
    if (metresBetween(region, { lat, lon }) > 120_000) return [];
    const { id, title, detail, severity, startsAt, endsAt } = h;
    return [
      {
        id,
        kind: 'storm' as const,
        title,
        detail,
        severity,
        startsAt,
        endsAt,
        lat: region.lat,
        lon: region.lon
      }
    ];
  });
}

export function useReading(city: City | null): {
  reading?: Reading;
  failed: boolean;
  busy: boolean;
  reload: () => void;
} {
  const key = city ? keyOf(city) : '';
  const reading = weather.use((s) => s.readings[key]);
  const { failed, busy } = problems.use((s) => ({ failed: !!s.failed[key], busy: !!s.busy[key] }));
  const minute = Math.floor(useNow(60_000) / 60_000);
  useEffect(() => {
    if (city) void load(city);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all there is to know about the place
  }, [key, minute]);
  const own = useMemo(
    () => (key && city ? worldWarnings(city) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again with every minute
    [key, minute]
  );
  const whole = useMemo(
    () => reading && (own.length ? { ...reading, hazards: [...own, ...reading.hazards] } : reading),
    [reading, own]
  );
  return { reading: whole, failed, busy, reload: () => city && void load(city, true) };
}
