import { createSlice } from '@/kernel/slice';
import { routeTo } from '../shared/route';
import type { Spot } from '../shared/places';
import type { IconName } from '../shared/kit';
import type { Ms } from '@/contracts/common';

export interface MapPlace {
  lat: number;
  lon: number;
  name: string;
  address: string;
  /** What it is, in plain words. */
  category: string;
  /** Icon of the round marker (src/ui/map/icons.ts). */
  icon: string;
  more?: Spot['more'];
}

/** What the player thinks of a place, as everybody sees it on its page. */
export interface Review {
  place: MapPlace;
  stars: number;
  text: string;
  at: Ms;
}

export const maps = createSlice('device_maps', () => ({
  saved: [] as MapPlace[],
  recent: [] as MapPlace[],
  searches: [] as string[],
  reviews: [] as Review[],
  view: null as { lat: number; lon: number; zoom: number } | null,
  layers: { buildings: false, sites: true, hazards: true }
}));

export const samePlace = (
  a: Pick<MapPlace, 'lat' | 'lon' | 'name'>,
  b: Pick<MapPlace, 'lat' | 'lon' | 'name'>
): boolean => a.name === b.name && Math.abs(a.lat - b.lat) < 0.001 && Math.abs(a.lon - b.lon) < 0.001;

export function review(place: MapPlace, stars: number, text: string, at: Ms): void {
  maps.set((s) => {
    const others = (s.reviews ?? []).filter((other) => !samePlace(other.place, place));
    s.reviews = stars ? [{ place, stars, text, at }, ...others] : others;
  });
}

export const remember = (place: MapPlace): void =>
  maps.set(
    (s) => void (s.recent = [place, ...s.recent.filter((other) => !samePlace(place, other))].slice(0, 20))
  );

export function toggleSaved(place: MapPlace): boolean {
  const on = !maps.get().saved.some((other) => samePlace(other, place));
  maps.set(
    (s) => void (s.saved = on ? [place, ...s.saved] : s.saved.filter((other) => !samePlace(other, place)))
  );
  return on;
}

/** Categories of OpenStreetMap that deserve better words or their own icon. */
const KINDS: Record<string, [label: string, icon: string]> = {
  restaurant: ['Restaurant', 'food'],
  fast_food: ['Fast food restaurant', 'food'],
  cafe: ['Coffee shop', 'coffee'],
  bar: ['Bar', 'bar'],
  pub: ['Pub', 'bar'],
  hotel: ['Hotel', 'hotel'],
  hostel: ['Hostel', 'hotel'],
  motel: ['Motel', 'hotel'],
  museum: ['Museum', 'culture'],
  gallery: ['Art gallery', 'culture'],
  artwork: ['Work of art', 'culture'],
  attraction: ['Tourist attraction', 'ticket'],
  viewpoint: ['Viewpoint', 'ticket'],
  theme_park: ['Theme park', 'ticket'],
  zoo: ['Zoo', 'ticket'],
  cinema: ['Movie theater', 'ticket'],
  theatre: ['Theater', 'culture'],
  parking: ['Parking lot', 'other'],
  fuel: ['Gas station', 'other'],
  supermarket: ['Supermarket', 'grocery'],
  convenience: ['Convenience store', 'grocery'],
  mall: ['Shopping mall', 'shop'],
  bank: ['Bank', 'money'],
  atm: ['ATM', 'money'],
  pharmacy: ['Pharmacy', 'health'],
  hospital: ['Hospital', 'health'],
  park: ['Park', 'park'],
  garden: ['Garden', 'park'],
  school: ['School', 'school'],
  university: ['University', 'school'],
  library: ['Library', 'culture'],
  courthouse: ['Courthouse', 'court'],
  townhall: ['Town hall', 'civic'],
  aerodrome: ['Airport', 'plane'],
  station: ['Station', 'train'],
  bus_stop: ['Bus stop', 'bus'],
  bus_station: ['Bus station', 'bus'],
  data_center: ['Data center', 'work'],
  office: ['Office', 'work'],
  company: ['Company', 'work'],
  place_of_worship: ['Place of worship', 'worship'],
  administrative: ['City or area', 'civic']
};
const ICON_OF_KEY: Record<string, string> = {
  shop: 'shop',
  amenity: 'other',
  tourism: 'ticket',
  leisure: 'park',
  railway: 'train',
  aeroway: 'plane',
  office: 'work',
  highway: 'other',
  natural: 'park',
  historic: 'culture',
  sport: 'sport'
};

export function kindOf(key: string, value: string): { category: string; icon: string } {
  const known = KINDS[value];
  if (known) return { category: known[0], icon: known[1] };
  if (key === 'highway') return { category: 'Street', icon: 'other' };
  if (key === 'place' || key === 'boundary') return { category: 'City or area', icon: 'civic' };
  if (key === 'building' || value === 'yes' || !value)
    return { category: key === 'building' ? 'Building' : 'Place', icon: 'other' };
  const words = value.replace(/_/g, ' ');
  return {
    category: `${words[0].toUpperCase()}${words.slice(1)}${key === 'shop' ? ' store' : ''}`,
    icon: ICON_OF_KEY[key] ?? 'other'
  };
}

export const placeOf = (spot: Spot): MapPlace => ({
  lat: spot.lat,
  lon: spot.lon,
  name: spot.name,
  address:
    spot.address ||
    [spot.city !== spot.name && spot.city, spot.region, spot.country].filter(Boolean).join(', '),
  ...kindOf(spot.key, spot.value),
  ...(spot.more && { more: spot.more })
});

export const NEARBY: { label: string; tag: string; icon: IconName }[] = [
  { label: 'Restaurants', tag: '[amenity=restaurant]', icon: 'restaurant' },
  { label: 'Coffee', tag: '[amenity=cafe]', icon: 'local_cafe' },
  { label: 'Hotels', tag: '[tourism=hotel]', icon: 'hotel' },
  { label: 'Groceries', tag: '[shop=supermarket]', icon: 'shopping_cart' },
  { label: 'Museums', tag: '[tourism=museum]', icon: 'museum' },
  { label: 'Gas', tag: '[amenity=fuel]', icon: 'local_gas_station' },
  { label: 'Parking', tag: '[amenity=parking]', icon: 'local_parking' },
  { label: 'Pharmacies', tag: '[amenity=pharmacy]', icon: 'local_pharmacy' },
  { label: 'ATMs', tag: '[amenity=atm]', icon: 'atm' },
  { label: 'Parks', tag: '[leisure=park]', icon: 'park' }
];

function factsIn(text: string | null): MapPlace['more'] {
  try {
    const facts = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    return facts && typeof facts === 'object'
      ? (Object.fromEntries(
          Object.entries(facts).filter(([, v]) => typeof v === 'string')
        ) as MapPlace['more'])
      : undefined;
  } catch {
    return undefined;
  }
}

const packed = (place: MapPlace): Record<string, string> => ({
  ll: `${place.lat.toFixed(6)},${place.lon.toFixed(6)}`,
  name: place.name,
  address: place.address,
  category: place.category,
  icon: place.icon,
  ...(place.more && { more: JSON.stringify(place.more) })
});
export const placePath = (place: MapPlace): string => routeTo('/place', packed(place));
export const goPath = (place: MapPlace, from?: MapPlace): string =>
  routeTo('/dir', {
    ...packed(place),
    ...(from && { from: `${from.lat.toFixed(6)},${from.lon.toFixed(6)}`, fromName: from.name })
  });

export function placeIn(query: URLSearchParams): MapPlace | null {
  const [lat, lon] = (query.get('ll') ?? `${query.get('lat')},${query.get('lon')}`).split(',').map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180)
    return null;
  return {
    lat,
    lon,
    name: query.get('name') || 'Dropped pin',
    address: query.get('address') ?? '',
    category: query.get('category') ?? '',
    icon: query.get('icon') ?? 'other',
    more: factsIn(query.get('more'))
  };
}

/** Addresses of the real site lead to the same pages: /maps/search/pizza, /maps/@37.7,-122.4,13z, /maps?q=… */
export function normalPath(path: string): string {
  const [pathname, search = ''] = path.replace(/^\/maps(?=[/?@]|$)/, '').split('?');
  const query = new URLSearchParams(search);
  const [, page, ...rest] = pathname.split('/');
  const text = decodeURIComponent(rest.find(Boolean) ?? '').replace(/\+/g, ' ');
  if (page === 'search' && text) return routeTo('/search', { q: text });
  if (page === 'place' && text) return routeTo('/search', { q: text });
  if (page === 'search' && query.get('query')) return routeTo('/search', { q: query.get('query')! });
  if (!page && query.get('q')) return routeTo('/search', { q: query.get('q')! });
  return `${pathname || '/'}${search && `?${search}`}`;
}

/** '/@37.77,-122.42,13z' → a view. */
export function viewIn(pathname: string): { lat: number; lon: number; zoom: number } | null {
  const [, lat, lon, zoom] = /@(-?[\d.]+),(-?[\d.]+)(?:,([\d.]+)z)?/.exec(pathname) ?? [];
  return lat
    ? { lat: Number(lat), lon: Number(lon), zoom: Math.min(19, Math.max(2, Number(zoom ?? 13))) }
    : null;
}
