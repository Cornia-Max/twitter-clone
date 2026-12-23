import { MirrorError } from './guard';
import { closest } from '../spelling';
import { getJson, request, requestOk } from './http';
import { httpsUrl, num, plain, toMs } from './text';
import type { GeoPlace } from '@/contracts/common';
import type { HazardItem, WeatherNow } from '@/contracts/mirror';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/* ----------------------------------------------------- weather ---------------------------------------------------- */

type Series = Record<string, (number | null)[] | undefined>;
export interface OpenMeteo {
  timezone?: string;
  utc_offset_seconds?: number;
  current?: Record<string, number | undefined>;
  hourly?: Series;
  daily?: Series;
}

const forecastUrl = (lat: number, lon: number): string =>
  `https://api.open-meteo.com/v1/forecast?${new URLSearchParams({
    latitude: lat.toFixed(3),
    longitude: lon.toFixed(3),
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,pressure_msl',
    hourly: 'temperature_2m,weather_code,precipitation_probability,uv_index,visibility',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,snowfall_sum,wind_gusts_10m_max,sunrise,sunset',
    forecast_days: '10',
    timezone: 'auto',
    timeformat: 'unixtime'
  })}`;

export function weatherFromOpenMeteo(raw: OpenMeteo, now = Date.now()): WeatherNow | null {
  const { current, hourly = {}, daily = {} } = raw;
  if (!current) return null;
  const at = (series: Series, key: string, i: number): number => num(series[key]?.[i]);
  const hours = (hourly.time ?? []).map((time, i) => ({
    at: num(time) * 1000,
    tempC: at(hourly, 'temperature_2m', i),
    code: at(hourly, 'weather_code', i),
    precipProb: at(hourly, 'precipitation_probability', i)
  }));
  const thisHour = Math.max(
    0,
    hours.findIndex((hour) => hour.at > now - HOUR)
  );
  const visibility = hourly.visibility?.[thisHour];
  return {
    tempC: num(current.temperature_2m),
    feelsLikeC: num(current.apparent_temperature),
    humidity: num(current.relative_humidity_2m),
    windKph: num(current.wind_speed_10m),
    gustKph: current.wind_gusts_10m,
    windDirection: current.wind_direction_10m,
    pressureHpa: current.pressure_msl,
    uvIndex: hourly.uv_index?.[thisHour] ?? undefined,
    visibilityKm: visibility ? visibility / 1000 : undefined,
    code: num(current.weather_code),
    isDay: !!current.is_day,
    hourly: hours.slice(thisHour, thisHour + 48),
    daily: (daily.time ?? []).map((time, i) => ({
      at: num(time) * 1000,
      minC: at(daily, 'temperature_2m_min', i),
      maxC: at(daily, 'temperature_2m_max', i),
      code: at(daily, 'weather_code', i),
      precipProb: at(daily, 'precipitation_probability_max', i),
      sunriseAt: at(daily, 'sunrise', i) * 1000 || undefined,
      sunsetAt: at(daily, 'sunset', i) * 1000 || undefined
    }))
  };
}

interface MetNo {
  properties?: {
    timeseries?: {
      time?: string;
      data?: {
        instant?: { details?: Record<string, number | undefined> };
        next_1_hours?: MetPeriod;
        next_6_hours?: MetPeriod;
      };
    }[];
  };
}
interface MetPeriod {
  summary?: { symbol_code?: string };
  details?: { precipitation_amount?: number };
}

/** MET Norway's symbol names in WMO weather codes. */
export function codeFromSymbol(symbol: string): number {
  const name = symbol.replace(/_(day|night|polartwilight)$/, '');
  if (name.includes('thunder')) return 95;
  if (name === 'clearsky') return 0;
  if (name === 'fair') return 1;
  if (name === 'partlycloudy') return 2;
  if (name === 'cloudy') return 3;
  if (name === 'fog') return 45;
  const level = name.startsWith('light') ? 0 : name.startsWith('heavy') ? 2 : 1;
  if (name.includes('sleet')) return level === 2 ? 67 : 66;
  if (name.includes('snow')) return name.includes('showers') ? (level === 2 ? 86 : 85) : [71, 73, 75][level];
  if (name.includes('rain')) return (name.includes('showers') ? [80, 81, 82] : [61, 63, 65])[level];
  return 3;
}

/** Apparent temperature after Steadman, as used by most weather services (wind in m/s). */
const feelsLike = (tempC: number, humidity: number, wind: number): number => {
  const vapour = (humidity / 100) * 6.105 * Math.exp((17.27 * tempC) / (237.7 + tempC));
  return Math.round((tempC + 0.33 * vapour - 0.7 * wind - 4) * 10) / 10;
};

export function weatherFromMetNo(raw: MetNo, lon: number): WeatherNow | null {
  const steps = (raw.properties?.timeseries ?? []).map((step) => {
    const period = step.data?.next_1_hours ?? step.data?.next_6_hours;
    const rain = num(period?.details?.precipitation_amount);
    return {
      at: toMs(step.time),
      symbol: period?.summary?.symbol_code ?? '',
      details: step.data?.instant?.details ?? {},
      // This source forecasts amounts, not probabilities: wet or dry is all we can honestly say.
      precipProb: rain >= 0.5 ? 90 : rain > 0 ? 50 : 0
    };
  });
  const first = steps[0];
  if (!first) return null;
  const temp = (step: (typeof steps)[number]): number => num(step.details.air_temperature);
  // No timezone in the answer; solar time is close enough to group steps into days.
  const shift = Math.round(lon / 15) * HOUR;
  const days = new Map<number, typeof steps>();
  for (const step of steps) {
    const day = Math.floor((step.at + shift) / DAY);
    days.set(day, [...(days.get(day) ?? []), step]);
  }
  const wind = num(first.details.wind_speed);
  const humidity = num(first.details.relative_humidity);
  const hourOfDay = ((first.at + shift) % DAY) / HOUR;
  return {
    tempC: temp(first),
    feelsLikeC: feelsLike(temp(first), humidity, wind),
    humidity,
    windKph: Math.round(wind * 36) / 10,
    windDirection: first.details.wind_from_direction,
    pressureHpa: first.details.air_pressure_at_sea_level,
    code: codeFromSymbol(first.symbol),
    isDay: /_day$/.test(first.symbol) || (!/_night$/.test(first.symbol) && hourOfDay >= 7 && hourOfDay < 19),
    hourly: steps.slice(0, 48).map((step) => ({
      at: step.at,
      tempC: temp(step),
      code: codeFromSymbol(step.symbol),
      precipProb: step.precipProb
    })),
    daily: [...days.entries()].slice(0, 8).map(([day, entries]) => ({
      at: day * DAY - shift,
      minC: Math.min(...entries.map(temp)),
      maxC: Math.max(...entries.map(temp)),
      code: Math.max(...entries.map((entry) => codeFromSymbol(entry.symbol))),
      precipProb: Math.max(...entries.map((entry) => entry.precipProb))
    }))
  };
}

export async function weather(lat: number, lon: number): Promise<WeatherNow | null> {
  try {
    return weatherFromOpenMeteo(await getJson<OpenMeteo>(forecastUrl(lat, lon)));
  } catch {
    const point = `lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`;
    return weatherFromMetNo(
      await getJson<MetNo>(`https://api.met.no/weatherapi/locationforecast/2.0/compact?${point}`),
      lon
    );
  }
}

/* ----------------------------------------------------- hazards ---------------------------------------------------- */

export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
}

interface NwsAlerts {
  features?: {
    properties?: {
      id?: string;
      event?: string;
      headline?: string;
      description?: string;
      severity?: string;
      onset?: string;
      effective?: string;
      ends?: string | null;
      expires?: string;
      status?: string;
      messageType?: string;
    };
  }[];
}
const SEVERITY: Record<string, HazardItem['severity']> = {
  Extreme: 'extreme',
  Severe: 'severe',
  Moderate: 'moderate'
};

export const hazardsFromNws = (answer: NwsAlerts): HazardItem[] =>
  (answer.features ?? []).flatMap(({ properties: alert }) =>
    alert?.id && alert.event && alert.status !== 'Test' && alert.messageType !== 'Cancel'
      ? [
          {
            id: alert.id,
            kind: 'alert' as const,
            title: alert.event,
            detail: plain(alert.headline ?? alert.description ?? '').slice(0, 600),
            severity: SEVERITY[alert.severity ?? ''] ?? 'minor',
            startsAt: toMs(alert.onset ?? alert.effective),
            endsAt: toMs(alert.ends ?? alert.expires) || undefined,
            url: 'https://www.weather.gov/alerts'
          }
        ]
      : []
  );

interface NhcStorms {
  activeStorms?: {
    id?: string;
    name?: string;
    classification?: string;
    intensity?: string;
    latitudeNumeric?: number;
    longitudeNumeric?: number;
    movementDir?: number;
    movementSpeed?: number;
    lastUpdate?: string;
    publicAdvisory?: { url?: string };
  }[];
}
const STORM_KIND: Record<string, string> = {
  HU: 'Hurricane',
  TS: 'Tropical Storm',
  TD: 'Tropical Depression',
  STS: 'Subtropical Storm',
  STD: 'Subtropical Depression',
  PTC: 'Potential Tropical Cyclone',
  PC: 'Post-Tropical Cyclone'
};
const category = (knots: number): number =>
  knots >= 137 ? 5 : knots >= 113 ? 4 : knots >= 96 ? 3 : knots >= 83 ? 2 : knots >= 64 ? 1 : 0;

export const hazardsFromNhc = (answer: NhcStorms, lat: number, lon: number): HazardItem[] =>
  (answer.activeStorms ?? []).flatMap((storm): HazardItem[] => {
    if (!storm.id || !Number.isFinite(storm.latitudeNumeric) || !Number.isFinite(storm.longitudeNumeric))
      return [];
    const away = Math.round(distanceKm(lat, lon, storm.latitudeNumeric!, storm.longitudeNumeric!));
    if (away > 1600) return [];
    const knots = num(storm.intensity);
    const level = category(knots);
    const name = `${STORM_KIND[storm.classification ?? ''] ?? 'Storm'} ${storm.name ?? ''}`.trim();
    return [
      {
        id: `nhc:${storm.id}`,
        kind: 'storm',
        title: level ? `${name}, category ${level}` : name,
        detail: `${name} is ${away} km away with sustained winds of ${Math.round(knots * 1.852)} km/h${
          storm.movementSpeed ? `, moving at ${Math.round(storm.movementSpeed * 1.609)} km/h` : ''
        }. Source: National Hurricane Center.`,
        severity:
          away < 300
            ? level >= 3
              ? 'extreme'
              : level
                ? 'severe'
                : 'moderate'
            : level >= 3 && away < 800
              ? 'severe'
              : 'minor',
        startsAt: toMs(storm.lastUpdate) || Date.now(),
        lat: storm.latitudeNumeric,
        lon: storm.longitudeNumeric,
        url: httpsUrl(storm.publicAdvisory?.url) ?? 'https://www.nhc.noaa.gov/'
      }
    ];
  });

interface Quakes {
  features?: {
    id?: string;
    properties?: { mag?: number; place?: string; time?: number; url?: string; title?: string };
    geometry?: { coordinates?: number[] };
  }[];
}
export const hazardsFromUsgs = (answer: Quakes, lat: number, lon: number): HazardItem[] =>
  (answer.features ?? []).flatMap(({ id, properties, geometry }): HazardItem[] => {
    const [quakeLon, quakeLat, depth] = geometry?.coordinates ?? [];
    if (!id || !properties || quakeLat === undefined) return [];
    const magnitude = num(properties.mag);
    const away = Math.round(distanceKm(lat, lon, quakeLat, quakeLon));
    // Shaking falls off by roughly one magnitude for every tripling of the distance.
    const felt = magnitude - Math.max(0, Math.log(Math.max(away, 1) / 30) / Math.log(3));
    return [
      {
        id: `usgs:${id}`,
        kind: 'quake',
        title: `Magnitude ${magnitude.toFixed(1)} earthquake`,
        detail: `${properties.place ?? 'Unknown location'}, ${away} km away, ${Math.round(num(depth))} km deep. Source: USGS.`,
        severity: felt >= 7 ? 'extreme' : felt >= 6 ? 'severe' : felt >= 5 ? 'moderate' : 'minor',
        startsAt: num(properties.time),
        lat: quakeLat,
        lon: quakeLon,
        url: httpsUrl(properties.url)
      }
    ];
  });

/** For places without an alert service we can read: what the forecast itself says is out of the ordinary. */
export function hazardsFromForecast(raw: OpenMeteo, now = Date.now()): HazardItem[] {
  const daily = raw.daily ?? {};
  return (daily.time ?? []).slice(0, 3).flatMap((time, i): HazardItem[] => {
    const start = num(time) * 1000;
    const value = (key: string): number | undefined => daily[key]?.[i] ?? undefined;
    const found: HazardItem[] = [];
    const add = (
      key: string,
      title: string,
      amount: number | undefined,
      [moderate, severe, extreme]: [number, number, number],
      detail: (amount: number) => string,
      sign = 1
    ): void => {
      if (amount === undefined || amount * sign < moderate * sign) return;
      const severity =
        amount * sign >= extreme * sign ? 'extreme' : amount * sign >= severe * sign ? 'severe' : 'moderate';
      found.push({
        id: `om:${key}:${start}`,
        kind: 'alert',
        title,
        detail: `${detail(amount)} Derived from the Open-Meteo forecast.`,
        severity,
        startsAt: Math.max(start, now - DAY),
        endsAt: start + DAY,
        url: 'https://open-meteo.com/'
      });
    };
    add(
      'wind',
      'Strong wind',
      value('wind_gusts_10m_max'),
      [75, 100, 130],
      (v) => `Gusts up to ${Math.round(v)} km/h.`
    );
    add(
      'heat',
      'Extreme heat',
      value('temperature_2m_max'),
      [37, 41, 45],
      (v) => `Up to ${Math.round(v)} °C.`
    );
    add(
      'cold',
      'Extreme cold',
      value('temperature_2m_min'),
      [-20, -28, -38],
      (v) => `Down to ${Math.round(v)} °C.`,
      -1
    );
    add(
      'rain',
      'Heavy rain',
      value('precipitation_sum'),
      [50, 90, 150],
      (v) => `Around ${Math.round(v)} mm of rain.`
    );
    add(
      'snow',
      'Heavy snow',
      value('snowfall_sum'),
      [15, 30, 60],
      (v) => `Around ${Math.round(v)} cm of snow.`
    );
    if ([96, 99].includes(value('weather_code') ?? 0))
      add('storm', 'Severe thunderstorms', 1, [1, 2, 3], () => 'Thunderstorms with hail expected.');
    return found.filter((hazard) => (hazard.endsAt ?? 0) > now);
  });
}

const ORDER = { extreme: 0, severe: 1, moderate: 2, minor: 3 };

async function weatherAlerts(lat: number, lon: number): Promise<HazardItem[]> {
  const response = await request(
    `https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`,
    { accept: 'application/geo+json' }
  );
  if (response.status === 200) return hazardsFromNws(response.json());
  // 400 "out of bounds" means the point is not in the United States.
  if (response.status === 400 || response.status === 404)
    return hazardsFromForecast(await getJson<OpenMeteo>(forecastUrl(lat, lon)));
  throw new MirrorError('status', 'Weather alerts unavailable', response.status);
}

export async function hazards(lat: number, lon: number): Promise<HazardItem[]> {
  const since = new Date(Date.now() - 3 * DAY).toISOString().slice(0, 19);
  const results = await Promise.allSettled([
    weatherAlerts(lat, lon),
    getJson<NhcStorms>('https://www.nhc.noaa.gov/CurrentStorms.json').then((a) =>
      hazardsFromNhc(a, lat, lon)
    ),
    getJson<Quakes>(
      `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&latitude=${lat}&longitude=${lon}&maxradiuskm=500&minmagnitude=4.5&starttime=${since}&limit=20`
    ).then((a) => hazardsFromUsgs(a, lat, lon))
  ]);
  if (results.every((result) => result.status === 'rejected'))
    throw (results[0] as PromiseRejectedResult).reason;
  return results
    .flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
    .sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || b.startsAt - a.startsAt);
}

/* ------------------------------------------------------ places ---------------------------------------------------- */

interface BigDataCloud {
  latitude?: number;
  longitude?: number;
  city?: string;
  locality?: string;
  principalSubdivision?: string;
  countryName?: string;
  countryCode?: string;
  localityInfo?: { informative?: { name?: string; description?: string }[] };
}
export function placeFromBigDataCloud(raw: BigDataCloud): GeoPlace | null {
  if (!raw.countryCode) return null;
  const zone = raw.localityInfo?.informative?.find((entry) => entry.description === 'time zone')?.name;
  return {
    lat: num(raw.latitude),
    lon: num(raw.longitude),
    city: raw.city || raw.locality || raw.principalSubdivision || '',
    region: raw.principalSubdivision ?? '',
    country: (raw.countryName ?? '')
      .replace(/ \(the\)$/i, '')
      .replace('United States of America', 'United States'),
    countryCode: raw.countryCode,
    timezone: zone ?? ''
  };
}

export async function reverseGeocode(lat: number, lon: number): Promise<GeoPlace | null> {
  const place = placeFromBigDataCloud(
    await getJson<BigDataCloud>(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
    )
  );
  if (!place || place.timezone) return place;
  const { timezone } = await getJson<OpenMeteo>(
    `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1`
  ).catch((): OpenMeteo => ({}));
  // Etc zones name the sign the other way round: UTC+2 is Etc/GMT-2.
  const hours = Math.round(lon / 15);
  return {
    ...place,
    timezone: timezone ?? (hours ? `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}` : 'UTC')
  };
}

interface Geocoded {
  results?: {
    name?: string;
    latitude?: number;
    longitude?: number;
    admin1?: string;
    country?: string;
    country_code?: string;
    timezone?: string;
    population?: number;
  }[];
}
export const placesFromOpenMeteo = (answer: Geocoded): GeoPlace[] =>
  (answer.results ?? []).flatMap((place) =>
    place.name && place.country_code
      ? [
          {
            lat: num(place.latitude),
            lon: num(place.longitude),
            city: place.name,
            region: place.admin1 ?? '',
            country: place.country ?? '',
            countryCode: place.country_code,
            timezone: place.timezone ?? 'UTC'
          }
        ]
      : []
  );

const STATES: Record<string, string> = Object.fromEntries(
  'AL Alabama,AK Alaska,AZ Arizona,AR Arkansas,CA California,CO Colorado,CT Connecticut,DE Delaware,DC District of Columbia,FL Florida,GA Georgia,HI Hawaii,ID Idaho,IL Illinois,IN Indiana,IA Iowa,KS Kansas,KY Kentucky,LA Louisiana,ME Maine,MD Maryland,MA Massachusetts,MI Michigan,MN Minnesota,MS Mississippi,MO Missouri,MT Montana,NE Nebraska,NV Nevada,NH New Hampshire,NJ New Jersey,NM New Mexico,NY New York,NC North Carolina,ND North Dakota,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,RI Rhode Island,SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VT Vermont,VA Virginia,WA Washington,WV West Virginia,WI Wisconsin,WY Wyoming,AB Alberta,BC British Columbia,MB Manitoba,NB New Brunswick,NL Newfoundland and Labrador,NS Nova Scotia,NT Northwest Territories,NU Nunavut,ON Ontario,PE Prince Edward Island,QC Quebec,SK Saskatchewan,YT Yukon'
    .toLowerCase()
    .split(',')
    .map((entry) => [entry.slice(0, 2), entry.slice(3)])
);
const COUNTRIES: Record<string, string> = { usa: 'us', 'u.s.': 'us', uk: 'gb', 'u.k.': 'gb', uae: 'ae' };

/** Whether `part`, one of the things somebody wrote behind the name of a town, is true of `place`. */
function liesIn(place: GeoPlace, part: string): boolean {
  const [region, country, code] = [place.region, place.country, place.countryCode].map((field) =>
    field.toLowerCase()
  );
  if (part.length === 2 || COUNTRIES[part])
    return code === (COUNTRIES[part] ?? part) || (/^(us|ca)$/.test(code) && region === STATES[part]);
  return region.startsWith(part) || country.startsWith(part);
}

/** "Paris, TX": those that fit what is behind the comma best, in the order they came. */
export function narrowed(places: GeoPlace[], wanted: string[]): GeoPlace[] {
  const parts = wanted.map((part) => part.trim().toLowerCase()).filter(Boolean);
  const fits = places.map((place) => parts.filter((part) => liesIn(place, part)).length);
  const best = Math.max(...fits);
  return places.filter((_, i) => fits[i] === best);
}

const geocode = async (name: string, count: number): Promise<Geocoded> =>
  (
    await requestOk(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=${count}&language=en`
    )
  ).json();

/** The beginnings of a name that are worth asking for, the longest first: 'kingst', 'kings', 'king', 'kin'. */
export const beginnings = (name: string): string[] =>
  [name.length - 1, name.length - 2, name.length - 3, Math.ceil(name.length / 2), 3]
    .filter((length, i, all) => length >= 3 && length < name.length && all.indexOf(length) === i)
    .map((length) => name.slice(0, length).trim());

/** The geocoder forgives nothing, but it finds every name that begins as asked: from those, the one that was meant. */
async function respelled(name: string): Promise<GeoPlace[]> {
  for (const start of beginnings(name)) {
    const { results = [] } = await geocode(start, 100);
    const near = closest(
      name,
      results.sort((a, b) => (b.population ?? 0) - (a.population ?? 0)),
      (place) => place.name ?? ''
    );
    if (near.length) return placesFromOpenMeteo({ results: near });
  }
  return [];
}

/** The geocoder knows single names only: "Portland, Oregon" is searched as "Portland" and narrowed down here. */
export async function searchPlace(query: string): Promise<GeoPlace[]> {
  const [name, ...rest] = query.split(',').map((part) => part.trim());
  if (!name) return [];
  const exact = placesFromOpenMeteo(await geocode(name, rest.length ? 50 : 10));
  return narrowed(exact.length ? exact : await respelled(name), rest).slice(0, 10);
}
