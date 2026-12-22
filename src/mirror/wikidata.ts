import { ask } from './store';

/* Wikidata, asked by the browser itself like Wikimedia Commons: a hosted server shares its address with many strangers
   and is turned away because of them. Free, open, and every number comes with its date. */

const API = 'https://www.wikidata.org/w/api.php';
const COMMON = { format: 'json', formatversion: 2, origin: '*' };

export interface WikidataHit {
  id: string;
  name: string;
  about: string;
}

/** Names of films, places and people come up for every word. An organisation says what it is in its description. */
const ORGANISATION =
  /compan|corporat|business|enterprise|manufactur|retail|chain|restaurant|bank|insur|airline|club|team|franchise|studio|label|publisher|newspaper|broadcaster|channel|network|brand|startup|start-up|developer|lab(?:orator)?|institut|universit|hospital|agency|organi[sz]ation|foundation|charity|museum|conglomerate|subsidiary|provider|operator|platform|service|store|shop|supermarket|brewery|firm|group|carmaker|automaker|maker|exchange|fund|union|society|association|festival|theatre|orchestra/i;
const NOT_ONE =
  /\b(?:film|album|song|episode|novel|book by|surname|given name|disambiguation|scientific article|painting|born|\d{4} (?:film|song))\b/i;

export async function searchWikidata(query: string): Promise<WikidataHit[]> {
  const words = query.trim();
  if (words.length < 2) return [];
  const answer = await ask<{ search?: { id?: string; label?: string; description?: string }[] }>(
    'wiki',
    API,
    { action: 'wbsearchentities', search: words, language: 'en', type: 'item', limit: 12, ...COMMON },
    {}
  );
  return (answer.search ?? []).flatMap(({ id, label, description = '' }) =>
    id && label && ORGANISATION.test(description) && !NOT_ONE.test(description)
      ? [{ id, name: label, about: description }]
      : []
  );
}

interface Value {
  id?: string;
  time?: string;
  amount?: string;
  unit?: string;
  text?: string;
}
interface Snak {
  datavalue?: { value?: Value | string };
}
interface Claim {
  rank?: string;
  mainsnak?: Snak;
  qualifiers?: Record<string, Snak[] | undefined>;
}
interface Entity {
  labels?: { en?: { value?: string } };
  descriptions?: { en?: { value?: string } };
  claims?: Record<string, Claim[] | undefined>;
}
interface Entities {
  entities?: Record<string, Entity | undefined>;
}

export interface WikidataCompany {
  id: string;
  name: string;
  about: string;
  /** Where all of it is written. */
  url: string;
  website?: string;
  founded?: string;
  headquarters?: string;
  /** Who runs it: the chief executive, or the chair of a club. */
  head?: { name: string; title: string };
  staff?: { count: number; year?: string };
  revenue?: { amount: number; currency: string; year?: string };
  ticker?: string;
}

const valueOf = (snak: Snak | undefined): Value | string | undefined => snak?.datavalue?.value;
const entityOf = (snak: Snak | undefined): string | undefined => {
  const value = valueOf(snak);
  return typeof value === 'object' ? value.id : undefined;
};
const yearOf = (snak: Snak | undefined): string | undefined => {
  const value = valueOf(snak);
  return typeof value === 'object' ? /^\+?(\d{4})/.exec(value.time ?? '')?.[1] : undefined;
};
const amountOf = (snak: Snak | undefined): number | undefined => {
  const value = valueOf(snak);
  const amount = typeof value === 'object' ? Number(value.amount) : NaN;
  return Number.isFinite(amount) ? amount : undefined;
};

/** What holds today: nothing with an end date, the preferred one first, then the newest. */
const current = (claims: Claim[] | undefined): Claim[] =>
  (claims ?? [])
    .filter(({ rank, qualifiers }) => rank !== 'deprecated' && !qualifiers?.P582)
    .map((claim) => ({
      claim,
      preferred: claim.rank === 'preferred' ? 1 : 0,
      when: Number(yearOf(claim.qualifiers?.P585?.[0]) ?? yearOf(claim.qualifiers?.P580?.[0]) ?? 0)
    }))
    .sort((a, b) => b.preferred - a.preferred || b.when - a.when)
    .map(({ claim }) => claim);

const CURRENCY: Record<string, string> = {
  Q4917: 'USD',
  Q4916: 'EUR',
  Q8146: 'JPY',
  Q25224: 'GBP',
  Q39099: 'CNY',
  Q202040: 'KRW',
  Q25344: 'CHF',
  Q208526: 'TWD',
  Q80524: 'INR',
  Q122922: 'SEK',
  Q25417: 'DKK',
  Q209792: 'JMD'
};
/** Who stands at the top, by the property that says so. */
const HEADS = [
  ['P169', 'Chief executive officer'],
  ['P488', 'Chair'],
  ['P1037', 'Director'],
  ['P35', 'President']
] as const;

export function readCompany(
  id: string,
  entity: Entity
): { company: WikidataCompany; asks: { head?: string; place?: string } } {
  const claims = entity.claims ?? {};
  const first = (property: string): Claim | undefined => current(claims[property])[0];
  const site = valueOf(first('P856')?.mainsnak);
  const head = HEADS.map(([property, title]) => ({ title, id: entityOf(first(property)?.mainsnak) })).find(
    (one) => one.id
  );
  const staff = first('P1128');
  const count = amountOf(staff?.mainsnak);
  const revenue = first('P2139');
  const amount = amountOf(revenue?.mainsnak);
  const unit = valueOf(revenue?.mainsnak);
  const currency = CURRENCY[(typeof unit === 'object' ? unit.unit : '')?.split('/').pop() ?? ''];
  const ticker = current(claims.P414)
    .map(({ qualifiers }) => valueOf(qualifiers?.P249?.[0]))
    .find((value) => typeof value === 'string');
  return {
    company: {
      id,
      name: entity.labels?.en?.value ?? '',
      about: entity.descriptions?.en?.value ?? '',
      url: `https://www.wikidata.org/wiki/${id}`,
      website: typeof site === 'string' ? site : undefined,
      founded: yearOf(first('P571')?.mainsnak),
      ...(head && { head: { name: '', title: head.title } }),
      ...(count && { staff: { count, year: yearOf(staff?.qualifiers?.P585?.[0]) } }),
      ...(amount &&
        currency && { revenue: { amount, currency, year: yearOf(revenue?.qualifiers?.P585?.[0]) } }),
      ...(typeof ticker === 'string' && { ticker })
    },
    asks: { head: head?.id, place: entityOf(first('P159')?.mainsnak) }
  };
}

export async function wikidataCompany(id: string): Promise<WikidataCompany | null> {
  const { entities } = await ask<Entities>(
    'wiki',
    API,
    { action: 'wbgetentities', ids: id, props: 'labels|descriptions|claims', languages: 'en', ...COMMON },
    {}
  );
  const entity = entities?.[id];
  if (!entity?.claims) return null;
  const { company, asks } = readCompany(id, entity);
  const wanted = [asks.head, asks.place].filter((one) => !!one);
  const names = wanted.length
    ? (
        await ask<Entities>(
          'wiki',
          API,
          { action: 'wbgetentities', ids: wanted.join('|'), props: 'labels', languages: 'en', ...COMMON },
          {}
        )
      ).entities
    : undefined;
  const label = (one: string | undefined): string | undefined =>
    (one && names?.[one]?.labels?.en?.value) || undefined;
  const head = label(asks.head);
  return {
    ...company,
    headquarters: label(asks.place),
    head: head && company.head ? { ...company.head, name: head } : undefined
  };
}

/** The entry with this website, or the one that carries exactly this name. */
export async function wikidataAbout(name: string, domain?: string): Promise<WikidataCompany | null> {
  const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const hits = (await searchWikidata(name)).slice(0, 2);
  for (const hit of hits) {
    const company = await wikidataCompany(hit.id);
    if (!company) continue;
    const host = company.website && new URL(company.website).hostname.replace(/^www\./, '');
    if (
      domain && host
        ? host === domain || host.endsWith(`.${domain}`) || domain.endsWith(`.${host}`)
        : plain(hit.name) === plain(name)
    )
      return company;
  }
  return null;
}
