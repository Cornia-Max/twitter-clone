import { placesFromNominatim } from '@/modules/outside/engine/nominatim';
import type { FoundPlace } from '@/modules/outside/engine/nominatim';

interface Feature {
  properties?: Record<string, unknown>;
  geometry?: { coordinates?: unknown[] };
}

const TYPES: Record<string, string> = { N: 'node', W: 'way', R: 'relation' };

/**
 * The same question to Photon, the other public search of OpenStreetMap, from the parameters for Nominatim. Null for
 * what it cannot be asked: '[place=village]'.
 */
export function photonUrl(params: URLSearchParams): string | null {
  const q = params.get('q') ?? '';
  if (/^\[.*\]$/.test(q)) return null;
  const ask = new URLSearchParams({ q, limit: params.get('limit') ?? '12', lang: 'en' });
  const box = params.get('viewbox')?.split(',').map(Number);
  if (box) {
    const [west, north, east, south] = box;
    ask.set('lat', ((north + south) / 2).toFixed(2));
    ask.set('lon', ((east + west) / 2).toFixed(2));
    if (params.get('bounded')) ask.set('bbox', [west, south, east, north].join(','));
  }
  return `https://photon.komoot.io/api/?${ask}`;
}

/** What Photon answers, in the words of the first source. */
export function placesFromPhoton(raw: unknown): FoundPlace[] {
  const features = (raw as { features?: Feature[] } | null)?.features;
  if (!Array.isArray(features)) return [];
  return placesFromNominatim(
    features.map(({ properties: p = {}, geometry }) => ({
      osm_type: TYPES[String(p.osm_type)],
      osm_id: p.osm_id,
      lat: geometry?.coordinates?.[1],
      lon: geometry?.coordinates?.[0],
      category: p.osm_key,
      type: p.osm_value,
      name: p.name,
      address: {
        house_number: p.housenumber,
        road: p.street,
        suburb: p.district,
        city: p.city ?? (p.type === 'city' ? p.name : undefined),
        county: p.county,
        state: p.state,
        country: p.country,
        country_code: typeof p.countrycode === 'string' ? p.countrycode.toLowerCase() : undefined
      }
    }))
  );
}
