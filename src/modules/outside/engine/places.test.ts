import { expect, it, vi } from 'vitest';
import { groupOf } from './kinds';
import { searchPlaces } from './places';
import type { GeoPlace } from '@/contracts/common';

vi.mock('@/mirror', () => ({ mirror: { reverseGeocode: () => Promise.resolve(null) } }));

const kingston: GeoPlace = {
  lat: 17.99,
  lon: -76.79,
  city: 'Kingston',
  region: 'Surrey',
  country: 'Jamaica',
  countryCode: 'JM',
  timezone: 'America/Jamaica'
};
const hit = (id: string, name: string, value: string) => ({
  id,
  name,
  address: 'Barbican Road',
  lat: 18.02,
  lon: -76.77,
  key: 'amenity',
  value,
  city: 'Kingston',
  region: 'Surrey',
  country: 'Jamaica',
  countryCode: 'JM'
});

it('lists the branches of a bank before its cash machines, and takes nothing unknown for a hospital', async () => {
  const hits = [hit('1', 'NCB', 'atm'), hit('2', 'NCB', 'toilets'), hit('3', 'NCB Bank', 'bank')];
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(hits)));
  const found = (await searchPlaces('NCB', kingston))!;
  expect(found.map(({ category }) => category)).toEqual([undefined, 'Bank', 'ATM']);
  expect(found.map(groupOf)).toEqual(['other', 'money', 'money']);
  expect(groupOf({ kind: 'other', category: 'Hospital' })).toBe('health');
  vi.unstubAllGlobals();
});

it('puts the nearest branch of a house first, and leaves towns far away in the order of the map', async () => {
  const at = (id: string, name: string, lat: number, lon: number) => ({ ...hit(id, name, 'bank'), lat, lon });
  const near = [
    at('1', 'NCB', 18.06, -76.7),
    at('2', 'NCB Capital', 18.0, -76.79),
    at('3', 'NCB', 17.995, -76.79)
  ];
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json(near)));
  expect((await searchPlaces('NCB', kingston))!.map(({ lat }) => lat)).toEqual([17.995, 18.06, 18.0]);
  const far = [at('1', 'Paris', 48.86, 2.35), at('2', 'Paris', 33.66, -95.56)];
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(Response.json(/bounded=1/.test(String(url)) ? [] : far))
  );
  expect((await searchPlaces('Paris', kingston))!.map(({ lat }) => lat)).toEqual([48.86, 33.66]);
  vi.unstubAllGlobals();
});
