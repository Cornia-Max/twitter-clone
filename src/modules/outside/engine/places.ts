import { mirror } from '@/mirror';
import { rng } from '@/kernel/rng';
import { getPlayer } from '@/world/player';
import { AIRPORTS, nearestAirport } from './airports';
import { destination, metresBetween } from './geo';
import { categoryOf, KIND_LABEL } from './kinds';
import { streetAt } from './routes';
import { currentPlace, homePlace } from './state';
import type { GeoPlace } from '@/contracts/common';
import type { Place, PlaceKind } from '@/contracts/outside';
import type { FoundPlace } from './nominatim';

/** Null when the search could not be asked at all, so that the interface can tell that from "nothing found". */
async function ask(params: Record<string, string>): Promise<FoundPlace[] | null> {
  try {
    const response = await fetch(`/api/mirror/places?${new URLSearchParams(params)}`);
    return response.ok ? ((await response.json()) as FoundPlace[]) : null;
  } catch {
    return null;
  }
}

const zones = new Map<string, Promise<string>>();
/** Around the corner the clocks are the same; elsewhere the mirror knows. */
async function timezoneOf(at: FoundPlace, near: GeoPlace): Promise<string> {
  if (at.countryCode === near.countryCode && metresBetween(at, near) < 120_000) return near.timezone;
  const key = `${at.lat.toFixed(1)},${at.lon.toFixed(1)}`;
  let zone = zones.get(key);
  if (!zone) {
    zone = mirror
      .reverseGeocode(at.lat, at.lon)
      .then(
        (place) => place?.timezone || `Etc/GMT${at.lon > 0 ? '-' : '+'}${Math.abs(Math.round(at.lon / 15))}`
      );
    zones.set(key, zone);
  }
  return zone;
}

async function toPlace(found: FoundPlace, near: GeoPlace): Promise<Place> {
  const category = categoryOf(found.value, found.key);
  const settlement = found.key === 'boundary' || found.key === 'place';
  const address = found.key === 'highway' || (found.key === 'building' && /^\d/.test(found.name));
  return {
    id: `osm:${found.id}`,
    name: found.name,
    kind: settlement || address ? 'street' : (category?.kind ?? 'other'),
    category: settlement ? 'City or area' : address ? 'Address' : category?.label,
    address: found.address || undefined,
    lat: found.lat,
    lon: found.lon,
    city: found.city && !(found.quarter && metresBetween(found, near) < 40_000) ? found.city : near.city,
    region: found.region || near.region,
    country: found.country || near.country,
    countryCode: found.countryCode || near.countryCode,
    timezone: await timezoneOf(found, near)
  };
}

/** What people call a kind of place, and what the map calls it. */
const MAP_WORDS: [said: RegExp, map: string][] = [
  [/^(coffee|coffee ?shops?|espresso)$/i, 'cafe'],
  [/^(food|places to eat|lunch|dinner|breakfast|eat)$/i, 'restaurant'],
  [/^(gas|petrol|gas ?stations?|petrol ?stations?)$/i, 'fuel'],
  [/^(groceries|grocery|grocery ?stores?|food ?stores?)$/i, 'supermarket'],
  [/^(doctors?|physicians?)$/i, 'clinic'],
  [/^(drinks|beer|night ?life)$/i, 'bar'],
  [/^(things to do|sights|sightseeing)$/i, 'attraction'],
  [/^(lawyers?|attorneys?|law ?firms?|hire a lawyer)$/i, 'lawyer'],
  [/^(cash|cash ?machines?)$/i, 'atm'],
  [/^(drug ?stores?|chemists?)$/i, 'pharmacy'],
  [/^(places to stay|motels?)$/i, 'hotel'],
  [/^((the )?police|cops|(nearest )?police ?(stations?|department|precinct|office))$/i, '[amenity=police]'],
  [/^(courts?|court ?houses?|law ?courts?)$/i, '[amenity=courthouse]']
];
const onTheMap = (wanted: string): string => MAP_WORDS.find(([said]) => said.test(wanted))?.[1] ?? wanted;

/** The map answers with the important ones first. Asked for a small piece of town it knows the one around the corner too. */
async function closest(params: Record<string, string>): Promise<FoundPlace[] | null> {
  const few = await ask({ ...params, radius: '0.06' });
  return few && few.length > 2 ? few : ((await ask({ ...params, radius: '0.3' })) ?? few);
}

export async function searchPlaces(query: string, near: GeoPlace = currentPlace()): Promise<Place[] | null> {
  const wanted = query.trim();
  const airport = /^[a-z]{3}$/i.test(wanted)
    ? AIRPORTS.find(({ code }) => code === wanted.toUpperCase())
    : undefined;
  const around = { q: wanted, lat: String(near.lat), lon: String(near.lon), limit: '12' };
  const everyday = MAP_WORDS.some(([said]) => said.test(wanted));
  const answer = await ask(around);
  // Nobody who looks for a police station means one on another continent.
  const anywhere = everyday ? answer?.filter((hit) => metresBetween(hit, near) < 150_000) : answer;
  // For an everyday word the whole world has something; what is meant is around the corner, whatever it is called there.
  const here =
    !everyday && anywhere?.some((hit) => metresBetween(hit, near) < 40_000)
      ? []
      : await closest({ ...around, q: onTheMap(wanted), bounded: '1' });
  // Asked for by what it is, the map gives nothing but the thing itself, and no building that is only named after it.
  const exact = onTheMap(wanted).startsWith('[') && !!here?.length;
  const all = anywhere && [...(here ?? []), ...(exact ? [] : anywhere)];
  const found = all?.filter(({ id }, i) => all.findIndex((hit) => hit.id === id) === i);
  if (everyday) found?.sort((a, b) => metresBetween(a, near) - metresBetween(b, near));
  else if (found) {
    const names = found.map(({ name }) => name);
    // Whoever looks for a bank by its name wants its branches first and its cash machines after them, and of the
    // branches the nearest. Of the towns far away the map's own order holds.
    const order = (hit: FoundPlace): [atm: number, name: number, metres: number] => [
      Number(hit.value === 'atm'),
      names.indexOf(hit.name),
      Math.min(metresBetween(hit, near), 60_000)
    ];
    found.sort((a, b) => {
      const [left, right] = [order(a), order(b)];
      return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
    });
  }
  if (!found) return airport ? [airportPlace(airport, near)] : null;
  const places = await Promise.all(found.map((hit) => toPlace(hit, near)));
  return airport ? [airportPlace(airport, near), ...places] : places;
}

function airportPlace(airport: (typeof AIRPORTS)[number], near: GeoPlace): Place {
  return {
    ...near,
    id: `airport:${airport.code}`,
    name: `${airport.city} Airport (${airport.code})`,
    kind: 'airport',
    category: 'Airport',
    lat: airport.lat,
    lon: airport.lon,
    city: airport.city,
    countryCode: airport.country,
    ...(metresBetween(airport, near) > 150_000 && {
      region: '',
      country: '',
      timezone: `Etc/GMT${airport.lon > 0 ? '-' : '+'}${Math.abs(Math.round(airport.lon / 15))}`
    })
  };
}

/** A named thing on the map or in the street. Null for street furniture and the like. */
export function placeFromMap(
  found: { name: string; className: string; subclass?: string; lat: number; lon: number },
  near: GeoPlace = currentPlace()
): Place | null {
  const category = categoryOf(found.subclass, found.className);
  if (!category || !found.name) return null;
  const { city, region, country, countryCode, timezone } = near;
  return {
    id: `map:${found.name}@${found.lat.toFixed(4)},${found.lon.toFixed(4)}`,
    name: found.name,
    kind: category.kind,
    category: category.label,
    lat: found.lat,
    lon: found.lon,
    // Beyond the horizon the town is another one: the address line stays out rather than being wrong.
    ...(metresBetween(found, near) < 60_000
      ? { city, region, country, countryCode, timezone }
      : { city: '', region: '', country: '', countryCode: '', timezone })
  };
}

/** Fills in the town and the clock of a place that was tapped far away from the player. */
export async function locate(place: Place, near: GeoPlace = currentPlace()): Promise<Place> {
  if (place.city) return place;
  const found = await mirror.reverseGeocode(place.lat, place.lon);
  return found
    ? { ...place, ...found, lat: place.lat, lon: place.lon }
    : { ...near, ...place, city: near.city };
}

/** A spot without a name, for "directions to here". */
export async function spotPlace(
  at: { lat: number; lon: number },
  near: GeoPlace = currentPlace()
): Promise<Place> {
  const street = await streetAt(at);
  const { city, region, country, countryCode, timezone } = near;
  return locate({
    id: `spot:${at.lat.toFixed(5)},${at.lon.toFixed(5)}`,
    name: street?.name || 'Dropped pin',
    kind: 'street',
    category: 'Outdoors',
    lat: street?.at.lat ?? at.lat,
    lon: street?.at.lon ?? at.lon,
    ...(metresBetween(at, near) < 60_000
      ? { city, region, country, countryCode, timezone }
      : { city: '', region: '', country: '', countryCode: '', timezone })
  });
}

/** What to ask OpenStreetMap for, best first. */
const TAGS: Partial<Record<PlaceKind, string[]>> = {
  office: ['[office=coworking]', '[office=company]'],
  datacenter: ['[telecom=data_center]'],
  bank: ['[amenity=bank]'],
  court: ['[amenity=courthouse]'],
  notary: ['[office=notary]', '[office=lawyer]'],
  government: ['[amenity=townhall]'],
  cafe: ['[amenity=cafe]'],
  restaurant: ['[amenity=restaurant]'],
  venue: ['[amenity=conference_centre]', '[amenity=events_venue]', '[amenity=community_centre]'],
  shop: ['[shop=department_store]', '[shop=mall]'],
  hotel: ['[tourism=hotel]'],
  street: ['[leisure=park]'],
  other: ['[railway=station]']
};

/** Real places of one kind, nearest first. */
export async function placesOf(
  tag: string,
  near: GeoPlace,
  radius = 0.06,
  limit = 40
): Promise<Place[] | null> {
  const found = await ask({
    q: tag,
    lat: String(near.lat),
    lon: String(near.lon),
    radius: String(radius),
    bounded: '1',
    limit: String(limit)
  });
  if (!found) return null;
  const places = await Promise.all(
    found
      .filter(({ countryCode }) => !near.countryCode || countryCode === near.countryCode)
      .map((hit) => toPlace(hit, near))
  );
  return places.sort((a, b) => metresBetween(near, a) - metresBetween(near, b));
}

/** The nearest real place of a kind. Where the map knows none or cannot be asked: a plausible one in town. */
export async function nearest(kind: PlaceKind, near?: GeoPlace): Promise<Place> {
  if (kind === 'home') return homePlace();
  const from = near ?? currentPlace();
  if (kind === 'airport') return airportPlace(nearestAirport(from).airport, from);
  for (const radius of [0.05, 0.35])
    for (const tag of TAGS[kind] ?? []) {
      const places = await placesOf(tag, from, radius);
      if (!places) return somewhere(kind, from);
      // The tag says what it is, also where the category table is less sure.
      if (places[0]) return { ...places[0], kind, category: places[0].category ?? KIND_LABEL[kind] };
    }
  return somewhere(kind, from);
}

function somewhere(kind: PlaceKind, near: GeoPlace): Place {
  const town = getPlayer()?.home.city === near.city ? (getPlayer()?.home ?? near) : near;
  const r = rng(`place:${kind}:${town.city}`);
  return {
    ...near,
    ...destination(town, r.float(0, 360), r.float(400, 2200)),
    id: `town:${kind}:${town.city}`,
    name: `${town.city} ${KIND_LABEL[kind]}`.trim(),
    kind,
    category: KIND_LABEL[kind]
  };
}
