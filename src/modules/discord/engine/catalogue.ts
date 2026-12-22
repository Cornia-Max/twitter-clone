import { clock, DAY } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { getPlayer } from '@/world/player';
import { persona, personaAvatar, personaId } from '@/world/personas';
import { castAs, castMember } from './people';
import { adminRole, createServer, joinServer, moderatorRole } from './servers';
import { guilds, serverOf, setChannel, setServer } from './state';
import type { RealServer } from './real';
import type { Template } from './templates';
import type { Member, Server, UserId } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms } from '@/contracts/common';
import type { Picture } from '@/world/personas';

export const CATEGORIES = [
  'Gaming',
  'Music',
  'Entertainment',
  'Science & Tech',
  'Education',
  'Local'
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Somebody Claude thought up for one particular server. Everything else about them comes from their seed. */
export interface Known {
  name: string;
  handle: string;
  who: 'staff' | 'moderator' | 'regular';
  /** 'Community team at OpenAI', 'renders album covers for friends' */
  about: string;
  voice: string;
  /** What they show of themselves. */
  picture?: Picture;
  role?: string;
}
/** Asked of newcomers before they enter; every answer is a role. */
export interface Question {
  ask: string;
  options: string[];
}

/**
 * Communities that exist whether or not the player ever joins: invented ones, and those of the real Discord (`real`),
 * whose name, picture and numbers are Discord's. Whoever is in them is invented in both.
 */
export interface PublicServer {
  id: string;
  name: string;
  description: string;
  category: Category;
  tags: string[];
  /** Vanity invite: discord.gg/<vanity>. */
  vanity: string;
  /** Members on 1 January 2026. */
  base: number;
  /** Share of members added per year. */
  growth: number;
  icon: [background: string, art: string];
  /** For the model: who is here and what the place is like. */
  vibe: string;
  /** People whose work or interests match are regulars. */
  regulars: string;
  news: { hackerNews?: boolean; query?: string };
  rules: string[];
  groups: Template['groups'];
  real?: RealServer;
  /** Domain of the organisation it belongs to. */
  org?: string;
  people?: Known[];
  roles?: { name: string; color: string; who: Known['who'] }[];
  questions?: Question[];
  /** What the team wrote into the channel newcomers land in. */
  welcome?: string;
  /** Claude has said what this place is like. Until then it has the rooms any such server has. */
  written?: boolean;
}

const RULES = [
  'Be civil. Argue about ideas, not about people.',
  'No self-promotion outside the channel for it. Lurk before you post your project.',
  'No spam, no unsolicited direct messages, no referral links.',
  'Keep it on topic for the channel you are in.',
  'English in the main channels so moderators can follow.'
];

const base: PublicServer[] = [
  {
    id: 'quantlab',
    name: 'The Quant Lab',
    description:
      'Running language models on hardware you own. Quantization, inference engines, used GPUs, power bills.',
    category: 'Science & Tech',
    tags: ['local llm', 'gguf', 'gpus', 'self-hosted'],
    vanity: 'quantlab',
    base: 38_200,
    growth: 0.6,
    icon: [
      '#1c2b3a',
      '<rect x="22" y="22" width="36" height="36" rx="5"/><path d="M32 22v-8M48 22v-8M32 66v-8M48 66v-8M22 32h-8M22 48h-8M66 32h-8M66 48h-8" /><circle cx="40" cy="40" r="7"/>'
    ],
    vibe: 'People who run open-weight models at home. Very technical and allergic to hype: they ask for tokens per second, VRAM, context length and exact quant before they believe anything. Running jokes about electricity bills and used 3090s. Newcomers get helped if they posted their specs, teased if they did not.',
    regulars: 'llm|gpu|homelab|ML|linux|hardware|hacker',
    news: { hackerNews: true, query: 'open weight language model release' },
    rules: [...RULES, 'Post your specs when you ask for help: GPU, VRAM, quant, engine, command line.'],
    groups: [
      {
        name: 'Info',
        channels: [
          { name: 'rules', kind: 'rules', readOnly: true },
          { name: 'announcements', kind: 'announcement', readOnly: true }
        ]
      },
      {
        name: 'Lab',
        channels: [
          { name: 'general', topic: 'Anything about running models yourself' },
          { name: 'hardware', topic: 'GPUs, boards, risers, PSUs, noise, heat, prices' },
          { name: 'quantization', topic: 'Formats, imatrix, perplexity, what breaks at 3 bits' },
          { name: 'fine-tuning', topic: 'LoRA, data, hyperparameters, runs that went wrong' },
          { name: 'help-me', kind: 'forum', topic: 'One post per problem. Include specs and the full error.' }
        ]
      },
      {
        name: 'Off the clock',
        channels: [
          { name: 'news', topic: 'Links and what you think of them' },
          { name: 'show-your-work', topic: 'Things you built or trained' },
          { name: 'off-topic' }
        ]
      },
      {
        name: 'Voice',
        channels: [
          { name: 'Fan Noise', kind: 'voice' },
          { name: 'Quiet Room', kind: 'voice' }
        ]
      }
    ]
  },
  {
    id: 'rackspace-basement',
    name: 'Basement Rack',
    description:
      'Homelab people. Proxmox, networking, storage, decommissioned enterprise gear and the spouses who tolerate it.',
    category: 'Science & Tech',
    tags: ['homelab', 'networking', 'linux', 'self-hosting'],
    vanity: 'basementrack',
    base: 21_700,
    growth: 0.3,
    icon: [
      '#23413b',
      '<rect x="20" y="16" width="40" height="13" rx="3"/><rect x="20" y="34" width="40" height="13" rx="3"/><rect x="20" y="52" width="40" height="13" rx="3"/><path d="M27 22.500h.1M27 40.500h.1M27 58.500h.1M38 22.500h14M38 40.500h14M38 58.500h14"/>'
    ],
    vibe: 'Sysadmins and hobbyists with too many servers at home. Practical, dry humour, strong opinions on DNS, ZFS and cable colours. Storms, outages and electricity prices are always a subject. They love a good failure story.',
    regulars: 'homelab|linux|sysadmin|network|hardware|electric|infosec',
    news: { hackerNews: true, query: 'homelab server storage networking' },
    rules: RULES,
    groups: [
      { name: 'Start here', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: 'Racks',
        channels: [
          { name: 'general', topic: 'Homelab talk' },
          { name: 'networking', topic: 'It is always DNS' },
          { name: 'storage', topic: 'ZFS, drives, backups you actually tested' },
          { name: 'deals', topic: 'Used gear. Links to real listings only.' },
          { name: 'outages', topic: 'What went down and why' }
        ]
      },
      { name: 'Other', channels: [{ name: 'lounge' }, { name: 'pets-of-the-lab' }] },
      { name: 'Voice', channels: [{ name: 'Cold Aisle', kind: 'voice' }] }
    ]
  },
  {
    id: 'ramen-profitable',
    name: 'Ramen Profitable',
    description: 'Solo founders and tiny teams building products that pay the rent. Numbers over motivation.',
    category: 'Science & Tech',
    tags: ['indie hackers', 'saas', 'startups', 'pricing'],
    vanity: 'ramen',
    base: 16_400,
    growth: 0.45,
    icon: [
      '#b5432e',
      '<path d="M16 40h48c0 13-9 22-24 22S16 53 16 40z"/><path d="M30 32c-3-5 3-7 0-13M42 32c-3-5 3-7 0-13M58 14L46 33"/>'
    ],
    vibe: 'Indie hackers. They trade churn numbers, landing page roasts, pricing doubts and Stripe screenshots. Half are encouraging, half have seen a hundred AI wrappers die. Someone always asks how you got the first ten customers.',
    regulars: 'indie|saas|startup|market|design|product|VC|develop',
    news: { hackerNews: true, query: 'startup bootstrapped SaaS' },
    rules: [...RULES, 'Launches go in #launches, once per product.'],
    groups: [
      {
        name: 'Welcome',
        channels: [
          { name: 'rules', kind: 'rules', readOnly: true },
          { name: 'introductions', topic: 'Who you are, what you build, what it earns' }
        ]
      },
      {
        name: 'Building',
        channels: [
          { name: 'general', topic: 'Shop talk' },
          { name: 'launches', topic: 'You shipped something. One post per product.' },
          { name: 'roast-my-landing-page', topic: 'You asked for it' },
          { name: 'pricing-and-churn', topic: 'Numbers' },
          { name: 'legal-and-taxes', topic: 'Nobody here is your lawyer' }
        ]
      },
      { name: 'Hangout', channels: [{ name: 'wins-and-losses' }, { name: 'off-topic' }] },
      {
        name: 'Voice',
        channels: [
          { name: 'Coworking', kind: 'voice' },
          { name: 'Office Hours', kind: 'voice' }
        ]
      }
    ]
  },
  {
    id: 'loss-landscape',
    name: 'Loss Landscape',
    description: 'A reading group that got out of hand. Papers, evals, training dynamics, careers.',
    category: 'Education',
    tags: ['machine learning', 'papers', 'research'],
    vanity: 'losslandscape',
    base: 12_900,
    growth: 0.5,
    icon: [
      '#3a2f63',
      '<path d="M12 28c8 0 8 26 18 26s8-14 14-14 6 12 12 12 6-24 14-24"/><circle cx="30" cy="54" r="4" fill="#fff"/>'
    ],
    vibe: 'Researchers, PhD students and engineers. Careful, sceptical, a bit academic: they ask for baselines, seeds and ablations, and point out contamination. Good questions get long answers, vague claims get one-word replies.',
    regulars: 'ML|PhD|research|data|statistics|papers|evals|professor',
    news: { hackerNews: true, query: 'machine learning research paper' },
    rules: [...RULES, 'Claims need a link, a plot or a config.'],
    groups: [
      { name: 'Info', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: 'Research',
        channels: [
          { name: 'general' },
          { name: 'papers', topic: 'What are you reading' },
          { name: 'training-dynamics', topic: 'Loss curves, optimizers, schedules, NaNs' },
          { name: 'evals', topic: 'Benchmarks and why they lie' },
          { name: 'careers', topic: 'Jobs, PhDs, compute envy' }
        ]
      },
      { name: 'Voice', channels: [{ name: 'Reading Group', kind: 'voice' }] }
    ]
  },
  {
    id: 'keyframe-cafe',
    name: 'Keyframe Café',
    description:
      'Anime for people who pause to look at the backgrounds. Seasonals, classics, manga, figures.',
    category: 'Entertainment',
    tags: ['anime', 'manga', 'animation'],
    vanity: 'keyframe',
    base: 54_300,
    growth: 0.2,
    icon: ['#d3578a', '<path d="M40 14l7 15 16 2-12 11 4 17-15-9-15 9 4-17-12-11 16-2z"/>'],
    vibe: 'Anime and manga fans of every age. Fast, silly, passionate, full of in-jokes; they fight about pacing, dubs and which season is overrated, and hide spoilers with ||bars||.',
    regulars: 'anime|kpop|gaming|robot|art|music|pixel|film|ttrpg',
    news: { query: 'anime' },
    rules: [...RULES, 'Mark spoilers with ||two bars|| and say which show they are about.'],
    groups: [
      { name: 'Front desk', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: 'Café',
        channels: [
          { name: 'general' },
          { name: 'this-season', topic: 'Currently airing. Spoilers in bars.' },
          { name: 'manga' },
          { name: 'recommend-me', topic: 'Say what you liked and why' },
          { name: 'figures-and-hauls' }
        ]
      },
      {
        name: 'Voice',
        channels: [
          { name: 'Watch Party', kind: 'voice' },
          { name: 'Night Shift', kind: 'voice' }
        ]
      }
    ]
  },
  {
    id: 'coyote-time',
    name: 'Coyote Time',
    description: 'Small game developers. Godot, pixel art, game feel, and shipping the thing.',
    category: 'Gaming',
    tags: ['gamedev', 'godot', 'pixel art', 'indie games'],
    vanity: 'coyotetime',
    base: 18_800,
    growth: 0.25,
    icon: [
      '#c77b22',
      '<path d="M14 56h22M50 34h16"/><path d="M36 56c4-16 10-20 14-22" stroke-dasharray="1 9"/><rect x="18" y="36" width="14" height="14" rx="2"/>'
    ],
    vibe: 'Hobby and indie game developers. Warm and constructive, obsessed with small details like input buffering and screen shake. Always someone in week 80 of a six-week project.',
    regulars: 'game|pixel|godot|anime|art|music|design',
    news: { query: 'indie game release' },
    rules: RULES,
    groups: [
      { name: 'Info', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: 'Workshop',
        channels: [
          { name: 'general' },
          { name: 'show-and-tell', topic: 'Work in progress' },
          { name: 'code-help', kind: 'forum', topic: 'Show the code, say what you expected' },
          { name: 'art-and-audio' },
          { name: 'marketing', topic: 'Wishlists, trailers, festivals' }
        ]
      },
      { name: 'Voice', channels: [{ name: 'Jam Room', kind: 'voice' }] }
    ]
  },
  {
    id: 'lamp-lit',
    name: 'Lamplight Study Hall',
    description: 'Study and work alongside others at any hour. Timers, accountability, no lectures.',
    category: 'Education',
    tags: ['studying', 'productivity', 'students'],
    vanity: 'lamplight',
    base: 27_500,
    growth: 0.35,
    icon: ['#2f5d4a', '<path d="M28 20h24l8 22H20zM40 42v18M28 62h24"/>'],
    vibe: 'Students and night workers from everywhere. Quiet, kind, tired. Short messages about exams, deadlines, coffee and sleep; people cheer for each other without being cheesy.',
    regulars: 'student|sophomore|teacher|nurse|PhD|books|education|writer',
    news: { query: 'students university exams' },
    rules: RULES,
    groups: [
      { name: 'Info', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: 'Hall',
        channels: [
          { name: 'general' },
          { name: 'goals-today', topic: 'Say it, do it, report back' },
          { name: 'stem-help' },
          { name: 'vent', topic: 'Listen first' }
        ]
      },
      {
        name: 'Study rooms',
        channels: [
          { name: 'Silent Room', kind: 'voice' },
          { name: 'Pomodoro 50/10', kind: 'voice' }
        ]
      }
    ]
  }
];

/** The meetup of wherever the player lives. */
function localServer(): PublicServer {
  const city = getPlayer()?.home.city || getPlayer()?.home.region || 'Bay Area';
  const slug = city.toLowerCase().replace(/[^a-z0-9]+/g, '');
  return {
    id: `local-${slug}`,
    name: `${city} Makers & Meetups`,
    description: `People in ${city} who build things: software, hardware, food, music. Meetups, spare desks, local news.`,
    category: 'Local',
    tags: [city.toLowerCase(), 'meetup', 'local'],
    vanity: `${slug.slice(0, 16)}makers`,
    base: 1_900 + (hash(slug) % 3_200),
    growth: 0.3,
    icon: [
      '#37618e',
      '<path d="M40 14c-11 0-19 8-19 19 0 14 19 33 19 33s19-19 19-33c0-11-8-19-19-19z"/><circle cx="40" cy="33" r="7"/>'
    ],
    vibe: `Locals of ${city}. They all live there, so they talk about its weather, rents, transit, food and events, offer help in person and plan meetups. Friendly, a bit gossipy, mixed ages and jobs.`,
    regulars: '.',
    news: { query: city },
    rules: RULES,
    groups: [
      { name: 'Info', channels: [{ name: 'rules', kind: 'rules', readOnly: true }] },
      {
        name: city,
        channels: [
          { name: 'general' },
          { name: 'meetups', topic: 'What, when, where, who is bringing chairs' },
          { name: 'jobs-and-gigs' },
          { name: 'food' },
          { name: 'buy-sell-borrow' }
        ]
      },
      { name: 'Voice', channels: [{ name: 'Corner Table', kind: 'voice' }] }
    ]
  };
}

/** Communities the player came across: found by searching, or entered with an invite. */
export const found = createSlice('discord_found', () => ({ servers: [] as PublicServer[] }));
const LOOSE = 60;

/** Adds or replaces entries. What nobody joined is forgotten one day, a server somebody is in never is. */
export function keepFound(fresh: PublicServer[]): void {
  const ids = new Set(fresh.map(({ id }) => id));
  const inUse = new Set(Object.values(guilds.get().servers).map(({ catalogueId }) => catalogueId));
  found.set((s) => {
    const all = [...s.servers.filter(({ id }) => !ids.has(id)), ...fresh];
    const loose = all.filter(({ id }) => !inUse.has(id));
    const gone = new Set(loose.slice(0, Math.max(0, loose.length - LOOSE)).map(({ id }) => id));
    s.servers = all.filter(({ id }) => !gone.has(id));
  });
}

export const publicServers = (): PublicServer[] => [...base, localServer(), ...found.get().servers];
export const publicServer = (id: string | undefined): PublicServer | undefined =>
  id
    ? (found.get().servers.find((entry) => entry.id === id) ??
      base.find((entry) => entry.id === id) ??
      (id.startsWith('local-') ? [localServer()].find((entry) => entry.id === id) : undefined))
    : undefined;

const drawn = ([background, art]: PublicServer['icon']): string =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="${background}"/><g fill="none" stroke="#fff" stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round">${art}</g></svg>`
  )}`;
/** A real server without a picture has none here either: its initials stand in. */
export const serverIcon = (entry: Pick<PublicServer, 'icon' | 'real'>): string | undefined =>
  entry.real ? entry.real.icon : drawn(entry.icon);
export const serverArt = (entry: PublicServer): string => drawn(['none', entry.icon[1]]);

const SINCE = Date.UTC(2026, 0, 1);
const TEN_MINUTES = 600_000;
/** Between two readings the numbers breathe a little, as they do on a page somebody leaves open. */
const breath = (id: string, now: Ms): number =>
  (hash(`${id}:${Math.floor(now / TEN_MINUTES)}`) % 201) / 100 - 1;

export function membersNow(entry: PublicServer, now: Ms = clock.now()): number {
  if (entry.real) return Math.round(entry.real.members * (1 + breath(entry.id, now) * 0.0001));
  return Math.round(entry.base * (1 + entry.growth) ** ((now - SINCE) / (365 * DAY)));
}
/** More people are on in the evening than at four in the morning. */
export function onlineNow(entry: PublicServer, now: Ms = clock.now()): number {
  if (entry.real) return Math.round(entry.real.online * (1 + breath(entry.id, now) * 0.012));
  const hour = (now / 3_600_000) % 24;
  const share =
    0.075 +
    0.03 * Math.sin(((hour - 14) / 24) * 2 * Math.PI) +
    (hash(`${entry.id}:${Math.floor(now / TEN_MINUTES)}`) % 100) / 20_000;
  return Math.round(membersNow(entry, now) * share);
}

const casts = new Map<string, Actor[]>();
const seedOf = (entry: Pick<PublicServer, 'id'>, n: number | string): string => `discord:${entry.id}:${n}`;

/** The regulars, always the same ones: the first is the owner, the next three moderate. */
export function regularsOf(entry: PublicServer): Actor[] {
  const known = casts.get(entry.id);
  if (known) return known;
  const regulars: Actor[] = [];
  const wanted = new RegExp(entry.regulars, 'i');
  // Real servers bring people of their own, and there may be a hundred of them.
  const enough = entry.real ? 32 : 64;
  for (let n = 0; regulars.length < enough && n < 900; n++) {
    const seed = seedOf(entry, n);
    const actor = persona(seed);
    const fits = wanted.test(`${actor.occupation} ${actor.interests.join(' ')}`);
    if (!fits && rng(seed).chance(0.85)) continue;
    regulars.push(castMember(seed));
  }
  casts.set(entry.id, regulars);
  return regulars;
}

/** Those who were thought up for this server, in the order of `entry.people`. */
export const knownOf = (entry: PublicServer): Actor[] =>
  (entry.people ?? []).map(({ name, handle, who, about, voice, picture }, i) =>
    castAs(
      seedOf(entry, `known${i}`),
      {
        ...(picture && { avatarUrl: personaAvatar(seedOf(entry, `known${i}`), picture) }),
        name,
        occupation: about,
        voice,
        handles: { discord: handle, x: handle.replace(/\W+/g, '_').slice(0, 15) }
      },
      who === 'staff'
    )
  );

/** Joins a public server, creating the player's copy of it first. */
export function joinPublic(catalogueId: string): Server | undefined {
  const server = openPublic(catalogueId);
  if (!server) return undefined;
  joinServer(server.id);
  return serverOf(server.id);
}
/** The copy of a public server, whether or not the player is in it: its own people work there too. */
export function openPublic(catalogueId: string): Server | undefined {
  const entry = publicServer(catalogueId);
  if (!entry) return undefined;
  const known = Object.values(guilds.get().servers).find((server) => server.catalogueId === catalogueId);
  if (known) return known;
  const regulars = regularsOf(entry);
  const now = clock.now();
  const { real } = entry;
  const createdAt = real ? foundedAt(real.id) : SINCE - (200 + (hash(entry.id) % 900)) * DAY;
  const server = createServer({
    name: entry.name,
    kind: 'public',
    catalogueId,
    template: { id: entry.id, title: entry.name, emoji: '', groups: entry.groups },
    iconUrl: serverIcon(entry),
    ownerId: regulars[0].id,
    description: entry.description,
    rules: entry.rules,
    community: real?.community ?? true,
    createdAt,
    vanity: entry.vanity,
    roles: [
      adminRole(),
      moderatorRole(),
      { name: 'Regular', color: '#1abc9c', permissions: [], hoist: !real, mentionable: false }
    ],
    notifyDefault: 'mentions'
  });
  const [admin, moderator, regular] = server.roles;
  const members: Record<UserId, Member> = {};
  regulars.forEach((actor, i) => {
    members[actor.id] = {
      roleIds: i === 0 ? [admin.id] : i < 4 ? [moderator.id] : i < 16 ? [regular.id] : [],
      joinedAt: joinedAt(actor.id, createdAt, now)
    };
  });
  setServer(server.id, (s) => {
    s.members = members;
    s.extraMembers = Math.max(0, membersNow(entry, now) - regulars.length);
    if (real) {
      s.bannerUrl = real.banner ?? real.splash;
      s.extraBoosts = real.boosts;
      // Where thousands arrive every day nobody announces them.
      if (real.members > 3000) delete s.systemChannelId;
    } else
      s.boosts = Array.from({ length: hash(entry.id) % 17 }, (_, i) => ({
        byId: regulars[i % 20].id,
        at: now - i * DAY
      }));
  });
  return serverOf(server.id);
}
/** Discord writes the moment of creation into every id. */
export const foundedAt = (guildId: string): Ms => Number(BigInt(guildId) >> 22n) + 1_420_070_400_000;
export const joinedAt = (actorId: Id, from: Ms, to: Ms): Ms =>
  Math.round(from + rng(`joined:${actorId}`).next() * (to - from) * 0.95);

/**
 * A server whose entry was lost, as could happen until entries of joined servers were kept: its people come from seeds,
 * so they can be found again.
 */
function restored(server: Server): PublicServer {
  const id = server.catalogueId ?? '';
  for (let n = 0; n < 900; n++) {
    const seed = seedOf({ id }, n);
    if (server.members[personaId(seed)]) castMember(seed);
  }
  return {
    id,
    name: server.name,
    description: server.description ?? '',
    category: 'Entertainment',
    tags: [server.name.toLowerCase()],
    vanity: server.vanity ?? '',
    base: Object.keys(server.members).length + server.extraMembers,
    growth: 0,
    icon: ['#4f5d75', ''],
    vibe: server.description ?? '',
    regulars: '.',
    news: { query: server.name },
    rules: server.rules ?? [],
    groups: [{ name: 'Text Channels', channels: [{ name: 'general' }] }]
  };
}

/** Members come and go; and the regulars have to exist again after a reload. */
export function refreshPublic(now: Ms = clock.now()): void {
  for (const server of Object.values(guilds.get().servers)) {
    if (server.kind !== 'public' || !server.catalogueId) continue;
    let entry = publicServer(server.catalogueId);
    if (!entry && !server.catalogueId.startsWith('local-')) keepFound([(entry = restored(server))]);
    if (!entry) continue;
    regularsOf(entry);
    knownOf(entry);
    const extra = Math.max(0, membersNow(entry, now) - Object.keys(server.members).length);
    if (Math.abs(extra - server.extraMembers) > Math.max(3, extra / 5000))
      setServer(server.id, (s) => void (s.extraMembers = extra));
  }
}

export const markOlder = (channelId: Id): void =>
  setChannel(channelId, (c) => void (c.olderBatches = (c.olderBatches ?? 0) + 1));

/** How many of them are online; own servers count the real faces, big ones are estimated from the time of day. */
export function onlineCount(server: Server, present: number, now?: Ms): number {
  const entry = publicServer(server.catalogueId);
  if (entry) return onlineNow(entry, now);
  const named = Object.keys(server.members).length;
  return present + Math.round((server.extraMembers * present) / Math.max(1, named));
}
