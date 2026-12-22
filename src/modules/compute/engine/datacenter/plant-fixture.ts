import type { Feeder, Plant, PowerTariff } from '@/contracts/compute';

/** Halls for the unit tests, with numbers that are easy to follow by hand. */
export const flatTariff: PowerTariff = {
  name: 'Test',
  source: 'estimate',
  currency: 'USD',
  unit: 'kW',
  bands: [
    { name: 'Peak', hours: [[16, 21]], weekdays: true, energy: 0.2, demand: 20 },
    { name: 'Off-peak', hours: [], energy: 0.1, demand: 0 }
  ],
  demand: 10,
  fixed: 100
};
export const feeder = (change: Partial<Feeder> = {}): Feeder => ({
  id: 'feeder-1',
  name: 'Test feeder 3',
  substation: { name: 'Test substation', lat: 30, lon: -97, km: 1.2 },
  utilityId: 'test',
  utility: 'Test Power',
  kv: 13.8,
  limitKw: 8000,
  othersKw: 5000,
  homes: 1800,
  ...change
});
export const plantOf = (change: Partial<Plant> = {}): Plant => ({
  holdingId: 'holding-1',
  lat: 30,
  lon: 0,
  climate: { meanC: 20, swingC: 0, seen: {} },
  feeder: feeder(),
  secondFeeder: false,
  contractKw: 1000,
  transformerKva: 1250,
  powerFactor: 0.95,
  ups: { units: 3, unitKw: 250, efficiency: 0.96 },
  cooling: { kind: 'air', units: 4, unitKw: 200, designC: 35 },
  generators: { units: 0, unitKw: 0, litres: 0, refuel: false },
  battery: { kw: 0, kwh: 0 },
  solarKwp: 0,
  acoustics: { screened: false, boundaryM: 20, homesM: 80, nightLimitDb: 45 },
  tenants: [],
  tariff: flatTariff,
  ...change
});
