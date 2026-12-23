import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { rememberActor, getActor } from '@/world/actors';
import { persona } from '@/world/personas';
import { simulatedPhoneNumber } from '@/world/player';
import { rulesAt } from './country';
import { faultsOf } from './faults';
import { spotsAround } from './footprint';
import { inFull, slug } from './voice';
import { areaText, cash, fullAddress, now, property, sqft } from './state';
import type { Spot } from './footprint';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id, Ms } from '@/contracts/common';
import type { Listing, Portal } from '@/contracts/property';

/** The market of a week. Then some offers are gone and others have come. */
const FRESH: Ms = 7 * DAY;
const PAGE = 26;
const cityKey = ({ city, countryCode }: GeoPlace): string =>
  `${countryCode}:${city
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '')}`;

/** What a square metre is worth and rents for, dollars, for an ordinary hall there. */
export function levelAt(place: GeoPlace): { rentM2Year: number; saleM2: number } {
  const foot = tryService('locality')?.spaceLevel(place, 'warehouse') ?? 11;
  const rentM2Year = foot * 10.7639;
  return { rentM2Year, saleM2: rentM2Year / rulesAt(place).capRate };
}

const roundTo = (value: number, digits = 3): number => {
  const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, value))) - digits + 1);
  return Math.round(value / step) * step;
};

/** An offer on a real outline. Pure: the same spot in the same week is always offered the same way. */
export function offerOn(spot: Spot, place: GeoPlace, week: number, at: Ms): Listing {
  const id = `prop_${hash(`${spot.key}:${week}`).toString(36)}`;
  const r = rng(id);
  const rules = rulesAt(place);
  const { rentM2Year, saleM2 } = levelAt(place);
  const year = new Date(at).getUTCFullYear();
  const converted = !spot.land && spot.areaM2 > 900 && r.chance(0.07);
  const kind: Listing['kind'] = spot.land
    ? 'land'
    : converted
      ? 'converted'
      : r.chance(0.66)
        ? 'warehouse'
        : 'industrial';
  const built = spot.land
    ? undefined
    : r.weighted(
        [
          [1935, 1965, 2],
          [1965, 1985, 4],
          [1985, 2005, 5],
          [2005, year - 2, 3]
        ].map(([a, b, weight]) => ({ item: r.int(a, b), weight }))
      );
  const floors =
    !spot.land && spot.areaM2 < 1600 && (built ?? 2000) < 1960 && r.chance(0.5) ? r.int(2, 4) : 1;
  const floorM2 = spot.land ? 0 : Math.round(spot.areaM2 * floors);
  const lotM2 = spot.land ? spot.areaM2 : Math.round(spot.areaM2 * r.float(1.35, 2.9));
  const clearM = spot.land
    ? 0
    : floors > 1
      ? r.float(3.2, 4.3)
      : (built ?? 2000) > 1995
        ? r.float(6.5, 11.5)
        : r.float(4, 7.6);
  const base = spot.land ? 40 : 60 + floorM2 * (converted ? 0.9 : kind === 'industrial' ? 0.14 : 0.07);
  const claimed =
    [50, 75, 100, 150, 200, 300, 400, 600, 800, 1000, 1500, 2000, 3000, 4000].find(
      (kw) => kw >= base * r.float(0.7, 1.5)
    ) ?? 5000;
  // Brochures quote the size of the main switch. The meter often allows less.
  const realKw = r.chance(0.42) ? Math.round((claimed * r.float(0.35, 0.8)) / 10) * 10 : claimed;
  const age = built ? Math.max(0.72, 1.12 - (year - built) * 0.006) : 1;
  const deal: Listing['deal'] = spot.land
    ? 'sale'
    : r.chance(place.countryCode === 'DE' ? 0.68 : 0.52)
      ? 'lease'
      : 'sale';
  const size = Math.min(1.35, Math.max(0.78, (2600 / Math.max(300, floorM2 || 2600)) ** 0.11));
  const worthM2 = age * size * (converted ? 2.7 : kind === 'industrial' ? 1.06 : 1) * r.float(0.86, 1.2);
  const usd = spot.land
    ? saleM2 * lotM2 * 0.3 * r.float(0.75, 1.35)
    : deal === 'sale'
      ? saleM2 * floorM2 * worthM2
      : (rentM2Year * floorM2 * worthM2) / 12;
  const currency = tryService('locality')?.currency(place.countryCode) ?? 'USD';
  const ask = roundTo(usd * (tryService('locality')?.perUsd(currency) ?? 1));
  const zone = r.next();
  const codes =
    place.countryCode === 'US'
      ? ['M-2', 'M1-1', 'M1-5']
      : place.countryCode === 'GB'
        ? ['B8', 'B2', 'E(g)(iii)']
        : place.countryCode === 'DE'
          ? ['GI', 'GE', 'MI']
          : place.countryCode === 'JM'
            ? ['Industrial 2', 'Industrial 1', 'Mixed use']
            : ['I-2', 'I-1', 'Mixed'];
  const [code, dataHall] =
    spot.zone === 'industrial' && zone < 0.55
      ? [codes[0], 'allowed' as const]
      : zone < 0.86
        ? [codes[1], 'hearing' as const]
        : [codes[2], 'variance' as const];
  const shape = { kind, footprintM2: spot.areaM2, lotM2, built, powerKw: claimed };
  const street = spot.street;
  const number = spot.number ?? String(r.int(1, 190));
  const german = place.countryCode === 'DE';
  const address =
    spot.land && !spot.number
      ? german
        ? `${street}, Flurstück ${r.int(40, 900)}`
        : `Lot ${r.int(2, 48)}, ${street}`
      : german
        ? `${street} ${number}`
        : `${number} ${street}`;
  const area = place.city;
  const postedAt = at - r.float(0.02, 1) ** 1.4 * 120 * DAY;
  return {
    id,
    portals: rules.portals,
    kind,
    deal,
    title: address,
    body: '',
    highlights: [],
    address,
    area: place.countryCode === 'US' ? `${place.city}, ${place.region}` : area,
    place: { ...place, lat: spot.lat, lon: spot.lon },
    outline: spot.outline,
    footprintM2: spot.areaM2,
    floors,
    floorM2,
    lotM2,
    clearM: Math.round(clearM * 10) / 10,
    docks: spot.land || floors > 1 ? 0 : Math.min(24, Math.round((spot.areaM2 / 900) * r.float(0.3, 1.6))),
    gates: spot.land ? 0 : r.int(1, 3),
    built,
    zoning: { code, dataHall },
    powerKw: claimed,
    sprinklers: !spot.land && r.chance((built ?? 2000) > 1990 ? 0.75 : 0.35),
    currency,
    ask,
    brokerId: persona(`broker:${cityKey(place)}:${hash(id) % 9}`).id,
    history: [],
    postedAt,
    homesM: spot.homesM,
    pictures: [],
    secret: {
      reserve: roundTo(ask * r.float(0.8, 0.965)),
      faults: faultsOf(shape, realKw, r, year, id, rules.units),
      rivals: r.weighted([0, 0, 1, 1, 2, 3].map((item) => ({ item, weight: 1 }))),
      realKw
    }
  };
}

/** When the offer leaves the market if the player does nothing about it. */
export const leavesAt = ({ id, postedAt, secret }: Listing): Ms =>
  postedAt + rng(`leaves:${id}`).float(60, 260) * DAY * (1 / (1 + secret.rivals * 0.35));

const working = new Map<string, Promise<Listing[]>>();
export const onMarket = (place: GeoPlace, portal?: Portal, at: Ms = now()): Listing[] =>
  Object.values(property.get().listings).filter(
    (one) =>
      !one.goneAt &&
      one.postedAt <= at &&
      cityKey(one.place) === cityKey(place) &&
      (!portal || one.portals.includes(portal))
  );

export function look(place: GeoPlace, portal: Portal): Promise<Listing[]> {
  const at = now();
  settleMarket(at);
  const key = `${cityKey(place)}:${Math.floor(at / FRESH)}`;
  if (property.get().loaded[key]) {
    void illustrate(place);
    void describe(place);
    return Promise.resolve(onMarket(place, portal));
  }
  let work = working.get(key);
  if (!work) {
    work = fill(place, key, at).finally(() => working.delete(key));
    working.set(key, work);
  }
  return work.then(() => onMarket(place, portal));
}

async function fill(place: GeoPlace, key: string, at: Ms): Promise<Listing[]> {
  const spots = await spotsAround(place, key);
  if (!spots.length) return [];
  const present = onMarket(place);
  const taken = new Set(
    Object.values(property.get().listings).map(({ place: p }) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`)
  );
  const r = rng(key);
  const plots = r.sample(
    spots.filter(({ land }) => land),
    4
  );
  const halls = r.sample(
    spots.filter(({ land, key: k }) => !land && !taken.has(k)),
    Math.max(4, PAGE - present.length - plots.length)
  );
  const week = Math.floor(at / FRESH);
  const items = [...halls, ...plots.filter(({ key: k }) => !taken.has(k))]
    .map((spot) => offerOn(spot, place, week, at))
    .filter((one) => leavesAt(one) > at);
  property.set((s) => {
    for (const one of items) s.listings[one.id] ??= one;
    s.loaded[key] = at;
  });
  void illustrate(place);
  void describe(place);
  return items;
}

/** Offers that ran out are gone; asking prices of stale ones come down. */
export function settleMarket(at: Ms): void {
  const busy = new Set(
    Object.values(property.get().pursuits)
      .filter(({ stage }) => !['dead', 'done', 'talking'].includes(stage))
      .map(({ listingId }) => listingId)
  );
  const all = Object.values(property.get().listings).filter(({ goneAt, id }) => !goneAt && !busy.has(id));
  const gone = all.filter((one) => leavesAt(one) <= at);
  const cut = all.filter(
    (one) => !gone.includes(one) && at - Math.max(one.postedAt, one.history.at(-1)?.at ?? 0) > 95 * DAY
  );
  if (!gone.length && !cut.length) return;
  property.set((s) => {
    for (const { id } of gone) {
      s.listings[id].goneAt = leavesAt(s.listings[id]);
      s.listings[id].gone = 'sold';
    }
    for (const { id } of cut) {
      const one = s.listings[id];
      one.history.push({ at, ask: one.ask });
      one.ask = Math.max(one.secret.reserve, roundTo(one.ask * 0.95));
    }
  });
}

/* ----------------------------------------------------- pictures -------------------------------------------------- */

/** The real roof from above where a survey publishes its photos for everybody. */
export function aerialOf(
  { place, outline }: Listing,
  width = 900,
  height = 600
): { url: string; credit: string; page: string } | undefined {
  const reach = Math.max(45, Math.max(...outline.flat().map(Math.abs)) * 1.7);
  const north = reach / 110_574;
  const east = (reach * (width / height)) / (111_320 * Math.cos((place.lat * Math.PI) / 180));
  const [w, s, e, n] = [place.lon - east, place.lat - north, place.lon + east, place.lat + north].map((v) =>
    v.toFixed(6)
  );
  if (place.countryCode === 'US')
    return {
      url: `https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage?bbox=${w},${s},${e},${n}&bboxSR=4326&imageSR=3857&size=${width},${height}&format=jpg&f=image`,
      credit: 'USDA NAIP, U.S. Geological Survey',
      page: 'https://www.usgs.gov/centers/eros/science/usgs-eros-archive-aerial-photography-national-agriculture-imagery-program-naip'
    };
  if (place.countryCode === 'DE' && /berlin/i.test(place.city))
    return {
      url: `https://gdi.berlin.de/services/wms/truedop_2024?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=truedop_2024&STYLES=&CRS=EPSG:4326&BBOX=${s},${w},${n},${e}&WIDTH=${width}&HEIGHT=${height}&FORMAT=image/jpeg`,
      credit: 'Geoportal Berlin / TrueDOP 2024, dl-de/zero-2-0',
      page: 'https://daten.berlin.de'
    };
  return undefined;
}

const LOOKS: Record<Listing['kind'], string> = {
  warehouse: 'warehouse building exterior',
  industrial: 'factory hall interior empty',
  land: 'vacant industrial lot',
  converted: 'data center building'
};
/** Photos of comparable places, credited. They show what such a hall looks like, never the building itself. */
async function illustrate(place: GeoPlace): Promise<void> {
  const bare = onMarket(place).filter(({ pictures }) => !pictures.some(({ what }) => what === 'similar'));
  if (!bare.length) return;
  await Promise.all(
    [...new Set(bare.map(({ kind }) => kind))].map(async (kind) => {
      const pool = await mirror.images(LOOKS[kind], 40).catch(() => []);
      property.set((s) => {
        for (const { id } of bare.filter((one) => one.kind === kind)) {
          const one = s.listings[id];
          if (!one) continue;
          const r = rng(`pictures:${id}`);
          const start = r.int(0, Math.max(0, pool.length - 1));
          const aerial = aerialOf(one);
          const similar = Array.from(
            { length: Math.min(pool.length, r.int(3, 7)) },
            (_, n) => pool[(start + n * 7) % pool.length]
          );
          one.pictures = [
            ...(aerial ? [{ ...aerial, what: 'aerial' as const }] : []),
            ...similar.map((image) => ({
              url: image.thumbUrl || image.url,
              page: image.sourceUrl,
              credit: image.credit,
              what: 'similar' as const
            }))
          ];
        }
      });
    })
  );
}

/* ------------------------------------------------------- words --------------------------------------------------- */

/** What the advertisement knows, one line. */
/** `offered`: with what it says in the advertisement about price and deal. In a contract only the thing itself stands. */
export function factsOf(one: Listing, offered = true): string {
  const { units } = rulesAt(one.place);
  const kind = {
    warehouse: 'Warehouse',
    industrial: 'Industrial building',
    land: 'Industrial plot',
    converted: 'Building already fitted out as a small data hall'
  }[one.kind];
  return [
    `${kind}${offered ? (one.deal === 'sale' ? ' for sale' : ' to let') : ''}, ${fullAddress(one)}`,
    one.floorM2
      ? `${areaText(one.floorM2, units)} on ${one.floors === 1 ? 'one floor' : `${one.floors} floors`}`
      : '',
    `plot ${areaText(one.lotM2, units)}`,
    one.clearM
      ? `clear height ${units === 'imperial' ? `${Math.round(one.clearM * 3.281)} ft` : `${one.clearM} m`}`
      : '',
    one.docks ? `${one.docks} dock${one.docks > 1 ? 's' : ''}` : '',
    one.built ? `built ${one.built}` : '',
    `zoned ${one.zoning.code}`,
    offered ? `${one.powerKw} kW electrical service` : '',
    one.sprinklers ? 'sprinklers' : '',
    offered ? `${cash(one.ask, one.currency)}${one.deal === 'lease' ? ' a month' : ''}` : ''
  ]
    .filter(Boolean)
    .join(', ');
}

const WRITER = `You write property descriptions for a commercial listing site as the brokers there would: they want to sell, praise, round up and leave out what is awkward, and each has a manner of their own. For each property you get the facts.
Return for each a title (at most 60 characters, no address), a description of 60 to 120 words in the style and language of that country's listing sites, and 4 to 6 highlights of at most 12 words.
Never invent tenants, neighbours, company names, people, phone numbers, links or prices. Never claim a permit that is not in the facts. No emoji.`;
let writing: Promise<void> | undefined;

/** Brokers' own words, for a handful at a time. Until they are there an offer consists of its facts. */
export function describe(place: GeoPlace, first?: Id): Promise<void> {
  if (writing || !brainAvailable('ambient')) return writing ?? Promise.resolve();
  const bare = onMarket(place).filter(({ body }) => !body);
  const items = [...bare.filter(({ id }) => id === first), ...bare.filter(({ id }) => id !== first)].slice(
    0,
    6
  );
  if (!items.length) return Promise.resolve();
  writing = brain
    .json({
      task: 'property.listings',
      lane: 'ambient',
      system: WRITER,
      prompt: items
        .map((one, i) => `<p${i + 1}>${factsOf(one)}. Country: ${one.place.country}</p${i + 1}>`)
        .join('\n'),
      maxTokens: 2600,
      schema: z.object({
        items: z.array(
          z.object({
            number: z.number(),
            title: z.string(),
            description: z.string(),
            highlights: z.array(z.string())
          })
        )
      })
    })
    .then(({ items: texts }) =>
      property.set((s) => {
        for (const { number, title, description, highlights } of texts) {
          const target = s.listings[items[number - 1]?.id];
          if (!target || !description.trim()) continue;
          target.title = title.replace(/\s+/g, ' ').trim().slice(0, 80) || target.title;
          target.body = description.trim().slice(0, 1400);
          target.highlights = [...new Set(highlights.map((line) => line.trim().slice(0, 110)))].slice(0, 6);
        }
      })
    )
    .catch(() => undefined)
    .finally(() => {
      writing = undefined;
    });
  return writing;
}

/* ------------------------------------------------------- brokers ------------------------------------------------- */

/** The office a fictional broker works for: named after themselves, on a domain that cannot exist. */
const FIRMS_ELSEWHERE = ['Industrial Partners', 'Commercial', 'Property Advisors', 'Realty Group'];
const FIRMS: Record<string, string[]> = {
  DE: ['Gewerbeimmobilien', 'Immobilien', 'Industrieimmobilien', '& Partner Immobilien'],
  GB: ['Commercial', '& Co Surveyors', 'Industrial Agency', 'Property Consultants'],
  JM: ['Realty', 'Commercial', 'Property Advisors', 'Real Estate Services']
};
export function firmOf(broker: Actor, countryCode = ''): { name: string; domain: string } {
  const last = broker.name.split(' ').at(-1) ?? broker.name;
  // What their address already says stays.
  const domain = broker.handles.email?.split('@')[1] ?? '';
  const known = [...Object.values(FIRMS).flat(), ...FIRMS_ELSEWHERE].find(
    (kind) => domain === `${slug(`${last} ${kind}`)}.example`
  );
  const kind = known ?? rng(`firm:${broker.id}`).pick(FIRMS[countryCode] ?? FIRMS_ELSEWHERE);
  return { name: `${last} ${kind}`, domain: `${slug(`${last} ${kind}`)}.example` };
}

export function brokerOf(one: Listing): Actor {
  const known = getActor(one.brokerId);
  if (known) return known;
  const key =
    Array.from({ length: 9 }, (_, i) => `broker:${cityKey(one.place)}:${i}`).find(
      (seed) => persona(seed).id === one.brokerId
    ) ?? one.brokerId;
  const person = inFull(key, one.place);
  const firm = firmOf(person, one.place.countryCode);
  const what = `Commercial real estate broker at ${firm.name} in ${one.place.city}. Paid by the seller, a share of the price, only if it closes.`;
  return rememberActor({
    ...person,
    occupation: 'Commercial real estate broker',
    handles: {
      email: `${slug(person.name).replace(/-/g, '.')}@${firm.domain}`,
      phone: simulatedPhoneNumber(key, one.place)
    },
    location: one.place.city,
    headline: what,
    bio: `${what} Exaggerates, always mentions other interested parties, loses patience with people who cannot prove their money.`,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}
export const sizeText = (one: Listing): string =>
  one.floorM2
    ? `${sqft(one.floorM2).toLocaleString('en-US')} sq ft`
    : `${(one.lotM2 / 4046.86).toFixed(2)} acres`;
