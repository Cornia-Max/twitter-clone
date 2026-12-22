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

export const reportedId = (caseId: Id): Id => `reported:${caseId}`;

/**
 * Somewhere the caller described and none of their own places: near them, as far as the call-taker can tell. The same
 * place told more exactly does not move.
 */
export function describedPlace(caseId: Id, address: string, before?: Place): Place {
  const now = here();
  const r = rng(`described:${address.toLowerCase()}`);
  const known =
    before?.id === reportedId(caseId) && address.toLowerCase().includes(before.name.toLowerCase())
      ? before
      : undefined;
  return {
    ...now,
    lat: known?.lat ?? now.lat + r.float(-0.009, 0.009),
    lon: known?.lon ?? now.lon + r.float(-0.009, 0.009),
    id: reportedId(caseId),
    name: address,
    address,
    kind: known?.kind ?? 'street',
    category: known?.category
  };
}

/** The same place on the real map, when the map knows it: 'the Texaco station on Old Hope Road'. */
export async function whereReally(place: Place): Promise<Place | undefined> {
  const outside = tryService('outside');
  if (!outside) return undefined;
  const now = here();
  const words = place.name.replace(/[^\p{L}\p{N}\s',.-]/gu, ' ');
  // People describe: first all of it, then without the little words, then only the street.
  const street = /(?:\bon|\bat|\bcorner of|,)\s+(?:the\s+)?([^,]{4,60})/i.exec(words)?.[1];
  const queries = [
    words,
    words.replace(/\b(?:the|on|at|near|next to|corner of|in front of|gas|petrol|station)\b/gi, ' '),
    street
  ];
  for (const query of new Set(queries.map((text) => text?.replace(/\s+/g, ' ').trim()))) {
    if (!query || query.length < 4) continue;
    const found = (await outside.search(query)).find((hit) => metres(hit, now) < 40_000);
    if (found)
      return {
        ...place,
        lat: found.lat,
        lon: found.lon,
        kind: found.kind,
        category: found.category,
        city: found.city
      };
  }
  return undefined;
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

/** Hospitals that take nobody who was picked up in the street, in the words different countries have for them. */
const NOT_FOR_EVERYBODY =
  /child|p(?:a)?ediatr|infant|kinder|enfant|ni[ñn]o|bambin|matern|women|obstetr|gyn(?:a)?ec|geburt|psych|psiqui|\bmental|rehab|hospice|convalesc|geriatr|nursing|eye |ophthal|augen|dental|zahn|orthop|cancer|oncolog|chest hospital|sanator|animal|veterin|\bvet\b|\btier|plastic|cosmetic|fertil|\bclinic\b|day hospital/i;

const takesAnybody = ({ name, countryCode }: Place): boolean =>
  // In Kingston this name belongs to the psychiatric hospital, in New York to the biggest emergency room.
  !NOT_FOR_EVERYBODY.test(name) && !(countryCode === 'JM' && /bellevue/i.test(name));

/** The station they set out from: the real nearest one, or one somewhere in town when the map does not know. */
export async function baseOf(force: Force, near: GeoPlace): Promise<Place> {
  for (const radius of [0.05, 0.3]) {
    const found = (await tryService('outside')?.find(TAG[force], near, radius, 20)) ?? [];
    const first = force === 'ambulance' ? found.find((one) => takesAnybody(one)) : found[0];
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
