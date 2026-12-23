import { closest, folded as fold } from '@/mirror/spelling';
import type { GeoPlace } from '@/contracts/common';

/** Large cities with their coordinates and time zones, for a first guess and for when the place search is offline. */
const TABLE = `Abidjan||Côte d'Ivoire|CI|5.36|-4.01|Africa/Abidjan
Accra||Ghana|GH|5.56|-0.2|Africa/Accra
Addis Ababa||Ethiopia|ET|9.02|38.75|Africa/Addis_Ababa
Amsterdam|North Holland|Netherlands|NL|52.37|4.89|Europe/Amsterdam
Athens|Attica|Greece|GR|37.98|23.73|Europe/Athens
Atlanta|Georgia|United States|US|33.75|-84.39|America/New_York
Auckland||New Zealand|NZ|-36.85|174.76|Pacific/Auckland
Baghdad||Iraq|IQ|33.34|44.4|Asia/Baghdad
Bangkok||Thailand|TH|13.75|100.5|Asia/Bangkok
Barcelona|Catalonia|Spain|ES|41.39|2.16|Europe/Madrid
Beijing||China|CN|39.91|116.4|Asia/Shanghai
Belgrade||Serbia|RS|44.8|20.47|Europe/Belgrade
Bengaluru|Karnataka|India|IN|12.97|77.59|Asia/Kolkata
Berlin||Germany|DE|52.52|13.41|Europe/Berlin
Bogotá||Colombia|CO|4.61|-74.08|America/Bogota
Boston|Massachusetts|United States|US|42.36|-71.06|America/New_York
Brisbane|Queensland|Australia|AU|-27.47|153.03|Australia/Brisbane
Brussels||Belgium|BE|50.85|4.35|Europe/Brussels
Bucharest||Romania|RO|44.43|26.11|Europe/Bucharest
Budapest||Hungary|HU|47.5|19.04|Europe/Budapest
Buenos Aires||Argentina|AR|-34.61|-58.38|America/Argentina/Buenos_Aires
Cairo||Egypt|EG|30.06|31.25|Africa/Cairo
Cape Town|Western Cape|South Africa|ZA|-33.93|18.42|Africa/Johannesburg
Casablanca||Morocco|MA|33.59|-7.61|Africa/Casablanca
Chicago|Illinois|United States|US|41.85|-87.65|America/Chicago
Copenhagen||Denmark|DK|55.68|12.57|Europe/Copenhagen
Dallas|Texas|United States|US|32.78|-96.81|America/Chicago
Delhi||India|IN|28.65|77.23|Asia/Kolkata
Denver|Colorado|United States|US|39.74|-104.98|America/Denver
Dhaka||Bangladesh|BD|23.71|90.41|Asia/Dhaka
Dubai||United Arab Emirates|AE|25.08|55.31|Asia/Dubai
Dublin||Ireland|IE|53.33|-6.25|Europe/Dublin
Hanoi||Vietnam|VN|21.02|105.84|Asia/Bangkok
Helsinki||Finland|FI|60.17|24.94|Europe/Helsinki
Ho Chi Minh City||Vietnam|VN|10.82|106.63|Asia/Ho_Chi_Minh
Hong Kong||Hong Kong|HK|22.28|114.17|Asia/Hong_Kong
Honolulu|Hawaii|United States|US|21.31|-157.86|Pacific/Honolulu
Houston|Texas|United States|US|29.76|-95.36|America/Chicago
Istanbul||Türkiye|TR|41.01|28.95|Europe/Istanbul
Jakarta||Indonesia|ID|-6.21|106.85|Asia/Jakarta
Jerusalem||Israel|IL|31.77|35.22|Asia/Jerusalem
Johannesburg|Gauteng|South Africa|ZA|-26.2|28.04|Africa/Johannesburg
Karachi|Sindh|Pakistan|PK|24.86|67.01|Asia/Karachi
Kathmandu||Nepal|NP|27.7|85.32|Asia/Kathmandu
Kuala Lumpur||Malaysia|MY|3.14|101.69|Asia/Kuala_Lumpur
Kyiv||Ukraine|UA|50.45|30.52|Europe/Kyiv
Lagos||Nigeria|NG|6.45|3.39|Africa/Lagos
Lahore|Punjab|Pakistan|PK|31.56|74.35|Asia/Karachi
Lima||Peru|PE|-12.04|-77.03|America/Lima
Lisbon||Portugal|PT|38.72|-9.13|Europe/Lisbon
London|England|United Kingdom|GB|51.51|-0.13|Europe/London
Los Angeles|California|United States|US|34.05|-118.24|America/Los_Angeles
Madrid||Spain|ES|40.42|-3.7|Europe/Madrid
Manila||Philippines|PH|14.6|120.98|Asia/Manila
Melbourne|Victoria|Australia|AU|-37.81|144.96|Australia/Melbourne
Mexico City||Mexico|MX|19.43|-99.13|America/Mexico_City
Miami|Florida|United States|US|25.77|-80.19|America/New_York
Milan|Lombardy|Italy|IT|45.46|9.19|Europe/Rome
Montreal|Quebec|Canada|CA|45.51|-73.59|America/Toronto
Moscow||Russia|RU|55.75|37.62|Europe/Moscow
Mumbai|Maharashtra|India|IN|19.07|72.88|Asia/Kolkata
Munich|Bavaria|Germany|DE|48.14|11.58|Europe/Berlin
Nairobi||Kenya|KE|-1.28|36.82|Africa/Nairobi
New York|New York|United States|US|40.71|-74.01|America/New_York
Osaka||Japan|JP|34.69|135.5|Asia/Tokyo
Oslo||Norway|NO|59.91|10.75|Europe/Oslo
Paris|Île-de-France|France|FR|48.85|2.35|Europe/Paris
Perth|Western Australia|Australia|AU|-31.95|115.86|Australia/Perth
Phoenix|Arizona|United States|US|33.45|-112.07|America/Phoenix
Prague||Czechia|CZ|50.09|14.42|Europe/Prague
Riyadh||Saudi Arabia|SA|24.69|46.72|Asia/Riyadh
Rome|Lazio|Italy|IT|41.89|12.51|Europe/Rome
San Francisco|California|United States|US|37.77|-122.42|America/Los_Angeles
Santiago||Chile|CL|-33.46|-70.65|America/Santiago
São Paulo|São Paulo|Brazil|BR|-23.55|-46.64|America/Sao_Paulo
Seattle|Washington|United States|US|47.61|-122.33|America/Los_Angeles
Seoul||South Korea|KR|37.57|126.98|Asia/Seoul
Shanghai||China|CN|31.22|121.46|Asia/Shanghai
Singapore||Singapore|SG|1.29|103.85|Asia/Singapore
Sofia||Bulgaria|BG|42.7|23.32|Europe/Sofia
Stockholm||Sweden|SE|59.33|18.07|Europe/Stockholm
Sydney|New South Wales|Australia|AU|-33.87|151.21|Australia/Sydney
Taipei||Taiwan|TW|25.05|121.53|Asia/Taipei
Tashkent||Uzbekistan|UZ|41.26|69.22|Asia/Tashkent
Tokyo||Japan|JP|35.69|139.69|Asia/Tokyo
Toronto|Ontario|Canada|CA|43.7|-79.42|America/Toronto
Tunis||Tunisia|TN|36.82|10.17|Africa/Tunis
Vancouver|British Columbia|Canada|CA|49.25|-123.12|America/Vancouver
Vienna||Austria|AT|48.21|16.37|Europe/Vienna
Warsaw||Poland|PL|52.23|21.01|Europe/Warsaw
Washington|District of Columbia|United States|US|38.9|-77.04|America/New_York
Zurich||Switzerland|CH|47.37|8.55|Europe/Zurich`;

export const CITIES: GeoPlace[] = TABLE.split('\n').map((line) => {
  const [city, region, country, countryCode, lat, lon, timezone] = line.split('|');
  return { city, region, country, countryCode, lat: Number(lat), lon: Number(lon), timezone };
});

/** Zones renamed over the years; browsers still report either name. */
const ALIAS: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Europe/Kiev': 'Europe/Kyiv',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires'
};

/** A city in the same time zone, preferring the one the zone is named after. Null when none is known. */
export function cityForZone(zone: string): GeoPlace | null {
  const wanted = ALIAS[zone] ?? zone;
  const same = CITIES.filter((place) => place.timezone === wanted);
  const named = wanted.split('/').at(-1)?.replace(/_/g, ' ');
  return same.find((place) => fold(place.city) === fold(named ?? '')) ?? same[0] ?? null;
}

/** Built-in cities matching a typed name, accents optional, and spelling mistakes if nothing else fits. */
export function findCities(query: string): GeoPlace[] {
  const wanted = fold(query);
  if (!wanted) return [];
  const exact = CITIES.filter(
    (place) => fold(place.city).startsWith(wanted) || fold(place.country) === wanted
  );
  return exact.length ? exact : closest(query, CITIES, (place) => place.city);
}

export const placeDetail = (place: GeoPlace): string =>
  [place.region !== place.city && place.region, place.country !== place.city && place.country]
    .filter(Boolean)
    .join(', ');
