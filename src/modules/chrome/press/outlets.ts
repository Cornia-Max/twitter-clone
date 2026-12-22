import { hash, rng } from '@/kernel/rng';
import { getActor, rememberActor } from '@/world/actors';
import { FIRST_NAMES, LAST_NAMES } from '@/world/names';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';
import { press } from './state';
import type { Actor } from '@/contracts/actors';
import type { Headline } from '@/world/headlines';

export type OutletId = 'business' | 'tech' | 'ai' | 'local' | 'trade';

/** A newsroom that exists only in this world. */
export interface Outlet {
  id: OutletId;
  name: string;
  domain: string;
  motto: string;
  about: string;
  /** For the model: who reads it, what it cares about, how it sounds. */
  voice: string;
  /** Least importance a story about the player needs to be worth a look. */
  threshold: number;
  kinds: Partial<Record<Headline['kind'], number>>;
  topics: RegExp;
  /** Rough audience on X. */
  reach: number;
  x: string;
  colour: string;
  /** Words of a full article. */
  length: string;
  desks: string[];
}

const slug = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/[^a-zA-Z]+/g, '')
    .toLowerCase();

const town = (): string => {
  const home = getPlayer()?.home;
  return home?.city || home?.region || 'Harbor';
};

const FIXED: Outlet[] = [
  {
    id: 'business',
    name: 'The Counting House',
    domain: 'countinghousedaily.com',
    motto: 'What it cost, who paid',
    about:
      'The Counting House is a business daily. It covers companies, money and the people who sign for both. It takes no positions on anything it cannot put a number to.',
    voice:
      'A sober business daily read by lenders, lawyers and managers. Leads with money and who carries the risk. Short declarative sentences, no jokes, no adjectives that a filing would not support. Uses last names after first mention, writes out what a term means once. Sceptical of round numbers.',
    threshold: 0.16,
    kinds: {
      funding: 1.4,
      layoff: 1.3,
      hire: 0.8,
      bankruptcy: 1.6,
      legal: 1.3,
      milestone: 1.1,
      outage: 0.9,
      incorporation: 0.5,
      model_release: 0.5
    },
    topics: /takeover|market|exit|merger|share|partnership|invest|bank|tax|court/i,
    reach: 240_000,
    x: 'countinghouse',
    colour: '#1f3a34',
    length: '350 to 500 words',
    desks: ['Companies', 'Deals', 'Courts']
  },
  {
    id: 'tech',
    name: 'Ship It Anyway',
    domain: 'shipitanyway.blog',
    motto: 'Release notes for people who read the comments',
    about:
      'Ship It Anyway is a tech blog about things that were launched, broken, rolled back or announced as coming soon. Tips are welcome, press releases are read aloud in the office.',
    voice:
      'A snarky tech blog read by engineers who have been on call. Dry, quick, a little tired of launch posts, delighted by a good outage. First person plural or singular. Jokes are about products and decisions, never about looks, origin or private life. Gives credit in one plain sentence when something is actually good.',
    threshold: 0.08,
    kinds: {
      product_launch: 1.4,
      model_release: 1.1,
      outage: 1.6,
      incident: 1.6,
      controversy: 1.4,
      layoff: 1,
      crowdfunding: 0.9,
      legal: 0.8
    },
    topics: /website|leak|x$|moderation|api|app|open source|gpu/i,
    reach: 95_000,
    x: 'shipitanyway_',
    colour: '#ff5a1f',
    length: '200 to 350 words',
    desks: ['Launches', 'Outages', 'Everything else']
  },
  {
    id: 'ai',
    name: 'Loss Curve',
    domain: 'losscurve.news',
    motto: 'A letter about what the models are actually doing',
    about:
      'Loss Curve is a newsletter about machine learning, sent when there is something to say. It reads model cards so that you do not have to, and says when there is no model card.',
    voice:
      'A newsletter by people who train models, for people who train models. Calm, technical, exact about what was measured and what was not: parameters, data, context, licence, hardware hours, eval settings. Points out missing evals. Written as a letter in the first person, no hype words, now and then a wry aside.',
    threshold: 0.04,
    kinds: { model_release: 2, research: 2, milestone: 0.7, controversy: 0.6, funding: 0.6 },
    topics: /\bai\b|model|dataset|fine-?tun|lora|benchmark|open source|nvidia|hugging/i,
    reach: 41_000,
    x: 'losscurve_news',
    colour: '#5b3df5',
    length: '220 to 400 words',
    desks: ['Models', 'Papers']
  },
  {
    id: 'trade',
    name: 'Rack & Row',
    domain: 'rackandrow.com',
    motto: 'The trade journal of compute, cooling and power',
    about:
      'Rack & Row reports for the people who build, cool, power and rent out data centers. Founded by two electricians and a leasing agent.',
    voice:
      'A trade journal for data center operators, GPU cloud buyers and facility engineers. Dense with units (kW, U, dollars per GPU-hour, PUE), names the hardware exactly, assumes the reader knows it. Dry, practical, interested in what failed and what it costs to replace. No opinion beyond a sentence on what operators should check.',
    threshold: 0.07,
    kinds: { outage: 1.5, disaster: 1.6, incident: 1, research: 0.4 },
    topics: /data cent|gpu|server|compute|cooling|power|nvidia|outage|earthquake|flood|storm|h100|cluster/i,
    reach: 18_000,
    x: 'rackandrow',
    colour: '#c8102e',
    length: '220 to 380 words',
    desks: ['Facilities', 'Hardware', 'Markets']
  }
];

function local(): Outlet {
  const place = town();
  return {
    id: 'local',
    name: `The ${place} Lantern`,
    domain: `${slug(place) || 'harbor'}lantern.com`,
    motto: `${place}, every day but Monday`,
    about: `The ${place} Lantern has covered ${place} since before it had a website. Schools, roads, council, business, weather, obituaries.`,
    voice: `The local paper of ${place}. Written for neighbours, not for the industry: explains every technical word in half a sentence, wants to know what it means for the town, who the person is and where they work. Friendly, plain, a little proud, a little nosy. Never uses jargon or slang.`,
    threshold: 0.05,
    kinds: {
      hire: 1.3,
      incorporation: 1.2,
      crowdfunding: 1.3,
      layoff: 1.4,
      milestone: 1.3,
      funding: 1.2,
      legal: 1.1,
      bankruptcy: 1.3
    },
    topics: /company|local|partnership|court|takeover/i,
    reach: 12_000,
    x: `${slug(place).slice(0, 8) || 'harbor'}lantern`,
    colour: '#0b4f8a',
    length: '220 to 350 words',
    desks: ['Business', 'Community']
  };
}

let cache: { place: string; outlets: Outlet[] } | undefined;

export function outlets(): Outlet[] {
  const place = town();
  if (cache?.place !== place) cache = { place, outlets: [...FIXED.slice(0, 3), local(), FIXED[3]] };
  return cache.outlets;
}

export const outletById = (id: string | undefined): Outlet | undefined =>
  outlets().find((outlet) => outlet.id === id);
export const outletOnHost = (host: string): Outlet | undefined =>
  outlets().find(({ domain }) => domain === host.replace(/^www\./, ''));

const actorIdOf = (outlet: Outlet): string => `outlet:${outlet.domain}`;

export const outletOfActor = (id: string): Outlet | undefined =>
  outlets().find((outlet) => actorIdOf(outlet) === id || staffIds(outlet).includes(id));

export function outletActor(outlet: Outlet): Actor {
  return rememberActor({
    id: actorIdOf(outlet),
    kind: 'org',
    name: outlet.name,
    real: false,
    simulatable: true,
    handles: { x: outlet.x, email: outlet.domain },
    website: `https://${outlet.domain}`,
    avatarUrl: badge(outlet),
    bio: outlet.motto,
    headline: outlet.motto,
    interests: outlet.desks,
    voice: outlet.voice,
    traits: {
      warmth: 0.35,
      skepticism: 0.85,
      humor: outlet.id === 'tech' ? 0.9 : 0.25,
      generosity: 0.2,
      techSavvy: outlet.id === 'local' ? 0.25 : 0.7,
      temper: 0.35,
      activity: 0.7
    },
    reach: outlet.reach,
    relation: { sentiment: 0, familiarity: 0, notes: [] }
  });
}

const staffSeeds = (outlet: Outlet): string[] =>
  [0, 1].map((n) => `press:${press.get().seed}:${outlet.id}:${n}`);
const staffIds = (outlet: Outlet): string[] => staffSeeds(outlet).map((seed) => persona(seed).id);

/** Its reporters as they are known already; safe while rendering. */
export const colleagues = (outlet: Outlet): Actor[] => staffIds(outlet).flatMap((id) => getActor(id) ?? []);

/** Its two reporters: invented people, the same ones for as long as this world lasts. */
export function staff(outlet: Outlet): Actor[] {
  return staffSeeds(outlet).map((seed, n) => {
    const r = rng(seed);
    const [first, last] = [r.pick(FIRST_NAMES), r.pick(LAST_NAMES)];
    const drawn = persona(seed);
    return rememberActor({
      ...drawn,
      name: `${first} ${last}`,
      handles: {
        ...drawn.handles,
        x: `${slug(first).slice(0, 5)}_${slug(last)}`.slice(0, 15),
        email: `${slug(first)}.${slug(last)}@${outlet.domain}`
      },
      occupation: `${outlet.desks[n % outlet.desks.length]} reporter at ${outlet.name}`,
      headline: `${outlet.desks[n % outlet.desks.length]} reporter, ${outlet.name}`,
      bio: `${outlet.desks[n % outlet.desks.length]} at ${outlet.name}. Tips: ${slug(first)}.${slug(last)}@${outlet.domain}`,
      website: `https://${outlet.domain}`,
      voice: `Writes mail like a reporter on deadline: two to five sentences, concrete questions, no flattery, says what the story is about and by when they need an answer. At work: ${outlet.voice}`,
      traits: { ...drawn.traits, skepticism: 0.8 + r.next() * 0.15, activity: 0.8 },
      reach: 900 + Math.round(r.next() * 5000)
    });
  });
}

export const reporterFor = (outlet: Outlet, key: string): Actor => {
  const people = staff(outlet);
  return people[hash(key) % people.length];
};

/** The square mark of an outlet, for avatars and favicons. */
export function badge(outlet: Outlet): string {
  const letters: Record<OutletId, string> = { business: 'C', tech: '>_', ai: '∿', local: 'L', trade: 'R&R' };
  const text = letters[outlet.id];
  const size = text.length > 2 ? 22 : text.length > 1 ? 30 : 42;
  const family = outlet.id === 'tech' ? 'monospace' : outlet.id === 'ai' ? 'sans-serif' : 'Georgia, serif';
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${outlet.colour}"/><text x="32" y="33" fill="#fff" font-family="${family}" font-weight="700" font-size="${size}" text-anchor="middle" dominant-baseline="central">${text.replace('&', '&amp;').replace('>', '&gt;')}</text></svg>`
  )}`;
}
