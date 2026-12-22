import { getPlayer } from '@/world/player';
import type { Address } from './types';

export const STATES: [string, string][] =
  'AL Alabama|AK Alaska|AZ Arizona|AR Arkansas|CA California|CO Colorado|CT Connecticut|DE Delaware|DC District of Columbia|FL Florida|GA Georgia|HI Hawaii|ID Idaho|IL Illinois|IN Indiana|IA Iowa|KS Kansas|KY Kentucky|LA Louisiana|ME Maine|MD Maryland|MA Massachusetts|MI Michigan|MN Minnesota|MS Mississippi|MO Missouri|MT Montana|NE Nebraska|NV Nevada|NH New Hampshire|NJ New Jersey|NM New Mexico|NY New York|NC North Carolina|ND North Dakota|OH Ohio|OK Oklahoma|OR Oregon|PA Pennsylvania|RI Rhode Island|SC South Carolina|SD South Dakota|TN Tennessee|TX Texas|UT Utah|VT Vermont|VA Virginia|WA Washington|WV West Virginia|WI Wisconsin|WY Wyoming'
    .split('|')
    .map((row) => [row.slice(0, 2), row.slice(3)]);
export const stateCode = (region: string): string =>
  STATES.find(([code, name]) => name === region || code === region)?.[0] ?? '';

/** ISO 3166, without places nobody lives in. */
const CODES =
  'AD AE AF AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BI BJ BM BN BO BQ BR BS BT BW BY BZ CA CD CF CG CH CI CL CM CN CO CR CV CW CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IS IT JE JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MG MK ML MM MN MO MQ MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PR PS PT PY QA RE RO RS RW SA SB SC SE SG SI SK SL SM SN SO SR ST SV SX SZ TC TD TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VC VE VG VN VU WS YE ZA ZM ZW';

const names = new Intl.DisplayNames('en', { type: 'region' });
export const countryName = (code: string): string => names.of(code) ?? code;
export const COUNTRIES: { value: string; label: string }[] = CODES.split(' ')
  .map((value) => ({ value, label: countryName(value) }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** Starts where the player lives. */
export function homeAddress(): Address {
  const home = getPlayer()?.home;
  const country = home?.countryCode || 'US';
  const region = home?.region === home?.city ? '' : (home?.region ?? '');
  return {
    line1: '',
    city: home?.city ?? '',
    state: country === 'US' ? stateCode(region) || 'CA' : region,
    zip: '',
    country
  };
}

/** Many countries have no postal codes, or none that anybody uses. */
export function addressProblem(address?: Address): string | null {
  if (!address?.line1.trim() || !address.city.trim()) return 'Enter a complete address.';
  if (address.country === 'US' && !/^\d{5}$/.test(address.zip))
    return 'Enter a complete address with a 5-digit ZIP code.';
  return null;
}

/** The lines below the street. */
export const placeLines = ({ city, state, zip, country }: Address): string[] =>
  country === 'US'
    ? [`${city}, ${state} ${zip}`]
    : [[city, state].filter(Boolean).join(', ') + (zip ? ` ${zip}` : ''), countryName(country)];
export const addressLine = (address: Address): string =>
  [address.line1, address.line2, ...placeLines(address)].filter(Boolean).join(', ');
