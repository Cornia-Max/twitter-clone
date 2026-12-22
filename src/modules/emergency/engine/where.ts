import { rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { getPlayer } from '@/world/player';
import type { GeoPlace, Id } from '@/contracts/common';
import type { Region } from '@/contracts/compute';
import type { Place } from '@/contracts/outside';
import type { Force } from '@/world/emergency-numbers';

const metres = (a: { lat: number; lon: number }, b: { lat: number; lon: number }): number => {
  const rad = Math.PI / 180;
  const x = (b.lon - a.lon) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6_371_000;
};
export { metres as metresBetween };

const NOWHERE: GeoPlace = {
  city: '',
  region: '',
  country: '',
  countryCode: 'US',
  lat: 0,
  lon: 0,
  timezone: 'UTC'
};

/** Where the phone is. Between two places it is still in the country it left. */
export function here(): Place {
  const place = tryService('outside')?.whereabouts().place;
  return place ?? { ...(getPlayer()?.home ?? NOWHERE), id: 'home', name: 'Home', kind: 'home' };
}
export const country = (): string => here().countryCode.toUpperCase();

/** Places a caller could mean, under the ids the call-taker's screen uses. */
export function knownPlaces(): Map<string, Place> {
  const now = here();
  const places = new Map<string, Place>([['caller_position', now]]);
  const outside = tryService('outside');
  const home = outside?.whereabouts().place.kind === 'home' ? now : undefined;
  if (home) places.set('home', home);
  else {
    const me = getPlayer();
    if (me) places.set('home', { ...me.home, id: 'home', name: 'Home', kind: 'home' });
  }
  const center = tryService('datacenter');
  const regions = tryService('compute')?.regions() ?? [];
  for (const site of center?.sites() ?? []) {
    if (site.status === 'closed' || site.kind === 'home') continue;
    const region = regions.find(({ id }) => id === site.regionId);
    if (!region) continue;
    places.set(`site_${places.size}`, {
      ...placeIn(region, now),
      id: site.id,
      name: site.name,
      kind: 'datacenter',
      category: 'Data center'
    });
  }
  for (const { id, kind, title, address, place } of tryService('local')?.premises() ?? [])
    places.set(`site_${places.size}`, {
      ...place,
      id,
      name: title,
      address,
      kind: kind === 'office' ? 'office' : 'other'
    });
  return places;
}

function placeIn(region: Region, near: GeoPlace): GeoPlace {
  return {
    city: region.city,
    region: '',
    country: new Intl.DisplayNames('en', { type: 'region' }).of(region.countryCode) ?? region.countryCode,
    countryCode: region.countryCode,
    lat: region.lat,
    lon: region.lon,
    timezone: near.timezone
  };
}

/** Somewhere the caller described and no map of theirs has: near them, as far as the call-taker can tell. */
export function describedPlace(id: Id, address: string): Place {
  const now = here();
  const r = rng(`described:${address.toLowerCase()}`);
  return {
    ...now,
    lat: now.lat + r.float(-0.009, 0.009),
    lon: now.lon + r.float(-0.009, 0.009),
    id: `reported:${id}`,
    name: address,
    address,
    kind: 'street',
    category: undefined
  };
}

const TAG: Record<Force, string> = {
  police: '[amenity=police]',
  fire: '[amenity=fire_station]',
  ambulance: '[amenity=hospital]'
};
const BASE: Record<Force, string> = {
  police: 'Police Station',
  fire: 'Fire Station',
  ambulance: 'Hospital'
};

/** The station they set out from: the real nearest one, or one somewhere in town when the map does not know. */
export async function baseOf(force: Force, near: GeoPlace): Promise<Place> {
  for (const radius of [0.05, 0.3]) {
    const [first] = (await tryService('outside')?.find(TAG[force], near, radius, 6)) ?? [];
    if (first) return { ...first, kind: force === 'ambulance' ? 'other' : 'government' };
  }
  const r = rng(`base:${force}:${near.city}`);
  return {
    ...near,
    lat: near.lat + r.pick([-1, 1]) * r.float(0.008, 0.03),
    lon: near.lon + r.pick([-1, 1]) * r.float(0.008, 0.03),
    id: `base:${force}:${near.city}`,
    name: `${near.city} ${BASE[force]}`.trim(),
    kind: force === 'ambulance' ? 'other' : 'government',
    category: BASE[force],
    address: undefined
  };
}
