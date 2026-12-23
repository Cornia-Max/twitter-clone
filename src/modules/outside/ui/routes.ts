import { currentPlace } from '../engine/state';
import type { Place, PlaceKind } from '@/contracts/outside';

/* In-app addresses. A place travels inside its link, so back, reload and links from other apps all work. */

const KINDS = new Set<string>([
  'home',
  'office',
  'datacenter',
  'bank',
  'court',
  'notary',
  'government',
  'cafe',
  'restaurant',
  'venue',
  'shop',
  'airport',
  'hotel',
  'street',
  'other'
]);

export const placePath = (place: Place): string => `/place?p=${encodeURIComponent(JSON.stringify(place))}`;
export const goPath = (place: Place): string => `/go?p=${encodeURIComponent(JSON.stringify(place))}`;
export const tripPath = (place: Place): string =>
  `/travel/new?p=${encodeURIComponent(JSON.stringify(place))}`;

export function placeIn(params: URLSearchParams): Place | null {
  const packed = params.get('p');
  if (packed)
    try {
      const place = JSON.parse(packed) as Place;
      return Number.isFinite(place.lat) && Number.isFinite(place.lon) && place.name ? place : null;
    } catch {
      return null;
    }
  // `/go?lat=&lon=&name=&kind=`, as other apps link here.
  const lat = Number(params.get('lat') ?? NaN);
  const lon = Number(params.get('lon') ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180)
    return null;
  const kind = params.get('kind') ?? '';
  const { city, region, country, countryCode, timezone } = currentPlace();
  return {
    id: params.get('id') ?? `link:${lat.toFixed(4)},${lon.toFixed(4)}`,
    name: params.get('name') ?? 'Dropped pin',
    kind: (KINDS.has(kind) ? kind : 'other') as PlaceKind,
    address: params.get('address') ?? undefined,
    category: params.get('category') ?? undefined,
    lat,
    lon,
    city: params.get('city') ?? city,
    region,
    country,
    countryCode,
    timezone: params.get('timezone') ?? timezone
  };
}
