import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { tryService } from '@/kernel/services';
import { mirror } from '@/mirror';
import { getActor, rememberActor } from '@/world/actors';
import { askWhen, canCome, clockAt, readWhen } from '@/world/appointment';
import { getAgreement, offerAgreement } from '@/world/agreements';
import { currentCompany } from '@/world/company';
import { usd } from '@/world/money';
import { persona } from '@/world/personas';
import { getPlayer, playerName, simulatedPhoneNumber } from '@/world/player';
import { issue } from './billing';
import { moveHome, openAccount, ownerSketch } from './dwelling';
import { rentLevel, spaceLevel } from './home';
import { cash, currencyOf, perUsd, toCents } from './money';
import { accountById, billsOf, local } from './state';
import { milesBetween, quartersNear, spotsNear, streetOf } from './streets';
import type { Premises } from '@/contracts/bills';
import type { Actor } from '@/contracts/actors';
import type { GeoPlace, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Power } from '@/world/powers';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'local.move': { agreementId: Id };
    /** The next rent of leased space is about to fall due. */
    'local.leaseRent': { accountId: Id };
  }
}

/** The two parts of the classifieds where something can be rented here. */
export type Section = 'apa' | 'off';

export interface Listing {
  /** Ten digits, like the real ones. */
  id: string;
  city: string;
  section: Section;
  kind: 'home' | Premises['kind'];
  title: string;
  body: string;
  address: string;
  area: string;
  place: GeoPlace;
  squareFeet: number;
  beds?: number;
  baths?: number;
  /** A month, local money. */
  rent: number;
  currency: string;
  powerKw: number;
  /** Kitchen, lift, dock: what the text may mention. */
  facts: string[];
  pictures: { url: string; page?: string; credit?: string }[];
  ownerId: Id;
  postedAt: Ms;
  goneAt?: Ms;
}

/** Where on the site a city is, and which streets are offered there. Everything on it is invented, on real streets. */
export const listings = createSlice(
  'localListings',
  () => ({ items: {} as Record<string, Listing>, loaded: {} as Record<string, Ms>, saved: [] as string[] }),
  {
    compact: (s) => {
      const kept = Object.values(s.items)
        .sort((a, b) => b.postedAt - a.postedAt)
        .slice(0, 160);
      return { ...s, items: Object.fromEntries(kept.map((one) => [one.id, one])) };
    }
  }
);

/* --------------------------------------------------- where is it --------------------------------------------------- */

/** Subdomains of craigslist that are not simply the name of the city. */
const SITES: [RegExp, string][] = [
  [/^(new york|manhattan|brooklyn|queens|bronx|staten island)/i, 'newyork'],
  [/^(san francisco|oakland|berkeley|san jose|palo alto|mountain view)/i, 'sfbay'],
  [/^los angeles/i, 'losangeles'],
  [/^(washington)/i, 'washingtondc'],
  [/^(kingston|montego bay|portmore|mandeville|spanish town|port of spain|bridgetown|nassau)/i, 'caribbean']
];
const siteName = (city: string): string =>
  city
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
export const siteOf = (city: string): string =>
  SITES.find(([name]) => name.test(city))?.[1] ?? (siteName(city) || 'www');

const CITY_OF: Record<string, string> = {
  newyork: 'New York',
  sfbay: 'San Francisco',
  losangeles: 'Los Angeles',
  washingtondc: 'Washington, D.C.',
  caribbean: 'Kingston, Jamaica',
  sandiego: 'San Diego',
  lasvegas: 'Las Vegas',
  neworleans: 'New Orleans',
  saltlakecity: 'Salt Lake City',
  mexicocity: 'Mexico City'
};
/** The words craigslist itself uses for the place. */
export const siteTitle = (host: string): string => {
  const name = host.split('.')[0];
  return name === 'sfbay'
    ? 'SF bay area'
    : name === 'caribbean'
      ? 'caribbean islands'
      : (CITY_OF[name] ?? name).toLowerCase();
};

const places = new Map<string, Promise<GeoPlace | undefined>>();
/** The city a craigslist host is about: the player's own when it is that one, otherwise looked up on the map. */
export function cityOf(host: string): Promise<GeoPlace | undefined> {
  const name = host.split('.')[0];
  const home = getPlayer()?.home;
  if (home && siteOf(home.city) === name) return Promise.resolve(home);
  let found = places.get(name);
  if (!found) {
    found = mirror.searchPlace(CITY_OF[name] ?? name).then((hits) => hits[0]);
    places.set(name, found);
    void found.then((place) => place ?? places.delete(name));
  }
  return found;
}

/* ------------------------------------------------------ streets --------------------------------------------------- */

const TAGS: Record<Section, string[]> = {
  off: ['[office=company]', '[building=warehouse]', '[office]'],
  apa: ['[amenity=cafe]', '[shop=convenience]']
};

/** A page of offers is good for three days; then the next one looks different. */
const FRESH: Ms = 3 * DAY;

const FACTS: Record<Listing['kind'], string[]> = {
  home: [
    'hardwood floors',
    'laundry in the building',
    'no pets',
    'cats ok',
    'heat included',
    'top floor',
    'needs a new coat of paint',
    'street parking',
    'dishwasher',
    'faces the yard',
    'no lift'
  ],
  office: [
    'shared kitchen',
    'fibre in the building',
    'lift',
    'street windows',
    'meeting room by the hour',
    'no evening heating',
    'keycard access',
    'thin walls'
  ],
  hall: [
    'roller door',
    'concrete floor',
    'high ceiling',
    'single toilet',
    'shared yard',
    'old wiring renewed last year',
    'no heating'
  ],
  warehouse: [
    'loading dock',
    'three-phase supply',
    'sprinklers',
    'fenced yard',
    'neighbours leave at six',
    'roof repaired',
    'truck access'
  ]
};
const PICTURE: Record<Listing['kind'], string> = {
  home: 'empty apartment interior room',
  office: 'empty office interior',
  hall: 'workshop hall interior empty',
  warehouse: 'empty warehouse interior'
};

export const pageKey = (city: string, section: Section, at: Ms): string =>
  `${city}:${section}:${Math.floor(at / FRESH)}`;

const loading = new Map<string, Promise<void>>();
/** Fills one page of the site. Safe to call on every visit. */
export function loadListings(host: string, section: Section, at: Ms = clock.now()): Promise<void> {
  const site = host.split('.')[0];
  const key = pageKey(site, section, at);
  if (listings.get().loaded[key]) return illustrate(site, section);
  let work = loading.get(key);
  if (!work) {
    work = load(host, site, section, key, at).finally(() => loading.delete(key));
    loading.set(key, work);
  }
  return work;
}

async function load(host: string, site: string, section: Section, key: string, at: Ms): Promise<void> {
  const city = await cityOf(host);
  if (!city) return;
  const spots = await spotsNear(city, TAGS[section], 0.08, 14);
  if (!spots.length) return;
  const r = rng(key);
  const chosen = r.sample(spots, 12);
  const kinds = chosen.map((): Listing['kind'] =>
    section === 'apa'
      ? 'home'
      : r.weighted([
          { item: 'office', weight: 5 },
          { item: 'hall', weight: 3 },
          { item: 'warehouse', weight: 3 }
        ])
  );
  const quarters = await quartersNear(city);
  const currency = currencyOf(city.countryCode);
  const items = chosen.map((spot, i): Listing => {
    const kind = kinds[i];
    const beds =
      kind === 'home' ? r.weighted([0, 1, 1, 2, 2, 3].map((item) => ({ item, weight: 1 }))) : undefined;
    const squareFeet =
      kind === 'home'
        ? r.int(38, 52) * 10 + (beds ?? 0) * r.int(21, 30) * 10
        : { office: r.int(3, 26) * 50, hall: r.int(10, 40) * 100, warehouse: r.int(30, 220) * 100 }[kind];
    const dollars =
      kind === 'home'
        ? rentLevel(city) * (0.72 + (beds ?? 0) * 0.3) * r.float(0.82, 1.22)
        : (spaceLevel(city, kind) * squareFeet * r.float(0.75, 1.3)) / 12;
    const local = dollars * perUsd(currency);
    const step = local > 20_000 ? 500 : local > 1000 ? 25 : 5;
    const id = String(7_800_000_000 + (hash(`${key}:${spot.address}:${i}`) % 199_999_999));
    const street = streetOf(spot.address);
    const owner = persona(`listing:${id}`);
    const address = `${r.int(2, 480)} ${street}`;
    const postedAt = at - r.float(0.02, 1) ** 1.6 * 9 * DAY;
    const facts = r.sample(FACTS[kind], r.int(2, 4));
    const text = `${kind === 'home' ? (beds ? `${beds}BR` : 'Studio') : { office: 'Office', hall: 'Small hall', warehouse: 'Warehouse' }[kind]}, ${street}`;
    const [quarter] = [...quarters].sort((a, b) => milesBetween(a, spot) - milesBetween(b, spot));
    return {
      id,
      city: site,
      section,
      kind,
      title: text,
      body: '',
      address,
      area: quarter?.name ?? (spot.address.split(',').at(-1)?.trim() || city.city),
      place: { ...city, lat: spot.lat, lon: spot.lon },
      squareFeet,
      beds,
      baths: kind === 'home' ? Math.max(1, (beds ?? 1) - r.int(0, 1)) : undefined,
      rent: Math.max(step, Math.round(local / step) * step),
      currency,
      powerKw: {
        home: 9.6,
        office: r.pick([12, 18, 24]),
        hall: r.pick([40, 60, 80]),
        warehouse: r.pick([100, 150, 250, 400])
      }[kind],
      facts,
      pictures: [],
      ownerId: owner.id,
      postedAt
    };
  });
  listings.set((s) => {
    for (const one of items) s.items[one.id] ??= one;
    s.loaded[key] = at;
  });
  await Promise.all([illustrate(site, section), describe(items)]);
}

/** Photos of comparable rooms. Whatever got none because the library did not answer gets them on the next visit. */
async function illustrate(site: string, section: Section): Promise<void> {
  const bare = Object.values(listings.get().items).filter(
    (one) => one.city === site && one.section === section && !one.goneAt && !one.pictures.length
  );
  await Promise.all(
    [...new Set(bare.map(({ kind }) => kind))].map(async (kind) => {
      const pool = await mirror.images(PICTURE[kind], 40);
      if (!pool.length) return;
      listings.set((s) => {
        for (const { id } of bare.filter((one) => one.kind === kind)) {
          const r = rng(`pictures:${id}`);
          const start = r.int(0, pool.length - 1);
          s.items[id].pictures = Array.from(
            { length: Math.min(pool.length, r.int(2, 7)) },
            (_, n) => pool[(start + n * 7) % pool.length]
          ).map((image) => ({
            url: image.thumbUrl || image.url,
            page: image.sourceUrl,
            credit: image.credit
          }));
        }
      });
    })
  );
}

const WRITER = `You write the text of small ads on craigslist as the people who own the places would type them: private landlords, an agent in a hurry, a woodworker giving up his hall. For each ad you get the facts. Write a title and a body.
Titles are untidy as they really are: capitals here and there, square feet, a street or a corner, a selling point, at most 70 characters.
Bodies are 40 to 110 words, line breaks included: what it is, what is good, what is not, what they want from a tenant, how to reach them (reply through craigslist, mention that viewings are by appointment). Every writer sounds different; some write three lines.
Use only the facts given. Never invent names, phone numbers, links, prices or addresses. No emoji unless the writer is that kind of person.`;

/** The owners' own words. Until they are there an ad consists of its facts. */
async function describe(items: Listing[]): Promise<void> {
  if (!brainAvailable('ambient') || !items.length) return;
  const { ads } = await brain
    .json({
      task: 'local.listings',
      lane: 'ambient',
      system: WRITER,
      prompt: items
        .map(
          (one, i) =>
            `<ad${i + 1}>${one.kind}, ${one.squareFeet} sq ft${one.beds === undefined ? '' : `, ${one.beds || 'studio, no'} bedrooms`}, ${cash(one.rent, one.currency)} a month, ${one.area}, ${one.place.city}; ${one.facts.join('; ')}${one.kind === 'home' ? '' : `; ${one.powerKw} kW electrical service`}. Owner: ${ownerSketch(`listing:${one.id}`, one.place).age}, ${ownerSketch(`listing:${one.id}`, one.place).occupation}</ad${i + 1}>`
        )
        .join('\n'),
      maxTokens: 3600,
      schema: z.object({
        ads: z.array(z.object({ number: z.number(), title: z.string(), body: z.string() }))
      })
    })
    .catch(() => ({ ads: [] }));
  listings.set((s) => {
    for (const { number, title, body } of ads) {
      const target = s.items[items[number - 1]?.id];
      if (!target || !title.trim() || !body.trim()) continue;
      target.title = title.replace(/\s+/g, ' ').trim().slice(0, 90);
      target.body = body.trim().slice(0, 1200);
    }
  });
}

/* ------------------------------------------------------ the owner ------------------------------------------------- */

const describeShort = (one: Listing): string =>
  `${one.kind === 'home' ? `${one.beds ? `${one.beds}-bedroom flat` : 'studio flat'}` : one.kind === 'hall' ? 'small hall' : one.kind} of ${one.squareFeet} sq ft at ${one.address}, ${one.area}, ${one.place.city}`;

/** Craigslist hides the address of both sides behind one of its own. */
export const relayOf = (one: Pick<Listing, 'id'>): string =>
  `${hash(`relay:${one.id}`).toString(16).padStart(8, '0')}-${one.id}@hous.craigslist.org`;

/** The person behind an ad becomes somebody who can be written to, visited and negotiated with. */
export function ownerOf(one: Listing): Actor {
  const known = getActor(one.ownerId);
  const what = `Rents out a ${describeShort(one)} for ${cash(one.rent, one.currency)} a month (craigslist ad ${one.id}: ${one.facts.join(', ')}; ${one.powerKw} kW of power). Wants a tenant who pays on time.`;
  if (known) return known;
  return rememberActor({
    ...ownerSketch(`listing:${one.id}`, one.place),
    handles: { email: relayOf(one), phone: simulatedPhoneNumber(`listing:${one.id}`) },
    location: one.place.city,
    headline: what,
    bio: what,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

export const listingOf = (ownerId: Id): Listing | undefined =>
  Object.values(listings.get().items).find((one) => one.ownerId === ownerId);

/* ------------------------------------------------------- the lease ------------------------------------------------ */

const MONTH: Ms = 30 * DAY;

const leaseText = (
  one: Listing,
  tenant: string,
  owner: string,
  rent: number,
  months: number,
  keysAt: Ms
): string => {
  const money = cash(rent, one.currency);
  const date = new Date(keysAt).toLocaleDateString('en-US', {
    dateStyle: 'long',
    timeZone: one.place.timezone
  });
  const home = one.kind === 'home';
  return `# ${home ? 'Residential lease' : 'Commercial lease'}

**Landlord:** ${owner}
**Tenant:** ${tenant}
**Premises:** ${describeShort(one)}

## 1. Term
The lease begins on ${date} and runs for ${months} months. After that it ends unless both sides sign a new one.

## 2. Rent
The rent is **${money} a month**, payable in advance.${one.currency === 'USD' ? '' : ` In US dollars that is ${usd(toCents(rent, one.currency))} at the rate of the day of this contract.`}

## 3. Deposit
On signing the tenant pays the first month and a deposit of one month's rent. The deposit is returned 14 days after the keys, less what is owed.

## 4. Use
${home ? 'The premises are a home. Equipment that is loud at night or needs more than the ordinary household supply requires the consent of the landlord.' : `The premises may be used as ${one.kind === 'office' ? 'offices' : 'a workshop, for storage and for computer equipment'}. The electrical service carries ${one.powerKw} kW. The tenant obtains the permits the city requires.`}

## 5. Electricity, water and internet
${home ? 'The tenant opens accounts with the local suppliers in their own name.' : 'Included up to ordinary office use. Equipment is metered separately and billed by the supplier.'}

## 6. Notice
Either side may end the lease with 60 days' notice. If rent is late, the landlord sets a deadline of 7 days and may then end the lease and claim what is owed.
`;
};

/** Puts the lease on the table. `rent` is what both agreed on. */
export function offerLease(one: Listing, rent: number, months: number, at: Ms = clock.now()): Id {
  const owner = ownerOf(one);
  const company = one.kind === 'home' ? null : currentCompany();
  const keysAt = at + (one.kind === 'home' ? 5 : 3) * DAY;
  const monthly = toCents(rent, one.currency);
  const agreement = offerAgreement({
    kind: 'lease',
    title: `Lease: ${one.address}, ${one.place.city}`,
    counterpartyId: owner.id,
    counterpartyName: owner.name,
    counterpartyEmail: owner.handles.email,
    companyId: company?.id,
    text: leaseText(one, company?.name ?? playerName(), owner.name, rent, months, keysAt),
    obligations: [
      {
        by: 'player',
        text: 'Pay the first month and the deposit',
        dueInMs: 2 * DAY,
        check: { kind: 'payment', amountCents: monthly * 2 }
      },
      {
        by: 'player',
        text: 'Pay the monthly rent',
        dueInMs: MONTH,
        everyMs: MONTH,
        times: months - 1,
        check: { kind: 'payment', amountCents: monthly }
      }
    ],
    penaltyCents: monthly * 2,
    cureMs: 7 * DAY,
    noticeMs: 60 * DAY,
    termMs: months * MONTH,
    expiresAt: at + 5 * DAY,
    owner: 'local',
    ref: one.id,
    at
  });
  return agreement.id;
}

onTask('local.move', async ({ agreementId }, { at }) => {
  const move = local.get().moves.find((one) => one.agreementId === agreementId);
  const agreement = getAgreement(agreementId);
  if (!move || agreement?.status !== 'signed') return;
  const one = agreement.ref ? listings.get().items[agreement.ref] : undefined;
  await moveHome({ ...move, currency: one?.currency ?? currencyOf(move.place.countryCode) }, at);
  local.set((s) => void (s.moves = s.moves.filter((entry) => entry.agreementId !== agreementId)));
  const account = Object.values(local.get().accounts).find((a) => a.agreementId === agreementId);
  if (account) planRent(account.id, at);
});

/** The bill for the next month of a lease goes out a week before it is due. */
function planRent(accountId: Id, at: Ms): void {
  const account = accountById(accountId);
  const duty = account?.agreementId
    ? getAgreement(account.agreementId)?.obligations.find(
        ({ by, everyMs, status }) => by === 'player' && everyMs && status !== 'met'
      )
    : undefined;
  if (duty?.dueAt)
    schedule(
      'local.leaseRent',
      { accountId },
      { at: Math.max(at, duty.dueAt - 7 * DAY), key: `local:lease:${accountId}` }
    );
}
onTask('local.leaseRent', ({ accountId }, { at }) => {
  const account = accountById(accountId);
  const agreement = account?.agreementId ? getAgreement(account.agreementId) : undefined;
  const duty = agreement?.obligations.find(
    ({ by, everyMs, status }) => by === 'player' && everyMs && status !== 'met'
  );
  if (!account?.fixed || agreement?.status !== 'signed' || !duty?.dueAt || account.status === 'closed')
    return;
  if (billsOf(accountId).some(({ dueAt }) => dueAt === duty.dueAt)) return;
  issue({ account, from: duty.dueAt, to: at, dueAt: duty.dueAt });
});

function signed(agreementId: Id, at: Ms): void {
  const agreement = getAgreement(agreementId);
  const one = agreement?.ref ? listings.get().items[agreement.ref] : undefined;
  const monthly = agreement?.obligations.find(({ everyMs }) => everyMs)?.check;
  if (!agreement || !one || monthly?.kind !== 'payment') return;
  listings.set((s) => void (s.items[one.id].goneAt = at));
  const rent = (monthly.amountCents / 100) * perUsd(one.currency);
  if (one.kind === 'home') {
    const moveAt = at + 5 * DAY;
    local.set(
      (s) =>
        void s.moves.push({
          agreementId,
          place: one.place,
          address: one.address,
          landlordId: one.ownerId,
          rent,
          at: moveAt
        })
    );
    schedule('local.move', { agreementId }, { at: moveAt, key: `local:move:${agreementId}` });
    return;
  }
  const premises: Premises = {
    id: newId('premises'),
    kind: one.kind,
    title: one.title,
    address: `${one.address}, ${one.place.city}`,
    place: one.place,
    agreementId,
    landlordId: one.ownerId,
    squareFeet: one.squareFeet,
    powerKw: one.powerKw,
    rentCents: monthly.amountCents,
    since: at
  };
  local.set((s) => void s.premises.push(premises));
  const account = openAccount({
    kind: 'rent',
    dwellingId: local.get().dwelling?.id ?? '',
    premisesId: premises.id,
    agreementId,
    day: 1,
    openedAt: at,
    issuer: agreement.counterpartyName,
    issuerId: one.ownerId,
    currency: one.currency,
    fixed: { label: `Rent, ${one.address}`, amount: rent }
  });
  planRent(account.id, at);
}

export function followContracts(): Unsubscribe {
  return bus.on('agreement.changed', ({ agreement, event }) => {
    if (agreement.owner !== 'local') return;
    if (event === 'signed') signed(agreement.id, agreement.signedAt ?? clock.now());
    if (event === 'met') {
      const account = Object.values(local.get().accounts).find((a) => a.agreementId === agreement.id);
      if (account) planRent(account.id, clock.now());
    }
    const move = local.get().moves.find(({ agreementId }) => agreementId === agreement.id);
    if (move && (event === 'terminated' || event === 'breached'))
      local.set((s) => void (s.moves = s.moves.filter(({ agreementId }) => agreementId !== agreement.id)));
    // Without the lease the player has to be out: the flat they live in is gone.
    const home = local.get().dwelling;
    if (
      event === 'breached' &&
      home &&
      Object.values(local.get().accounts).some(
        (a) => a.agreementId === agreement.id && a.dwellingId === home.id && !a.premisesId
      )
    )
      tryService('agency')?.stir({
        actorIds: [agreement.counterpartyId],
        about: `You ended the lease of ${home.address} because the tenant broke it. They still live there, and you want the keys back.`
      });
  });
}

/* ----------------------------------------------------- what owners can do ------------------------------------------ */

/** Powers of somebody whose ad the player answered. */
export function ownerPowers(actor: Actor): Power[] {
  const one = listingOf(actor.id);
  if (!one || one.goneAt) return [];
  const asked = cash(one.rent, one.currency);
  const floor = Math.round(one.rent * 0.85);
  const deals = Object.values(local.get().moves).some(({ landlordId }) => landlordId === actor.id);
  return [
    {
      id: 'offer_lease',
      what: `send the player the lease for the ${describeShort(one)} to sign (DocuSign), once you both agree and you believe they can pay. The ad says ${asked} a month. amount: the monthly rent in ${one.currency} you agreed on. text: length in months, "12" unless agreed otherwise.`,
      weight: 0.3,
      allow: ({ amount }) =>
        deals
          ? 'you already have a lease with them'
          : (amount ?? one.rent) >= floor
            ? true
            : `below ${cash(floor, one.currency)} you would rather keep it empty`,
      run: ({ amount = one.rent, text }, moment) => {
        const months = Math.min(60, Math.max(6, parseInt(text ?? '12', 10) || 12));
        offerLease(one, Math.round(Math.min(amount, one.rent * 1.3)), months, moment?.at);
        return `${actor.name} sent the lease for ${one.address}, ${months} months at ${cash(amount, one.currency)}.`;
      }
    },
    {
      id: 'arrange_viewing',
      what: `invite the player to see ${one.address} in person. text: ${askWhen(one.place.city, one.place.timezone)}, by day; then what to bring or know, one sentence.`,
      weight: 0.2,
      allow: ({ text = '' }) =>
        tryService('outside') ? canCome(text, one.place.timezone) : 'there is no way to meet now',
      run: ({ text = '' }, moment) => {
        const { rest, at = (moment?.at ?? clock.now()) + 26 * HOUR } = readWhen(text, one.place.timezone);
        tryService('outside')?.arrange({
          kind: 'lease.viewing',
          title: `Viewing: ${one.address}`,
          place: {
            ...one.place,
            id: `listing:${one.id}`,
            name: one.address,
            kind: one.kind === 'home' ? 'other' : 'office',
            address: `${one.address}, ${one.area}`
          },
          at,
          until: at + 40 * 60_000,
          withIds: [actor.id],
          situation: `${actor.name} shows the ${describeShort(one)}, advertised for ${asked} a month. ${one.facts.join(', ')}. ${rest}`,
          note: `${actor.name} shows you the ${describeShort(one)}, ${asked} a month. ${rest}`.trim(),
          ref: one.id
        });
        return `${actor.name} shows ${one.address} on ${clockAt(at, one.place.timezone)}.`;
      }
    }
  ];
}
