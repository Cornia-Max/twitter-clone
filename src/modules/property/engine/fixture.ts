import type { GeoPlace } from '@/contracts/common';
import type { Listing } from '@/contracts/property';
import type { LocalityService } from '@/contracts/bills';
import type { Spot } from './footprint';

/** A town for the unit tests with round numbers: rent $12 a square foot and year, everything in dollars. */
export const place: GeoPlace = {
  city: 'Austin',
  region: 'Texas',
  country: 'United States',
  countryCode: 'US',
  lat: 30.27,
  lon: -97.74,
  timezone: 'America/Chicago'
};
const office = (id: string, name: string): ReturnType<LocalityService['townHall']> => ({
  id,
  name,
  short: name,
  domain: `${id}.example`,
  mail: `mail@${id}.example`,
  colour: '#000000'
});
export const locality: LocalityService = {
  rentLevel: () => 1500,
  spaceLevel: () => 12,
  climate: () => ({ meanC: 20, swingC: 9 }),
  currency: () => 'USD',
  perUsd: () => 1,
  cash: (amount) => `$${Math.round(amount).toLocaleString('en-US')}`,
  utility: () => office('power', 'Test Power'),
  townHall: () => office('town', 'City of Austin'),
  bank: () => office('bank', 'Test Bank'),
  cutHome: () => undefined,
  levy: () => undefined,
  neighbours: () => [],
  home: () => place
};
export const spot: Spot = {
  key: '30.27,-97.74',
  lat: 30.27,
  lon: -97.74,
  outline: [
    [-30, -20],
    [30, -20],
    [30, 20],
    [-30, 20]
  ],
  areaM2: 2400,
  street: 'Dock Street',
  number: '118',
  homesM: 140,
  zone: 'industrial',
  land: false
};
export const hall = (change: Partial<Listing> = {}): Listing => ({
  id: 'prop_test',
  portals: ['loopnet', 'crexi'],
  kind: 'warehouse',
  deal: 'sale',
  title: '118 Dock Street',
  body: '',
  highlights: [],
  address: '118 Dock Street',
  area: 'Austin, Texas',
  place,
  outline: spot.outline,
  footprintM2: 2400,
  floors: 1,
  floorM2: 2400,
  lotM2: 6000,
  clearM: 7,
  docks: 3,
  gates: 1,
  built: 1998,
  zoning: { code: 'M-2', dataHall: 'allowed' },
  powerKw: 600,
  sprinklers: true,
  currency: 'USD',
  ask: 1_000_000,
  brokerId: 'p_broker',
  history: [],
  postedAt: 0,
  homesM: 140,
  pictures: [],
  secret: {
    reserve: 900_000,
    rivals: 0,
    realKw: 400,
    faults: [{ id: 'f1', shows: 'soil', text: 'Diesel in the soil', costUsd: 50_000, days: 20 }]
  },
  ...change
});
