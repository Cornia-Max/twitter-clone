import type { Cents } from '@/contracts/common';
import { hasWarehouses } from './shipping';
import type { Address } from './types';

/** Average combined state and local sales tax in percent (Tax Foundation, 2025). */
const US: Record<string, number> = {
  alabama: 9.29,
  alaska: 1.82,
  arizona: 8.38,
  arkansas: 9.45,
  california: 8.8,
  colorado: 7.81,
  connecticut: 6.35,
  delaware: 0,
  'district of columbia': 6,
  florida: 6.95,
  georgia: 7.42,
  hawaii: 4.5,
  idaho: 6.03,
  illinois: 8.87,
  indiana: 7,
  iowa: 6.94,
  kansas: 8.77,
  kentucky: 6,
  louisiana: 10.12,
  maine: 5.5,
  maryland: 6,
  massachusetts: 6.25,
  michigan: 6,
  minnesota: 8.04,
  mississippi: 7.06,
  missouri: 8.41,
  montana: 0,
  nebraska: 6.97,
  nevada: 8.24,
  'new hampshire': 0,
  'new jersey': 6.6,
  'new mexico': 7.62,
  'new york': 8.53,
  'north carolina': 7,
  'north dakota': 7.05,
  ohio: 7.24,
  oklahoma: 8.99,
  oregon: 0,
  pennsylvania: 6.34,
  'rhode island': 7,
  'south carolina': 7.5,
  'south dakota': 6.11,
  tennessee: 9.56,
  texas: 8.2,
  utah: 7.32,
  vermont: 6.36,
  virginia: 5.77,
  washington: 9.43,
  'west virginia': 6.57,
  wisconsin: 5.7,
  wyoming: 5.44
};
const CODES: Record<string, string> = {
  AL: 'alabama',
  AK: 'alaska',
  AZ: 'arizona',
  AR: 'arkansas',
  CA: 'california',
  CO: 'colorado',
  CT: 'connecticut',
  DE: 'delaware',
  DC: 'district of columbia',
  FL: 'florida',
  GA: 'georgia',
  HI: 'hawaii',
  ID: 'idaho',
  IL: 'illinois',
  IN: 'indiana',
  IA: 'iowa',
  KS: 'kansas',
  KY: 'kentucky',
  LA: 'louisiana',
  ME: 'maine',
  MD: 'maryland',
  MA: 'massachusetts',
  MI: 'michigan',
  MN: 'minnesota',
  MS: 'mississippi',
  MO: 'missouri',
  MT: 'montana',
  NE: 'nebraska',
  NV: 'nevada',
  NH: 'new hampshire',
  NJ: 'new jersey',
  NM: 'new mexico',
  NY: 'new york',
  NC: 'north carolina',
  ND: 'north dakota',
  OH: 'ohio',
  OK: 'oklahoma',
  OR: 'oregon',
  PA: 'pennsylvania',
  RI: 'rhode island',
  SC: 'south carolina',
  SD: 'south dakota',
  TN: 'tennessee',
  TX: 'texas',
  UT: 'utah',
  VT: 'vermont',
  VA: 'virginia',
  WA: 'washington',
  WV: 'west virginia',
  WI: 'wisconsin',
  WY: 'wyoming'
};

/** 'California' or 'CA' to 'CA'; anything else stays what it is. */
export const stateCode = (region: string): string => {
  const wanted = region.trim().toLowerCase();
  return (
    Object.entries(CODES).find(([code, name]) => name === wanted || code.toLowerCase() === wanted)?.[0] ??
    region
  );
};

/** In the US the shop collects sales tax. Elsewhere prices already contain it. */
export function salesTax(cents: Cents, address: Pick<Address, 'countryCode' | 'region'>): Cents {
  if (address.countryCode.toUpperCase() !== 'US') return 0;
  const region = address.region.trim();
  const rate = US[region.toLowerCase()] ?? US[CODES[region.toUpperCase()] ?? ''] ?? 6.5;
  return Math.round((cents * rate) / 100);
}

/** Deposit for customs and tax on parcels from abroad. */
export const importFees = (cents: Cents, countryCode: string): Cents =>
  hasWarehouses(countryCode) ? 0 : Math.round(cents * 0.19 + 400);
