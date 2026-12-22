import { tryService } from '@/kernel/services';
import type { GeoPlace } from '@/contracts/common';
import type { PowerTariff } from '@/contracts/compute';
import type { CheckKind, Portal } from '@/contracts/property';

/*
 * What differs from country to country when somebody buys a building and plugs a machine hall into the street. Published
 * numbers carry their source; everything else is marked as an estimate.
 */

export interface Rules {
  portals: Portal[];
  /** Yearly rent as a share of the price. */
  capRate: number;
  /** Taxes and fees of the buyer, on the price in local money. */
  buying: { label: string; of: (price: number, place: GeoPlace) => number; source?: string }[];
  /** A year, as a share of what the building is worth. */
  propertyTax: (place: GeoPlace) => { share: number; name: string };
  /** Deposit on signing. */
  deposit: number;
  /** Days between contract and keys. */
  closingDays: number;
  /** At the nearest bedroom window by night, dB(A). */
  nightDb: number;
  units: 'imperial' | 'metric';
  dateLocale: string;
  /** Months the town needs to decide on a hall with engines and cooling towers. */
  permitDays: [number, number];
  /** Construction against the average of the big markets (Turner & Townsend 2026: $12.08 a watt). */
  building: number;
  /** Interest on a commercial mortgage. */
  aprPct: number;
}

const steps =
  (bands: [from: number, rate: number][]) =>
  (price: number): number =>
    bands.reduce((sum, [from, rate], i) => {
      const to = bands[i + 1]?.[0] ?? Infinity;
      return sum + Math.max(0, Math.min(price, to) - from) * rate;
    }, 0);

const TRANSFER_US: [RegExp, number][] = [
  // State 0.65 % and city 2.625 % on commercial property above $2m and $500k.
  [/new york/i, 0.03275],
  [/washington|d\.c\./i, 0.0145],
  [/california/i, 0.0011],
  [/florida/i, 0.007],
  [/illinois/i, 0.0045],
  [/pennsylvania/i, 0.02],
  [/texas|arizona|oregon|utah|idaho|wyoming|montana/i, 0]
];
const TAX_US: [RegExp, number][] = [
  [/new york/i, 0.0385],
  [/california/i, 0.0118],
  [/texas/i, 0.022],
  [/illinois|new jersey/i, 0.031],
  [/florida|georgia|carolina|virginia|arizona|colorado|washington/i, 0.011]
];
const pick = (table: [RegExp, number][], { region, city }: GeoPlace, other: number): number =>
  table.find(([name]) => name.test(`${region} ${city}`))?.[1] ?? other;

const US: Rules = {
  portals: ['loopnet', 'crexi'],
  capRate: 0.067,
  buying: [
    {
      label: 'Transfer tax',
      of: (price, place) => price * pick(TRANSFER_US, place, 0.003),
      source: 'State and city transfer taxes'
    },
    { label: 'Title insurance and escrow', of: (price) => 1800 + price * 0.0035 },
    { label: 'Attorney and recording', of: (price) => 6500 + price * 0.0015 }
  ],
  propertyTax: (place) => ({ share: pick(TAX_US, place, 0.0175), name: 'Real estate tax' }),
  deposit: 0.05,
  closingDays: 30,
  nightDb: 45,
  units: 'imperial',
  dateLocale: 'en-US',
  permitDays: [28, 95],
  building: 1.02,
  aprPct: 7.1
};
const RULES: Record<string, Rules> = {
  US,
  JM: {
    ...US,
    portals: ['propertyads'],
    capRate: 0.094,
    buying: [
      {
        label: 'Stamp duty, half share',
        of: () => 2500,
        source: 'Stamp duty is a flat J$5,000 since April 2019'
      },
      {
        label: 'Registration fee, half share',
        of: (price) => price * 0.0025,
        source: 'National Land Agency: 0.5 %, shared'
      },
      { label: 'Attorney with GCT', of: (price) => price * 0.02 * 1.15 },
      { label: 'Letters and searches', of: () => 65_000 }
    ],
    // Taxed on the unimproved value of the land, about a third of an industrial property.
    propertyTax: () => ({ share: 0.013 * 0.33, name: 'Property tax' }),
    deposit: 0.15,
    closingDays: 75,
    nightDb: 50,
    dateLocale: 'en-JM',
    permitDays: [60, 150],
    building: 0.94,
    aprPct: 10.5
  },
  GB: {
    ...US,
    portals: ['rightmove'],
    capRate: 0.056,
    buying: [
      {
        label: 'Stamp Duty Land Tax',
        of: steps([
          [0, 0],
          [150_000, 0.02],
          [250_000, 0.05]
        ]),
        source: 'GOV.UK: non-residential rates'
      },
      { label: 'Solicitor and searches', of: (price) => 4500 + price * 0.005 },
      { label: 'Land Registry', of: (price) => (price > 1_000_000 ? 1105 : 655) }
    ],
    // 55.5p in the pound on a rateable value close to the yearly rent.
    propertyTax: () => ({ share: 0.056 * 0.555, name: 'Business rates' }),
    deposit: 0.1,
    closingDays: 28,
    nightDb: 42,
    dateLocale: 'en-GB',
    permitDays: [56, 120],
    building: 1.12,
    aprPct: 6.6
  },
  DE: {
    ...US,
    portals: ['immoscout'],
    capRate: 0.052,
    buying: [
      {
        label: 'Grunderwerbsteuer',
        of: (price, { region, city }) =>
          price *
          (/bayern|bavaria/i.test(region) ? 0.035 : /berlin/i.test(`${region} ${city}`) ? 0.06 : 0.055),
        source: 'Property transfer tax of the state'
      },
      { label: 'Notar und Grundbuch', of: (price) => price * 0.016 },
      { label: 'Maklercourtage', of: (price) => price * 0.0357 * 1.19 }
    ],
    propertyTax: () => ({ share: 0.0042, name: 'Grundsteuer' }),
    deposit: 0,
    closingDays: 42,
    nightDb: 40,
    units: 'metric',
    dateLocale: 'de-DE',
    permitDays: [90, 210],
    building: 1.08,
    aprPct: 4.6
  }
};
const ELSEWHERE: Rules = {
  ...US,
  portals: ['loopnet'],
  capRate: 0.075,
  buying: [
    { label: 'Transfer tax and stamp duty', of: (price) => price * 0.04 },
    { label: 'Notary, lawyer and registration', of: (price) => price * 0.015 }
  ],
  propertyTax: () => ({ share: 0.008, name: 'Property tax' }),
  deposit: 0.1,
  closingDays: 45,
  units: 'metric',
  dateLocale: 'en-GB',
  building: 0.97,
  aprPct: 7.8
};

export const rulesAt = ({ countryCode }: Pick<GeoPlace, 'countryCode'>): Rules =>
  RULES[countryCode.toUpperCase()] ?? ELSEWHERE;

export const HOSTS: Record<Portal, string> = {
  loopnet: 'www.loopnet.com',
  crexi: 'www.crexi.com',
  propertyads: 'www.propertyadsja.com',
  rightmove: 'www.rightmove.co.uk',
  immoscout: 'www.immobilienscout24.de'
};

/** Reports a careful buyer orders, dollars and days where wages are those of the US. */
export const CHECKS: Record<
  CheckKind,
  { title: string; usd: number; perM2: number; days: [number, number]; what: string }
> = {
  title: {
    title: 'Title search',
    usd: 1400,
    perM2: 0,
    days: [4, 11],
    what: 'Who owns it, what is registered against it, who may cross it'
  },
  survey: {
    title: 'Boundary survey',
    usd: 3800,
    perM2: 0.5,
    days: [9, 21],
    what: 'Where the plot ends, flood level, what stands on the neighbours\u2019 side'
  },
  soil: {
    title: 'Environmental and soil report',
    usd: 4600,
    perM2: 0.7,
    days: [14, 28],
    what: 'What earlier users left in the ground, and what the ground carries'
  },
  structure: {
    title: 'Structure and roof',
    usd: 2900,
    perM2: 0.6,
    days: [5, 14],
    what: 'Roof, columns, slab loads, sprinklers, wiring'
  },
  grid: {
    title: 'Service capacity letter',
    usd: 950,
    perM2: 0,
    days: [10, 24],
    what: 'What the connection can really give, from the utility and not from the brochure'
  }
};

/* ------------------------------------------------------ tariffs -------------------------------------------------- */

const LARGE: Record<string, PowerTariff> = {
  jps: {
    name: 'Rate 50 MV Power Service, time of use',
    source: 'JPS rate schedule 2023 (OUR), demand and energy; IPP and fuel charge as billed about J$31 a kWh',
    currency: 'JMD',
    unit: 'kVA',
    bands: [
      { name: 'On-peak', hours: [[18, 22]], weekdays: true, energy: 5.52 + 31, demand: 1335.7 },
      { name: 'Part-peak', hours: [[6, 18]], weekdays: true, energy: 4.95 + 31, demand: 989.77 },
      { name: 'Off-peak', hours: [], energy: 4.82 + 31, demand: 353.17 }
    ],
    demand: 664.67,
    fixed: 9200,
    ratchet: 0.8,
    waterM3: 480
  },
  coned: {
    name: 'SC 9 General Large, high tension',
    source: 'Delivery $27.63 a kW: P.S.C. No. 12 Rate I, February 2026; supply at the average of the city',
    currency: 'USD',
    unit: 'kW',
    bands: [
      { name: 'Peak', hours: [[8, 22]], weekdays: true, energy: 0.128, demand: 0 },
      { name: 'Off-peak', hours: [], energy: 0.084, demand: 0 }
    ],
    demand: 27.63,
    fixed: 210,
    waterM3: 4.9
  },
  pge: {
    name: 'B-19 Medium General Demand TOU, primary',
    source: 'PG&E Electric Schedule B-19, winter and summer averaged over the year',
    currency: 'USD',
    unit: 'kW',
    bands: [
      { name: 'Peak', hours: [[16, 21]], energy: 0.153, demand: 13.76 },
      {
        name: 'Part-peak',
        hours: [
          [14, 16],
          [21, 23]
        ],
        energy: 0.118,
        demand: 2.85
      },
      { name: 'Off-peak', hours: [], energy: 0.103, demand: 0 }
    ],
    demand: 29.11,
    fixed: 1200,
    waterM3: 4.4
  },
  berlin: {
    name: 'Mittelspannung, über 2.500 h/a',
    source:
      'Stromnetz Berlin, Preisblatt 2026: 51,13 €/kW a und 2,35 ct/kWh; Beschaffung, Umlagen und Steuern geschätzt',
    currency: 'EUR',
    unit: 'kW',
    bands: [
      { name: 'Hochlast', hours: [[16, 20]], weekdays: true, energy: 0.189, demand: 0 },
      { name: 'Schwachlast', hours: [], energy: 0.163, demand: 0 }
    ],
    demand: 51.13 / 12,
    fixed: 95,
    waterM3: 4.1
  }
};
/** Dollars per kWh and per kW where nothing published has been looked up. */
const ABOUT: Record<string, [energy: number, demand: number, water: number]> = {
  US: [0.082, 15.5, 2.9],
  GB: [0.262, 6.4, 3.6],
  DE: [0.182, 9.5, 4.4],
  CA: [0.076, 11, 2.4],
  FR: [0.13, 8, 4.1],
  NL: [0.16, 7, 2],
  IE: [0.23, 6, 3],
  AU: [0.14, 11, 2.6],
  TT: [0.042, 8, 0.6],
  BB: [0.27, 14, 4],
  NG: [0.13, 0, 0.8],
  KE: [0.13, 7, 1.2],
  IN: [0.095, 5, 0.9],
  SG: [0.19, 9, 2.1],
  JP: [0.17, 11, 2.2],
  BR: [0.13, 7, 2.6],
  MX: [0.1, 9, 1.9]
};

export function tariffAt(place: GeoPlace, utilityId: string): PowerTariff {
  const berlin = place.countryCode.toUpperCase() === 'DE' && /berlin/i.test(place.city);
  const known = LARGE[berlin ? 'berlin' : utilityId];
  if (known) return known;
  const locality = tryService('locality');
  const currency = locality?.currency(place.countryCode) ?? 'USD';
  const rate = locality?.perUsd(currency) ?? 1;
  const [energy, demand, water] = ABOUT[place.countryCode.toUpperCase()] ?? [0.14, 9, 2];
  return {
    name: 'Large general service, time of use',
    source: 'estimate',
    currency,
    unit: 'kW',
    bands: [
      {
        name: 'Peak',
        hours: [[14, 20]],
        weekdays: true,
        energy: energy * 1.3 * rate,
        demand: demand * 0.45 * rate
      },
      { name: 'Off-peak', hours: [], energy: energy * 0.92 * rate, demand: 0 }
    ],
    demand: demand * 0.55 * rate,
    fixed: 160 * rate,
    waterM3: water * rate
  };
}
