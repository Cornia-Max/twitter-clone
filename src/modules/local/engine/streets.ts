import type { GeoPlace } from '@/contracts/common';

export interface Spot {
  name: string;
  address: string;
  lat: number;
  lon: number;
}

/** Real places of the given kinds around a point, for the streets they are in. */
export async function spotsNear(
  { lat, lon }: GeoPlace,
  tags: string[],
  radius: number,
  enough: number
): Promise<Spot[]> {
  const found: Spot[] = [];
  for (const q of tags) {
    if (found.length >= enough) break;
    const query = new URLSearchParams({
      q,
      lat: String(lat),
      lon: String(lon),
      radius: String(radius),
      bounded: '1',
      limit: '30'
    });
    const answer = await fetch(`/api/mirror/places?${query}`)
      .then((response) => (response.ok ? (response.json() as Promise<Spot[]>) : []))
      .catch(() => []);
    found.push(...answer.filter(({ address }) => streetOf(address)));
  }
  return found;
}

/** Names of the quarters around a point: 'East Williamsburg', 'Elmhurst'. */
export async function quartersNear({ lat, lon }: GeoPlace): Promise<Spot[]> {
  const all = await Promise.all(
    ['neighbourhood', 'suburb'].map((kind) =>
      fetch(
        `/api/mirror/places?${new URLSearchParams({ q: `[place=${kind}]`, lat: String(lat), lon: String(lon), radius: '0.09', bounded: '1', limit: '40' })}`
      )
        .then((response) => (response.ok ? (response.json() as Promise<Spot[]>) : []))
        .catch(() => [])
    )
  );
  return all.flat().filter(({ name }) => name);
}

/** Distance in miles, good enough within a city. */
export function milesBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const x = (a.lon - b.lon) * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, a.lat - b.lat) * 69.1;
}

/** '1201 Market Street, Civic Center' without the number. Empty when the first part is no street. */
export function streetOf(address: string): string {
  const first = address.split(',')[0].trim();
  const street = first.replace(/^\d+[a-z]?(\s*-\s*\d+[a-z]?)?\s+|\s+\d+[a-z]?$/gi, '').trim();
  return first === street &&
    !/\b(street|st|avenue|ave|road|rd|boulevard|blvd|drive|lane|way|place|terrace|crescent|stra(ss|ß)e|rue|calle|rua|via|allee|weg|laan)\b|stra(ss|ß)e$|straat$|weg$/i.test(
      street
    )
    ? ''
    : street;
}

const STATES =
  'Alabama AL Alaska AK Arizona AZ Arkansas AR California CA Colorado CO Connecticut CT Delaware DE Florida FL Georgia GA Hawaii HI Idaho ID Illinois IL Indiana IN Iowa IA Kansas KS Kentucky KY Louisiana LA Maine ME Maryland MD Massachusetts MA Michigan MI Minnesota MN Mississippi MS Missouri MO Montana MT Nebraska NE Nevada NV New_Hampshire NH New_Jersey NJ New_Mexico NM New_York NY North_Carolina NC North_Dakota ND Ohio OH Oklahoma OK Oregon OR Pennsylvania PA Rhode_Island RI South_Carolina SC South_Dakota SD Tennessee TN Texas TX Utah UT Vermont VT Virginia VA Washington WA West_Virginia WV Wisconsin WI Wyoming WY Ontario ON Quebec QC British_Columbia BC Alberta AB Manitoba MB Nova_Scotia NS'.split(
    ' '
  );

/** The second line of a postal address: 'New York, NY', 'Kingston'. */
export function townLine({ city, region, countryCode }: GeoPlace): string {
  const at = /^(US|CA)$/i.test(countryCode) ? STATES.indexOf(region.replace(/ /g, '_')) : -1;
  if (at >= 0) return `${city}, ${STATES[at + 1]}`;
  return [city, region].filter((part, i, all) => part && all.indexOf(part) === i).join(', ');
}
