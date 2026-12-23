import { getPlayer } from '@/world/player';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import type { GeoPlace } from '@/contracts/common';

/** One hit on OpenStreetMap, as `/api/mirror/places` gives it. */
export interface Spot {
  id: string;
  name: string;
  address: string;
  lat: number;
  lon: number;
  /** OpenStreetMap's own words, such as amenity = cafe. */
  key: string;
  value: string;
  city: string;
  region: string;
  country: string;
  countryCode: string;
  /** Hours, telephone and page, where the map knows them. */
  more?: { hours?: string; phone?: string; website?: string; cuisine?: string; picture?: string };
}

const known = new Map<string, Spot[]>();

/** Null when the search could not be asked at all: that is not "nothing found". */
export async function findSpots(
  query: string,
  options: { near?: { lat: number; lon: number }; radius?: number; bounded?: boolean; limit?: number } = {}
): Promise<Spot[] | null> {
  const { near, radius, bounded, limit = 12 } = options;
  const params = new URLSearchParams({
    q: query.trim(),
    limit: String(limit),
    ...(near && { lat: near.lat.toFixed(3), lon: near.lon.toFixed(3) }),
    ...(radius && { radius: radius.toFixed(3) }),
    ...(bounded && { bounded: '1' })
  });
  const key = params.toString().toLowerCase();
  const before = known.get(key);
  if (before) return before;
  if (!isOnline()) return null;
  try {
    const response = await fetch(`/api/mirror/places?${params}`);
    if (!response.ok) return null;
    const spots = (await response.json()) as Spot[];
    if (known.size > 80) known.clear();
    known.set(key, spots);
    return spots;
  } catch {
    return null;
  }
}

const REGIONS = /^(boundary|place)$/;

/** Free words the way a map takes them: towns and countries from anywhere, everything else from around here first. */
export async function searchAround(
  query: string,
  near: { lat: number; lon: number },
  limit = 12
): Promise<Spot[] | null> {
  const [anywhere, here] = await Promise.all([
    findSpots(query, { near, limit }),
    findSpots(query, { near, limit, bounded: true, radius: 0.3 })
  ]);
  if (!anywhere || !here) return anywhere ?? here;
  const first = anywhere.slice(0, 1).filter(({ key }) => REGIONS.test(key));
  const close = [...here].sort((a, b) => metresBetween(near, a) - metresBetween(near, b));
  const all = new Map([...first, ...close, ...anywhere].map((spot) => [spot.id, spot]));
  return [...all.values()].slice(0, limit);
}

/** Towns by name, best first. */
export async function findCities(query: string): Promise<GeoPlace[] | null> {
  const found = await mirror.searchPlace(query).catch(() => null);
  if (found?.length) return found;
  const spots = await findSpots(query, { limit: 8 });
  return (
    spots
      ?.filter(({ key }) => key === 'boundary' || key === 'place')
      .map((spot) => ({
        lat: spot.lat,
        lon: spot.lon,
        city: spot.name,
        region: spot.region === spot.name ? '' : spot.region,
        country: spot.country,
        countryCode: spot.countryCode,
        timezone: ''
      })) ?? null
  );
}

/** Where the player stands: the place they went to in the world, else home. */
export function standing(): { lat: number; lon: number; name: string; city: GeoPlace } | null {
  try {
    const now = tryService('outside')?.whereabouts();
    if (now && !now.travellingTo) {
      const { place } = now;
      return { lat: place.lat, lon: place.lon, name: place.city || place.name, city: place };
    }
  } catch {
    // Nobody has set out yet.
  }
  const home = getPlayer()?.home;
  return home ? { lat: home.lat, lon: home.lon, name: home.city || home.region, city: home } : null;
}

/** Great-circle distance in metres. */
export function metresBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
