import { tryService } from '@/kernel/services';
import { getPlayer } from '@/world/player';
import type { Hazard, Region } from '@/contracts/compute';

/** Expected events per year that a building there would notice, before asking whether it matters. */
export type Risk = Partial<Record<Hazard['kind'], number>>;

export interface RegionSpec extends Region {
  risk: Risk;
  /** Mean and seasonal half-swing of the outdoor temperature. */
  climate: { meanC: number; swingC: number };
  /** Colocation market rate, USD per kW of committed power per month. Absent where there is no plan to sell. */
  coloPerKw?: number;
  /** Industrial shell rent, USD per square foot per year. */
  sqftYear?: number;
}

type Zone =
  | 'midwest'
  | 'plains'
  | 'southeast'
  | 'gulf'
  | 'florida'
  | 'texas'
  | 'southwest'
  | 'california'
  | 'northwest'
  | 'northeast'
  | 'mountain'
  | 'canada'
  | 'nordic'
  | 'iceland'
  | 'europe'
  | 'easteurope'
  | 'uk'
  | 'japan'
  | 'india'
  | 'australia'
  | 'singapore'
  | 'brazil'
  | 'israel'
  | 'southafrica';

/* Rates per year from long-run climatology (NOAA storm events, NHC return periods, USGS/JMA catalogues) and utility
   reliability statistics (SAIFI), rounded. They describe "something happened there", not "the servers went down". */
const RISK: Record<Zone, Risk> = {
  midwest: { storm: 5, flood: 0.2, heatwave: 0.8, winter_storm: 2, grid_failure: 1.1, fiber_cut: 0.6 },
  plains: { storm: 7, flood: 0.15, heatwave: 1.4, winter_storm: 1.8, grid_failure: 1.1, fiber_cut: 0.5 },
  southeast: {
    storm: 5,
    hurricane: 0.06,
    flood: 0.25,
    heatwave: 1.2,
    winter_storm: 0.4,
    grid_failure: 1.4,
    fiber_cut: 0.6
  },
  gulf: {
    storm: 5,
    hurricane: 0.12,
    flood: 0.4,
    heatwave: 1.8,
    winter_storm: 0.2,
    grid_failure: 1.5,
    fiber_cut: 0.6
  },
  florida: { storm: 7, hurricane: 0.17, flood: 0.45, heatwave: 1.5, grid_failure: 1.3, fiber_cut: 0.5 },
  texas: { storm: 5, flood: 0.2, heatwave: 2.2, winter_storm: 0.4, grid_failure: 1.4, fiber_cut: 0.6 },
  southwest: { storm: 1.5, flood: 0.1, heatwave: 3, wildfire: 0.1, grid_failure: 0.7, fiber_cut: 0.4 },
  california: {
    storm: 0.6,
    flood: 0.15,
    heatwave: 1.4,
    wildfire: 0.4,
    earthquake: 0.08,
    grid_failure: 1.2,
    fiber_cut: 0.5
  },
  northwest: {
    storm: 1,
    flood: 0.15,
    heatwave: 0.6,
    winter_storm: 0.6,
    wildfire: 0.3,
    earthquake: 0.03,
    grid_failure: 0.8,
    fiber_cut: 0.5
  },
  northeast: {
    storm: 3,
    hurricane: 0.03,
    flood: 0.2,
    heatwave: 0.9,
    winter_storm: 1.4,
    grid_failure: 1.1,
    fiber_cut: 0.7
  },
  mountain: {
    storm: 3,
    flood: 0.1,
    heatwave: 0.7,
    winter_storm: 2.2,
    wildfire: 0.35,
    grid_failure: 1,
    fiber_cut: 0.4
  },
  canada: { storm: 2, flood: 0.15, heatwave: 0.5, winter_storm: 3, grid_failure: 1.2, fiber_cut: 0.4 },
  nordic: { storm: 1, flood: 0.05, winter_storm: 2, grid_failure: 0.4, fiber_cut: 0.3 },
  iceland: { storm: 3, winter_storm: 3, earthquake: 0.4, grid_failure: 0.6, fiber_cut: 0.2 },
  europe: { storm: 2, flood: 0.15, heatwave: 0.8, winter_storm: 0.5, grid_failure: 0.3, fiber_cut: 0.5 },
  easteurope: {
    storm: 2.5,
    flood: 0.2,
    heatwave: 1.2,
    winter_storm: 1,
    earthquake: 0.03,
    grid_failure: 0.9,
    fiber_cut: 0.5
  },
  uk: { storm: 2.5, flood: 0.25, heatwave: 0.4, winter_storm: 0.4, grid_failure: 0.4, fiber_cut: 0.6 },
  japan: {
    storm: 2,
    hurricane: 0.5,
    flood: 0.3,
    heatwave: 1.5,
    winter_storm: 0.3,
    earthquake: 1.1,
    grid_failure: 0.15,
    fiber_cut: 0.2
  },
  india: { storm: 4, hurricane: 0.04, flood: 1, heatwave: 1.8, grid_failure: 5, fiber_cut: 1.5 },
  australia: { storm: 3, flood: 0.3, heatwave: 1.6, wildfire: 0.3, grid_failure: 0.8, fiber_cut: 0.4 },
  singapore: { storm: 9, flood: 0.3, grid_failure: 0.03, fiber_cut: 0.2 },
  brazil: { storm: 5, flood: 0.4, heatwave: 0.6, grid_failure: 2.2, fiber_cut: 1 },
  israel: { storm: 1, flood: 0.15, heatwave: 1.8, earthquake: 0.03, grid_failure: 0.6, fiber_cut: 0.4 },
  southafrica: { storm: 1.5, flood: 0.15, heatwave: 0.8, wildfire: 0.2, grid_failure: 6, fiber_cut: 0.8 }
};

type Row = [
  id: string,
  city: string,
  country: string,
  lat: number,
  lon: number,
  power: number,
  zone: Zone,
  meanC: number,
  swingC: number,
  coloPerKw?: number,
  sqftYear?: number
];

const region = (
  kind: Region['kind'],
  [id, city, countryCode, lat, lon, powerPrice, zone, meanC, swingC, coloPerKw, sqftYear]: Row
): RegionSpec => ({
  id,
  name: kind === 'metro' || kind === 'partner' ? city : id,
  city,
  countryCode,
  lat,
  lon,
  powerPrice,
  kind,
  risk: RISK[zone],
  climate: { meanC, swingC },
  coloPerKw,
  sqftYear
});

/* RunPod's listed data centres. RunPod publishes only the state or country; coordinates are that area's data centre hub. */
const RUNPOD: Row[] = [
  ['US-CA-2', 'Santa Clara, CA', 'US', 37.37, -121.97, 0.198, 'california', 15.6, 6],
  ['US-CO-1', 'Denver, CO', 'US', 39.74, -104.99, 0.086, 'mountain', 10.5, 13],
  ['US-GA-2', 'Atlanta, GA', 'US', 33.75, -84.39, 0.072, 'southeast', 17.2, 10],
  ['US-IL-1', 'Chicago, IL', 'US', 41.88, -87.63, 0.086, 'midwest', 10.6, 14],
  ['US-KS-2', 'Kansas City, KS', 'US', 39.11, -94.63, 0.078, 'plains', 13.2, 14],
  ['US-MD-1', 'Baltimore, MD', 'US', 39.29, -76.61, 0.102, 'northeast', 13.6, 12],
  ['US-MO-1', 'Kansas City, MO', 'US', 39.1, -94.58, 0.076, 'plains', 13.2, 14],
  ['US-MO-2', 'St. Louis, MO', 'US', 38.63, -90.2, 0.076, 'plains', 14, 13.5],
  ['US-NC-1', 'Charlotte, NC', 'US', 35.23, -80.84, 0.075, 'southeast', 16.2, 10.5],
  ['US-NC-2', 'Raleigh, NC', 'US', 35.78, -78.64, 0.075, 'southeast', 16, 10.5],
  ['US-NC-3', 'Durham, NC', 'US', 35.99, -78.9, 0.075, 'southeast', 15.7, 10.5],
  ['US-NE-1', 'Omaha, NE', 'US', 41.26, -95.94, 0.077, 'plains', 11, 15],
  ['US-PA-1', 'Pittsburgh, PA', 'US', 40.44, -79.99, 0.083, 'northeast', 11.3, 12.5],
  ['US-TX-3', 'Dallas, TX', 'US', 32.78, -96.8, 0.063, 'texas', 19.4, 11],
  ['US-TX-4', 'Houston, TX', 'US', 29.76, -95.37, 0.063, 'gulf', 21.3, 8.5],
  ['US-WA-1', 'Quincy, WA', 'US', 47.23, -119.85, 0.062, 'northwest', 10.4, 12],
  ['US-WA-2', 'Seattle, WA', 'US', 47.61, -122.33, 0.068, 'northwest', 11.5, 7],
  ['CA-MTL-1', 'Montreal, QC', 'CA', 45.5, -73.57, 0.052, 'canada', 7.2, 15.5],
  ['CA-MTL-3', 'Montreal, QC', 'CA', 45.52, -73.65, 0.052, 'canada', 7.2, 15.5],
  ['CA-MTL-4', 'Montreal, QC', 'CA', 45.44, -73.8, 0.052, 'canada', 7.2, 15.5],
  ['CA-WPG-1', 'Winnipeg, MB', 'CA', 49.9, -97.14, 0.045, 'canada', 3.6, 18.5],
  ['EU-CZ-1', 'Prague', 'CZ', 50.08, 14.44, 0.158, 'europe', 9.6, 10],
  ['EU-FR-1', 'Paris', 'FR', 48.86, 2.35, 0.128, 'europe', 12.4, 8.5],
  ['EU-NL-1', 'Amsterdam', 'NL', 52.37, 4.9, 0.151, 'europe', 10.8, 7.5],
  ['EU-RO-1', 'Bucharest', 'RO', 44.43, 26.1, 0.149, 'easteurope', 12.2, 12.5],
  ['EU-SE-1', 'Stockholm', 'SE', 59.33, 18.07, 0.071, 'nordic', 7.6, 10.5],
  ['EUR-IS-1', 'Keflavik', 'IS', 64.0, -22.56, 0.068, 'iceland', 5.2, 5.5],
  ['EUR-IS-2', 'Keflavik', 'IS', 63.98, -22.6, 0.068, 'iceland', 5.2, 5.5],
  ['EUR-IS-3', 'Reykjavik', 'IS', 64.13, -21.9, 0.068, 'iceland', 5.1, 5.5],
  ['EUR-IS-4', 'Reykjavik', 'IS', 64.1, -21.8, 0.068, 'iceland', 5.1, 5.5],
  ['EUR-IS-5', 'Blönduós', 'IS', 65.66, -20.28, 0.068, 'iceland', 3.6, 6],
  ['EUR-NO-1', 'Oslo', 'NO', 59.91, 10.75, 0.064, 'nordic', 6.9, 11],
  ['EUR-NO-2', 'Rjukan', 'NO', 59.88, 8.59, 0.058, 'nordic', 4.1, 10.5],
  ['AP-IN-1', 'Mumbai', 'IN', 19.08, 72.88, 0.101, 'india', 27.4, 3],
  ['AP-IN-2', 'Noida', 'IN', 28.54, 77.39, 0.099, 'india', 25, 9.5],
  ['AP-JP-1', 'Tokyo', 'JP', 35.68, 139.69, 0.152, 'japan', 16.2, 11],
  ['OC-AU-1', 'Melbourne', 'AU', -37.81, 144.96, 0.121, 'australia', 15.2, -5.5]
];

/* Places where one can lease racks or put up a building. Colocation rates follow the published wholesale averages of
   each market (CBRE/JLL), power is the state or national industrial tariff. */
const METROS: Row[] = [
  ['ashburn', 'Ashburn, VA', 'US', 39.04, -77.49, 0.091, 'northeast', 13.4, 12, 215, 16],
  ['new-jersey', 'Secaucus, NJ', 'US', 40.79, -74.06, 0.118, 'northeast', 12.6, 12.5, 205, 17],
  ['atlanta', 'Atlanta, GA', 'US', 33.75, -84.39, 0.072, 'southeast', 17.2, 10, 188, 9],
  ['miami', 'Miami, FL', 'US', 25.77, -80.19, 0.087, 'florida', 25.3, 4.5, 196, 17],
  ['chicago', 'Chicago, IL', 'US', 41.88, -87.63, 0.086, 'midwest', 10.6, 14, 192, 9],
  ['dallas', 'Dallas, TX', 'US', 32.78, -96.8, 0.063, 'texas', 19.4, 11, 186, 8],
  ['houston', 'Houston, TX', 'US', 29.76, -95.37, 0.063, 'gulf', 21.3, 8.5, 176, 9],
  ['phoenix', 'Phoenix, AZ', 'US', 33.45, -112.07, 0.079, 'southwest', 24, 11, 191, 12],
  ['reno', 'Reno, NV', 'US', 39.53, -119.81, 0.081, 'southwest', 12.6, 12, 178, 10],
  ['council-bluffs', 'Council Bluffs, IA', 'US', 41.26, -95.86, 0.071, 'plains', 11, 15, 158, 7],
  ['santa-clara', 'Santa Clara, CA', 'US', 37.37, -121.97, 0.198, 'california', 15.6, 6, 222, 24],
  ['los-angeles', 'Los Angeles, CA', 'US', 34.05, -118.24, 0.201, 'california', 18.4, 4.5, 210, 20],
  ['hillsboro', 'Hillsboro, OR', 'US', 45.52, -122.99, 0.084, 'northwest', 11.6, 8.5, 176, 12],
  ['quincy', 'Quincy, WA', 'US', 47.23, -119.85, 0.062, 'northwest', 10.4, 12, 158, 8],
  ['montreal', 'Montreal, QC', 'CA', 45.5, -73.57, 0.052, 'canada', 7.2, 15.5, 152, 10],
  ['toronto', 'Toronto, ON', 'CA', 43.65, -79.38, 0.093, 'canada', 9.3, 13.5, 172, 13],
  ['sao-paulo', 'São Paulo', 'BR', -23.55, -46.63, 0.127, 'brazil', 19.6, -3.5, 190, 7],
  ['london', 'Slough, London', 'GB', 51.51, -0.59, 0.259, 'uk', 11.2, 6.8, 232, 25],
  ['dublin', 'Dublin', 'IE', 53.35, -6.26, 0.212, 'uk', 9.8, 5.2, 214, 15],
  ['amsterdam', 'Amsterdam', 'NL', 52.37, 4.9, 0.151, 'europe', 10.8, 7.5, 218, 13],
  ['frankfurt', 'Frankfurt', 'DE', 50.11, 8.68, 0.187, 'europe', 10.9, 9.2, 236, 13],
  ['paris', 'Paris', 'FR', 48.86, 2.35, 0.128, 'europe', 12.4, 8.5, 214, 12],
  ['madrid', 'Madrid', 'ES', 40.42, -3.7, 0.108, 'europe', 15, 10, 182, 9],
  ['stockholm', 'Stockholm', 'SE', 59.33, 18.07, 0.071, 'nordic', 7.6, 10.5, 156, 12],
  ['reykjavik', 'Keflavik', 'IS', 64.0, -22.56, 0.068, 'iceland', 5.2, 5.5, 138, 11],
  ['warsaw', 'Warsaw', 'PL', 52.23, 21.01, 0.161, 'easteurope', 9.4, 11.5, 170, 8],
  ['bucharest', 'Bucharest', 'RO', 44.43, 26.1, 0.149, 'easteurope', 12.2, 12.5, 148, 7],
  ['tokyo', 'Tokyo', 'JP', 35.68, 139.69, 0.152, 'japan', 16.2, 11, 224, 22],
  ['singapore', 'Singapore', 'SG', 1.35, 103.82, 0.168, 'singapore', 27.8, 0.8, 328, 26],
  ['mumbai', 'Mumbai', 'IN', 19.08, 72.88, 0.101, 'india', 27.4, 3, 112, 6],
  ['sydney', 'Sydney', 'AU', -33.87, 151.21, 0.126, 'australia', 18.3, -5, 198, 17]
];

/* Where hosted notebooks live. */
const HYPERSCALE: Row[] = [
  ['us-central1', 'Council Bluffs, IA', 'US', 41.26, -95.86, 0.071, 'plains', 11, 15]
];

/* Where the operators behind Spheron have halls and no row above does. Some name only a state or country; again the
   coordinates are that area's data centre hub. */
const PARTNER: Row[] = [
  ['helsinki', 'Helsinki', 'FI', 60.17, 24.94, 0.072, 'nordic', 6.5, 11.5],
  ['des-moines', 'Des Moines, IA', 'US', 41.59, -93.62, 0.071, 'plains', 10.7, 15],
  ['austin', 'Austin, TX', 'US', 30.27, -97.74, 0.064, 'texas', 20.7, 10],
  ['culpeper', 'Culpeper, VA', 'US', 38.47, -78.0, 0.091, 'northeast', 13.3, 12],
  ['detroit', 'Detroit, MI', 'US', 42.33, -83.05, 0.084, 'midwest', 10.3, 13.5],
  ['calgary', 'Calgary, AB', 'CA', 51.05, -114.07, 0.083, 'canada', 4.9, 13],
  ['chennai', 'Chennai', 'IN', 13.08, 80.27, 0.098, 'india', 28.8, 3.5],
  ['tel-aviv', 'Tel Aviv', 'IL', 32.09, 34.78, 0.124, 'israel', 20.6, 7.5],
  ['cape-town', 'Cape Town', 'ZA', -33.92, 18.42, 0.079, 'southafrica', 17, -4.5],
  ['lisbon', 'Lisbon', 'PT', 38.72, -9.14, 0.118, 'europe', 17.5, 6]
];

export const FIXED_REGIONS: RegionSpec[] = [
  ...RUNPOD.map((row) => region('runpod', row)),
  ...METROS.map((row) => region('metro', row)),
  ...HYPERSCALE.map((row) => region('hyperscale', row)),
  ...PARTNER.map((row) => region('partner', row))
];
const byId = new Map(FIXED_REGIONS.map((r) => [r.id, r]));

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** The player's own address, with the weather and hazards of the nearest known place. */
export function homeRegion(): RegionSpec | undefined {
  const home = getPlayer()?.home;
  if (!home) return undefined;
  const nearest = FIXED_REGIONS.reduce((best, r) =>
    distanceKm(home, r) < distanceKm(home, best) ? r : best
  );
  return {
    ...nearest,
    id: 'home',
    name: 'Home',
    city: home.city || home.region,
    countryCode: home.countryCode,
    lat: home.lat,
    lon: home.lon,
    kind: 'home',
    climate: tryService('locality')?.climate(home) ?? nearest.climate,
    // Households pay roughly 1.9 times the industrial tariff.
    powerPrice: Math.round(nearest.powerPrice * 190) / 100,
    coloPerKw: undefined,
    sqftYear: undefined
  };
}

export const allRegions = (): RegionSpec[] => {
  const home = homeRegion();
  return home ? [...FIXED_REGIONS, home] : FIXED_REGIONS;
};
export const regionById = (id: string): RegionSpec | undefined =>
  id === 'home' ? homeRegion() : byId.get(id);
