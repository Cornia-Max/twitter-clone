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
  codes: row(9.98, 64.98, 47.2, PREMIUM),
  academy: row(8.98, 41.98, 28, PREMIUM),
  accountants: row(24.98, 109.98, 78, PREMIUM),
  actor: row(12.98, 48.98, 34, PREMIUM),
  apartments: row(14.98, 62.98, 46, PREMIUM),
  associates: row(9.98, 39.98, 28, PREMIUM),
  audio: row(119.98, 149.98, 122, PREMIUM),
  band: row(7.98, 29.98, 21, PREMIUM),
  bar: row(2.98, 79.98, 60, PREMIUM),
  bargains: row(9.98, 39.98, 28, PREMIUM),
  beer: row(4.98, 34.98, 25, PREMIUM),
  bet: row(6.98, 24.98, 17, PREMIUM),
  bike: row(9.98, 44.98, 32, PREMIUM),
  bio: row(5.98, 69.98, 53, PREMIUM),
  boutique: row(9.98, 39.98, 28, PREMIUM),
  business: row(5.98, 21.98, 15, PREMIUM),
  cafe: row(9.98, 46.98, 34, PREMIUM),
  camera: row(14.98, 62.98, 46, PREMIUM),
  camp: row(9.98, 59.98, 44, PREMIUM),
  careers: row(14.98, 62.98, 46, PREMIUM),
  casa: row(3.98, 14.98, 9, PREMIUM),
  cash: row(6.98, 39.98, 28, PREMIUM),
  center: row(5.98, 29.98, 21, PREMIUM),
  chat: row(7.98, 39.98, 28, PREMIUM),
  church: row(9.98, 44.98, 32, PREMIUM),
  city: row(5.98, 24.98, 17, PREMIUM),
  clinic: row(14.98, 62.98, 46, PREMIUM),
  clothing: row(9.98, 39.98, 28, PREMIUM),
  coach: row(14.98, 62.98, 46, PREMIUM),
  coffee: row(9.98, 39.98, 28, PREMIUM),
  community: row(7.98, 39.98, 28, PREMIUM),
  company: row(5.98, 19.98, 13, PREMIUM),
  computer: row(9.98, 44.98, 32, PREMIUM),
  consulting: row(9.98, 54.98, 40, PREMIUM),
  cool: row(9.98, 39.98, 28, PREMIUM),
  credit: row(24.98, 109.98, 78, PREMIUM),
  dance: row(6.98, 29.98, 21, PREMIUM),
  dating: row(14.98, 62.98, 46, PREMIUM),
  deals: row(7.98, 39.98, 28, PREMIUM),
  delivery: row(14.98, 62.98, 46, PREMIUM),
  digital: row(3.98, 39.98, 28, PREMIUM),
  direct: row(7.98, 39.98, 28, PREMIUM),
  directory: row(4.98, 24.98, 17, PREMIUM),
  doctor: row(19.98, 109.98, 78, PREMIUM),
  dog: row(9.98, 54.98, 40, PREMIUM),
  earth: row(9.98, 26.98, 19, PREMIUM),
  education: row(6.98, 34.98, 25, PREMIUM),
  email: row(4.98, 28.98, 21, PREMIUM),
  energy: row(12.98, 109.98, 78, PREMIUM),
  engineering: row(14.98, 62.98, 46, PREMIUM),
  enterprises: row(9.98, 39.98, 28, PREMIUM),
  estate: row(9.98, 39.98, 28, PREMIUM),
  events: row(9.98, 39.98, 28, PREMIUM),
  exchange: row(9.98, 39.98, 28, PREMIUM),
  expert: row(6.98, 54.98, 40, PREMIUM),
  express: row(9.98, 39.98, 28, PREMIUM),
  family: row(6.98, 34.98, 25, PREMIUM),
  fans: row(3.98, 14.98, 9, PREMIUM),
  farm: row(9.98, 39.98, 28, PREMIUM),
  fashion: row(4.98, 34.98, 25, PREMIUM),
  film: row(69.98, 109.98, 85, PREMIUM),
  fit: row(3.98, 34.98, 25, PREMIUM),
  fitness: row(9.98, 39.98, 28, PREMIUM),
  foundation: row(6.98, 29.98, 21, PREMIUM),
  fund: row(14.98, 62.98, 46, PREMIUM),
  fyi: row(5.98, 24.98, 17, PREMIUM),
  gallery: row(5.98, 26.98, 19, PREMIUM),
  games: row(9.98, 39.98, 28, PREMIUM),
  garden: row(4.98, 34.98, 25, PREMIUM),
  gifts: row(9.98, 48.98, 34, PREMIUM),
  gives: row(6.98, 34.98, 25, PREMIUM),
  glass: row(14.98, 62.98, 46, PREMIUM),
  global: row(24.98, 94.98, 73, PREMIUM),
  gmbh: row(9.98, 39.98, 28, PREMIUM),
  gold: row(24.98, 109.98, 78, PREMIUM),
  golf: row(14.98, 62.98, 46, PREMIUM),
  graphics: row(6.98, 26.98, 19, PREMIUM),
  green: row(24.98, 94.98, 73, PREMIUM),
  group: row(4.98, 24.98, 17, PREMIUM),
  guide: row(9.98, 39.98, 28, PREMIUM),
  guru: row(4.98, 39.98, 28, PREMIUM),
  haus: row(9.98, 34.98, 25, PREMIUM),
  help: row(9.98, 34.98, 25, PREMIUM),
  hockey: row(14.98, 62.98, 46, PREMIUM),
  homes: row(9.98, 14.98, 10, PREMIUM),
  house: row(9.98, 39.98, 28, PREMIUM),
  how: row(24.98, 34.98, 24, PREMIUM),
  icu: row(1.98, 17.98, 11, PREMIUM),
  ink: row(3.98, 32.98, 24, PREMIUM),
  institute: row(5.98, 24.98, 17, PREMIUM),
  international: row(5.98, 24.98, 17, PREMIUM),
  jobs: row(119.98, 149.98, 122, PREMIUM),
  kim: row(9.98, 34.98, 25, PREMIUM),
  kitchen: row(14.98, 54.98, 40, PREMIUM),
  land: row(9.98, 39.98, 28, PREMIUM),
  law: row(74.98, 109.98, 80, PREMIUM),
  legal: row(14.98, 62.98, 46, PREMIUM),
  limited: row(9.98, 39.98, 28, PREMIUM),
  link: row(2.98, 12.98, 7.8, PREMIUM),
  llc: row(9.98, 39.98, 28, PREMIUM),
  love: row(5.98, 34.98, 25, PREMIUM),
  ltd: row(6.98, 26.98, 19, PREMIUM),
  marketing: row(9.98, 39.98, 28, PREMIUM),
  mba: row(9.98, 39.98, 28, PREMIUM),
  media: row(6.98, 41.98, 28, PREMIUM),
  mobi: row(4.98, 54.98, 40, PREMIUM),
  money: row(9.98, 39.98, 28, PREMIUM),
  network: row(5.98, 31.98, 23, PREMIUM),
  news: row(7.98, 34.98, 25, PREMIUM),
  ninja: row(4.98, 24.98, 17, PREMIUM),
  observer: row(6.98, 14.98, 9, PREMIUM),
  one: row(3.98, 23.98, 17, PREMIUM),
  partners: row(14.98, 62.98, 46, PREMIUM),
  parts: row(14.98, 62.98, 46, PREMIUM),
  party: row(4.98, 32.98, 24, PREMIUM),
  photo: row(4.98, 34.98, 25, PREMIUM),
  photography: row(5.98, 29.98, 21, PREMIUM),
  photos: row(5.98, 29.98, 21, PREMIUM),
  pics: row(4.98, 34.98, 25, PREMIUM),
  pictures: row(4.98, 17.98, 11, PREMIUM),
  place: row(6.98, 24.98, 17, PREMIUM),
  pizza: row(14.98, 62.98, 46, PREMIUM),
  plus: row(9.98, 44.98, 32, PREMIUM),
  press: row(4.98, 79.98, 60, PREMIUM),
  productions: row(9.98, 39.98, 28, PREMIUM),
  promo: row(6.98, 24.98, 17, PREMIUM),
  properties: row(9.98, 39.98, 28, PREMIUM),
  quest: row(3.98, 19.98, 13, PREMIUM),
  recipes: row(14.98, 62.98, 46, PREMIUM),
  red: row(3.98, 24.98, 17, PREMIUM),
  rent: row(9.98, 79.98, 60, PREMIUM),
  repair: row(9.98, 39.98, 28, PREMIUM),
  report: row(5.98, 24.98, 17, PREMIUM),
  rest: row(6.98, 34.98, 25, PREMIUM),
  restaurant: row(14.98, 62.98, 46, PREMIUM),
  reviews: row(7.98, 28.98, 21, PREMIUM),
  rocks: row(4.98, 18.98, 12, PREMIUM),
  sale: row(7.98, 39.98, 28, PREMIUM),
  salon: row(14.98, 62.98, 46, PREMIUM),
  school: row(9.98, 39.98, 28, PREMIUM),
  science: row(4.98, 32.98, 24, PREMIUM),
  services: row(6.98, 39.98, 28, PREMIUM),
  show: row(9.98, 39.98, 28, PREMIUM),
  ski: row(14.98, 54.98, 40, PREMIUM),
  social: row(4.98, 39.98, 28, PREMIUM),
  solar: row(14.98, 62.98, 46, PREMIUM),
  solutions: row(4.98, 29.98, 21, PREMIUM),
  style: row(9.98, 39.98, 28, PREMIUM),
  support: row(5.98, 26.98, 19, PREMIUM),
  surf: row(4.98, 34.98, 25, PREMIUM),
  tax: row(14.98, 62.98, 46, PREMIUM),
  taxi: row(14.98, 62.98, 46, PREMIUM),
  team: row(6.98, 39.98, 28, PREMIUM),
  technology: row(5.98, 49.98, 37, PREMIUM),
  tips: row(5.98, 26.98, 19, PREMIUM),
  top: row(1.58, 7.98, 4.2, PREMIUM),
  tours: row(14.98, 62.98, 46, PREMIUM),
  town: row(9.98, 39.98, 28, PREMIUM),
  toys: row(14.98, 54.98, 40, PREMIUM),
  trade: row(4.98, 32.98, 24, PREMIUM),
  training: row(9.98, 39.98, 28, PREMIUM),
  university: row(9.98, 62.98, 46, PREMIUM),
  vc: row(24.98, 39.98, 30, PREMIUM),
  ventures: row(9.98, 62.98, 46, PREMIUM),
  vet: row(9.98, 39.98, 28, PREMIUM),
  video: row(6.98, 32.98, 24, PREMIUM),
  vin: row(9.98, 59.98, 44, PREMIUM),
  vip: row(4.98, 19.98, 13, PREMIUM),
  watch: row(9.98, 39.98, 28, PREMIUM),
  webcam: row(4.98, 32.98, 24, PREMIUM),
  wiki: row(2.98, 28.98, 21, PREMIUM),
  win: row(4.98, 7.98, 4, PREMIUM),
  work: row(2.98, 12.98, 7.8, PREMIUM),
  works: row(9.98, 39.98, 28, PREMIUM),
  wtf: row(6.98, 34.98, 25, PREMIUM),
  yoga: row(4.98, 34.98, 25, PREMIUM),
  zone: row(5.98, 39.98, 28, PREMIUM),
  ac: row(39.98, 64.98, 50),
  bz: row(19.98, 29.98, 21),
  ch: row(8.98, 12.98, 9),
  es: row(6.98, 9.98, 7),
  fr: row(7.98, 12.98, 8),
  is: row(44.98, 59.98, 45),
  it: row(7.98, 14.98, 9),
  li: row(8.98, 12.98, 9),
  nl: row(7.98, 11.98, 7),
  nu: row(12.98, 19.98, 14),
  pe: row(39.98, 49.98, 40),
  pw: row(2.98, 19.98, 13),
  sg: row(39.98, 49.98, 40),
  'com.au': row(9.98, 17.98, 12),
  'net.au': row(9.98, 17.98, 12),
  'org.uk': row(6.98, 10.98, 5.2),
  'com.co': row(7.98, 13.98, 9),
  'com.mx': row(12.98, 24.98, 18)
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
