import { rng } from '@/kernel/rng';
import type { Cents } from '@/contracts/common';

interface Tld {
  /** Typical registrar's price for the first year, its renewal price, and the at-cost (Cloudflare) price. */
  first: Cents;
  renewal: Cents;
  wholesale: Cents;
  minYears?: number;
  /** The registry itself sells short and generic names at a premium. */
  premium?: boolean;
}

const row = (first: number, renewal: number, wholesale: number, extra: Partial<Tld> = {}): Tld => ({
  first: Math.round(first * 100),
  renewal: Math.round(renewal * 100),
  wholesale: Math.round(wholesale * 100),
  ...extra
});
const PREMIUM = { premium: true };

/** US dollars per year, before the registrar's coupons. */
export const TLDS: Record<string, Tld> = {
  com: row(11.28, 16.98, 10.46),
  net: row(12.98, 17.98, 11.86),
  org: row(7.48, 15.98, 10.13),
  ai: row(79.98, 79.98, 70, { minYears: 2 }),
  io: row(34.98, 57.98, 50),
  dev: row(12.98, 19.98, 12.2, PREMIUM),
  app: row(14.98, 21.98, 14.2, PREMIUM),
  co: row(8.98, 34.98, 26.6),
  xyz: row(2, 18.98, 13.2, PREMIUM),
  me: row(9.98, 24.98, 16.7),
  sh: row(39.98, 64.98, 50),
  so: row(69.98, 91.98, 75),
  gg: row(69.98, 91.98, 80),
  to: row(48.98, 48.98, 44),
  tech: row(6.98, 59.98, 46, PREMIUM),
  cloud: row(4.98, 25.98, 19.5, PREMIUM),
  site: row(1.98, 38.98, 27.2, PREMIUM),
  online: row(1.98, 38.98, 30.2, PREMIUM),
  store: row(1.98, 59.98, 46.2, PREMIUM),
  shop: row(1.98, 39.98, 30.2, PREMIUM),
  website: row(1.98, 31.98, 23.2, PREMIUM),
  space: row(1.98, 31.98, 23.2, PREMIUM),
  info: row(3.98, 29.98, 22.2),
  biz: row(7.98, 23.98, 18.4),
  pro: row(3.98, 29.98, 22.2, PREMIUM),
  live: row(3.98, 34.98, 25.2, PREMIUM),
  life: row(3.98, 39.98, 30.2, PREMIUM),
  world: row(3.98, 44.98, 32.2, PREMIUM),
  studio: row(10.98, 44.98, 32.2, PREMIUM),
  design: row(6.98, 59.98, 42.2, PREMIUM),
  agency: row(5.98, 34.98, 23.2, PREMIUM),
  software: row(13.98, 47.98, 34.2, PREMIUM),
  systems: row(7.98, 35.98, 24.2, PREMIUM),
  tools: row(9.98, 42.98, 32.2, PREMIUM),
  page: row(10.98, 15.98, 10.2, PREMIUM),
  blog: row(3.98, 34.98, 22.2, PREMIUM),
  fun: row(1.98, 38.98, 29.2, PREMIUM),
  club: row(3.98, 22.98, 15.2, PREMIUM),
  lol: row(1.98, 34.98, 25.2, PREMIUM),
  us: row(4.48, 10.48, 6.5),
  uk: row(6.98, 10.98, 5.2),
  'co.uk': row(6.98, 10.98, 5.2),
  ca: row(12.98, 16.98, 10.4),
  de: row(8.98, 12.98, 8.2),
  eu: row(4.98, 12.98, 9.2),
  in: row(7.98, 13.98, 9.6),
  tv: row(29.98, 44.98, 36.2),
  cc: row(5.98, 12.98, 9.1),
  fm: row(89.98, 109.98, 92),
  art: row(3.98, 26.98, 18.2, PREMIUM),
  health: row(19.98, 89.98, 70.2, PREMIUM),
  finance: row(12.98, 64.98, 47.2, PREMIUM),
  capital: row(12.98, 64.98, 47.2, PREMIUM),
  run: row(4.98, 27.98, 19.2, PREMIUM),
  build: row(14.98, 34.98, 27.2, PREMIUM),
  codes: row(9.98, 64.98, 47.2, PREMIUM)
};

const SECOND_LEVEL = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'com.au',
  'net.au',
  'co.jp',
  'co.nz',
  'co.in',
  'com.br',
  'co.za',
  'com.mx',
  'com.cn',
  'com.tr',
  'com.sg',
  'com.hk',
  'co.kr'
]);

/** 'docs.api.example.co.uk' to 'example.co.uk'. */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  const take = SECOND_LEVEL.has(labels.slice(-2).join('.')) ? 3 : 2;
  return labels.slice(-take).join('.');
}

export function splitDomain(name: string): { label: string; tld: string } {
  const dot = name.indexOf('.');
  return { label: name.slice(0, dot), tld: name.slice(dot + 1) };
}

/** Turns what people type or paste into a bare domain: 'https://www.Foo.com/x' to 'foo.com'. */
export const cleanDomain = (input: string): string =>
  input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');

export function domainProblem(name: string): string | null {
  const { label, tld } = splitDomain(name);
  if (!name.includes('.') || !label || !tld) return 'Enter a full domain name, such as example.com.';
  if (!TLDS[tld]) return `.${tld} domains are not sold here.`;
  if (label.length > 63) return 'A domain name can have at most 63 characters before the dot.';
  if (!/^[a-z0-9-]+$/.test(label)) return 'Domain names can only contain letters, numbers and hyphens.';
  if (label.startsWith('-') || label.endsWith('-') || label.slice(2, 4) === '--')
    return 'Hyphens are not allowed at the start or end of a domain name.';
  return null;
}

const GENERIC = new Set(
  'agent agents ai air alpha api app art atlas auto bank beta block bot brain build buy car chat city cloud code coin core credit crypto data deep deploy design dev doc docs dream earth edge energy engine fast finance fit flow food forge free future game gen gold green health home hub idea infer jobs lab labs launch law learn life light link live local loop love magic map market math media mind model money music neural nova now open orbit pay pixel plan play power prime pro prompt pulse quant ray real robot run safe scale search shop smart solar sound space speed spark star store studio swift sync tax team tech text think time token tools track train travel trust vault vector video vision voice wave web wiki work world zen zero'.split(
    ' '
  )
);

/** Registry premium tiers, stable per name. Null for an ordinary name. */
export function premiumPrice(name: string): Cents | null {
  const { label, tld } = splitDomain(name);
  if (!TLDS[tld]?.premium) return null;
  const r = rng(`premium:${name}`);
  const chance = label.length <= 2 ? 1 : label.length === 3 ? 0.85 : GENERIC.has(label) ? 0.8 : 0;
  if (!r.chance(chance)) return null;
  const tiers = label.length <= 2 ? [2600, 5200, 13_000] : [98, 130, 260, 650, 1300, 3250];
  return r.pick(tiers) * 100;
}

export function priceOf(name: string, registrar = ''): { first: Cents; renewal: Cents; minYears: number } {
  const tld = TLDS[splitDomain(name).tld];
  const premium = premiumPrice(name);
  const atCost = /cloudflare/i.test(registrar);
  return {
    first: premium ?? (atCost ? tld.wholesale : tld.first),
    renewal: premium ?? (atCost ? tld.wholesale : tld.renewal),
    minYears: tld.minYears ?? 1
  };
}

/** What people put behind or in front of a name when the plain one is gone. */
const BEHIND = [
  'app',
  'hq',
  'labs',
  'ai',
  'cloud',
  'studio',
  'online',
  'tech',
  'hub',
  'now',
  'group',
  'world'
];
const IN_FRONT = ['get', 'try', 'my', 'the', 'go', 'use', 'join'];

/** Names close to a word, the most wanted ending first. */
export function relatedNames(label: string, endings = ['com', 'ai', 'net', 'io', 'co']): string[] {
  const behind = BEHIND.filter((word) => !label.endsWith(word)).map((word) => label + word);
  const inFront = IN_FRONT.filter((word) => !label.startsWith(word)).map((word) => word + label);
  // Two of the one kind, then one of the other, so that the first screen shows both.
  const labels = behind.flatMap((name, i) => (i % 2 ? [name, inFront[(i - 1) / 2]] : [name]));
  return endings
    .flatMap((tld) => labels.filter(Boolean).map((name) => `${name}.${tld}`))
    .filter((name) => !domainProblem(name));
}
