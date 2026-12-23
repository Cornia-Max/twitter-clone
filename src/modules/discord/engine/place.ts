import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { FIRST_NAMES } from '@/world/names';
import { tryService } from '@/kernel/services';
import { getActor } from '@/world/actors';
import { controls } from '@/world/holdings';
import { recall } from '@/world/journal';
import { findOrg, orgActor } from '@/world/orgs';
import { activeSeat } from '@/world/seats';
import { CATEGORIES, joinedAt, joinPublic, keepFound, knownOf, publicServer } from './catalogue';
import { listedBy } from './listed';
import { categoryFor, roomsOf } from './places';
import { isFresh, readInvite } from './real';
import { channelsFrom, channelsOf, firstChannel } from './servers';
import { DEFAULT_PERMISSIONS, MODERATOR_PERMISSIONS } from './permissions';
import { newId } from '@/kernel/ids';
import { guilds, live, messages, messagesIn, myId, serverOf, setMe, setServer } from './state';
import type { Known, PublicServer } from './catalogue';
import type { RealServer } from './real';
import type { TemplateChannel } from './templates';
import type { Channel, Role, Server } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Unsubscribe } from '@/contracts/common';

/*
 * A server of the real Discord inside this world. Its name, picture and numbers are Discord's; its rooms are written once
 * by Claude the way it knows them; everybody in it is invented.
 */

const entryId = (guildId: string): string => `real-${guildId}`;
export const entryOf = (real: Pick<RealServer, 'id'>): PublicServer | undefined =>
  publicServer(entryId(real.id));
/** The player's copy of it, if they are in it or were banned from it. */
export const joinedCopy = (real: Pick<RealServer, 'id'>): Server | undefined =>
  Object.values(guilds.get().servers).find(({ catalogueId }) => catalogueId === entryId(real.id));

/* --------------------------------------------------- its rooms ---------------------------------------------------- */

const bare = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Rooms in which only the team writes, by what such rooms are called everywhere. */
function officialRoom(name: string): TemplateChannel | null {
  if (/(^|[^a-z])(announce\w*|news|updates|bulletin\w*|changelog|patch-?notes|releases)/i.test(name))
    return { name, kind: 'announcement', readOnly: true };
  if (/rule|guideline|code-of-conduct|tos\b/i.test(name)) return { name, kind: 'rules', readOnly: true };
  if (/welcome|info|start|read-|guide|faq|lobby|verif|roles|navigate|void|how-to/i.test(name))
    return { name, readOnly: true };
  return null;
}

/** The room the invite leads to stands first, whatever else there is. */
function withFirstRoom(real: RealServer, groups: PublicServer['groups']): PublicServer['groups'] {
  const named = real.channel;
  const has = (test: (channel: TemplateChannel) => boolean): boolean =>
    groups.some(({ channels }) => channels.some(test));
  const first: TemplateChannel[] = [];
  if (named && named.type !== 2 && named.type !== 13) {
    const official = officialRoom(named.name);
    const room: TemplateChannel =
      named.type === 5
        ? { name: named.name, kind: 'announcement', readOnly: true }
        : named.type === 15
          ? { name: named.name, kind: 'forum' }
          : (official ?? { name: named.name });
    const twin = groups
      .flatMap(({ channels }) => channels)
      .find(({ name }) => bare(name) === bare(named.name));
    first.push({ ...room, topic: twin?.topic });
  }
  const isFirst = ({ name }: TemplateChannel): boolean => first.some((one) => bare(one.name) === bare(name));
  if (!has(({ kind }) => kind === 'rules') && !first.some(({ kind }) => kind === 'rules'))
    first.push({ name: 'rules', kind: 'rules', readOnly: true });
  if (!has(({ kind }) => kind === 'announcement') && !first.some(({ kind }) => kind === 'announcement'))
    first.push({ name: 'announcements', kind: 'announcement', readOnly: true });
  return [
    { channels: first },
    ...groups
      .map((group) => ({ ...group, channels: group.channels.filter((channel) => !isFirst(channel)) }))
      .filter(({ channels }) => channels.length)
  ];
}

/** The entry of a real server: what is known already, with today's name, picture and numbers. */
export function realEntry(real: RealServer): PublicServer {
  const known = entryOf(real);
  const listed = listedBy(real.id);
  if (known) {
    if (known.real?.at === real.at) return known;
    const entry: PublicServer = {
      ...known,
      real,
      name: real.name,
      description: real.description,
      vanity: real.code
    };
    keepFound([entry]);
    const copy = joinedCopy(real);
    if (copy)
      setServer(copy.id, (s) => {
        // What the player changed as somebody in charge there stays changed.
        if (s.name === known.name) s.name = real.name;
        if (s.iconUrl === known.real?.icon) s.iconUrl = real.icon;
        if (s.bannerUrl === (known.real?.banner ?? known.real?.splash))
          s.bannerUrl = real.banner ?? real.splash;
        if (s.description === known.description) s.description = real.description;
        s.vanity = real.code;
        s.extraBoosts = real.boosts;
      });
    return entry;
  }
  const category = listed?.category ?? categoryFor(`${real.name} ${real.description}`);
  const rooms = roomsOf(category);
  const entry: PublicServer = {
    id: entryId(real.id),
    name: real.name,
    description: real.description,
    category,
    tags: [real.name.toLowerCase()],
    vanity: real.code,
    base: real.members,
    growth: 0,
    icon: ['#5865f2', ''],
    vibe: `${real.description} ${rooms.vibe}`.trim(),
    regulars: rooms.regulars,
    news: { query: listed?.name ?? real.name, hackerNews: category === 'Science & Tech' },
    rules: rooms.rules,
    roles: rooms.roles,
    groups: withFirstRoom(real, rooms.groups),
    org: listed?.org ?? findOrg(real.name)?.domain,
    real
  };
  keepFound([entry]);
  return entry;
}

/* ------------------------------------------------- what it is like ------------------------------------------------ */

const SYSTEM = `You know Discord very well. You get the public invite card of one real Discord server and describe the place for a simulation of it in which every member is an invented person.
Recreate the server as it really is, as far as you know it: its category and channel names in its own style (emoji, separators, capitals and in-jokes as they use them), its rules, its roles, what people do there all day. What you do not know you fill in the way exactly this kind of community would have it; no two servers are alike, a game, a study hall and a developer tool have nothing in common. Never write that something is a guess.
vibe: 60 to 110 words for the people who will play the members: who comes here, how they write, running jokes, what they argue and complain about at the moment, how newcomers and the team are treated, what gets people warned or banned.
people: 11 invented members: 3 of the staff (when an organisation or a creator runs it: people of that team), 2 moderators, 6 regulars who could not be from any other server. Never the name or the handle of a real member, moderator, employee, founder or creator, not even a similar one. Take their first names from the list. Staff show only that; most regulars go by a nick of their own making instead, as people do on Discord. Staff say in "about" what they do there, as in "Community team at <organisation>". handle: lower case, 3 to 20 characters. voice: how exactly they type: length, spelling, punctuation, habits.
<rooms_there> are the channels members already see. Every one of them stays, spelled exactly like that, in the category where it belongs; you add what is missing.
groups: 3 to 7 categories with 16 to 30 channels altogether, in the order of the sidebar, always with a general chat, without a channel for rules or welcome when the card says where the invite leads. kind: "forum" where it has help or showcase forums, "announcement" where only the team posts, "voice" for voice channels. slow: true for the one or two busiest channels.
roles: 4 to 9 in the server's own names, highest first: at least one for staff and one for moderators, the rest what members pick or earn (platform, rank, region, interest). color: hex.
questions: what newcomers are asked while entering, 1 or 2 questions with 3 to 6 answers of one to three words each; empty when a server like this asks nothing.
welcome: the message pinned in the first channel, written by the team, 40 to 90 words in Discord markup, without links.
news: a short web search query for the news they talk about here.`;

const KINDS = ['text', 'voice', 'forum', 'announcement'] as const;
const WHO = ['staff', 'moderator', 'regular'] as const;
const Place = z.object({
  category: z.enum(CATEGORIES),
  vibe: z.string(),
  news: z.string(),
  rules: z.array(z.string()).describe('4 to 9, in their own words, each at most 30 words'),
  roles: z.array(z.object({ name: z.string(), color: z.string(), who: z.enum(WHO) })),
  groups: z.array(
    z.object({
      name: z.string(),
      channels: z.array(
        z.object({
          name: z.string(),
          kind: z.enum(KINDS),
          topic: z.string().nullable().describe('at most 12 words, usually null'),
          slow: z.boolean()
        })
      )
    })
  ),
  people: z.array(
    z.object({
      name: z.string(),
      handle: z.string(),
      who: z.enum(WHO),
      about: z.string().describe('at most 12 words'),
      voice: z.string().describe('at most 16 words'),
      picture: z
        .enum(['man', 'woman', 'something else', 'none'])
        .describe(
          'their avatar: a photo of themselves is usual for staff only, most members show art, a pet or a game'
        ),
      role: z.string().nullable().describe('one of the roles')
    })
  ),
  questions: z.array(z.object({ ask: z.string(), options: z.array(z.string()) })),
  welcome: z.string()
});

const running = new Map<string, Promise<boolean>>();
const failedAt = new Map<string, number>();

/** Whether Claude is being asked about it right now, or could be. */
export const willBeWritten = (entry: PublicServer | undefined): boolean =>
  !!entry?.real &&
  !entry.written &&
  brainAvailable('live') &&
  (running.has(entry.id) || Date.now() - (failedAt.get(entry.id) ?? 0) > MINUTE);

/** Asks once what the place is like. The answer is kept for good. False when there was none this time. */
export function describe(id: string): Promise<boolean> {
  const entry = publicServer(id);
  if (!entry?.real || entry.written) return Promise.resolve(!!entry?.written);
  const before = running.get(id);
  if (before) return before;
  if (!willBeWritten(entry)) return Promise.resolve(false);
  const asked = ask(entry, entry.real)
    .then(() => true)
    .catch(() => {
      failedAt.set(id, Date.now());
      return false;
    })
    .finally(() => running.delete(id));
  running.set(id, asked);
  return asked;
}

/** Left to choose, Claude calls the people of every server the same. */
const namesFor = (id: string): string[] => rng(`names:${id}`).sample([...new Set(FIRST_NAMES)], 12);

async function ask(entry: PublicServer, real: RealServer): Promise<void> {
  const answer = await brain.json({
    task: 'discord.place',
    lane: 'live',
    system: SYSTEM,
    maxTokens: 6000,
    prompt: `<card>\nName: ${real.name}\nInvite: discord.gg/${real.code}\nDescription: ${real.description || '(none)'}\nMembers: ${real.members}, online now: ${real.online}\n${[
      real.verified && 'Verified: the official server of a brand or public figure',
      real.partnered && 'Discord Partner',
      real.onboarding && 'New members answer questions first',
      real.channel && `The invite leads to the channel: ${real.channel.name}`,
      entry.org && `Run by: ${entry.org}`
    ]
      .filter(Boolean)
      .join(
        '\n'
      )}\n</card>\n<rooms_there>\n${roomNames(entry)}\n</rooms_there>\nFirst names for the people, in this order: ${namesFor(entry.id).join(', ')}`,
    schema: Place
  });
  const now = publicServer(entry.id);
  if (!now || now.written) return;
  const colour = (value: string): string => (/^#[0-9a-f]{6}$/i.test(value) ? value : '#99aab5');
  const roles = answer.roles
    .filter(({ name }) => name.trim())
    .slice(0, 10)
    .map(({ name, color, who }) => ({ name: name.trim().slice(0, 40), color: colour(color), who }));
  const known: Known[] = answer.people
    .filter(({ name, handle }) => name.trim() && handle.trim())
    .slice(0, 12)
    .map((one) => ({
      name: one.name.trim().slice(0, 32),
      handle:
        one.handle
          .toLowerCase()
          .replace(/[^a-z0-9._]+/g, '')
          .slice(0, 20) || bare(one.name).slice(0, 20),
      who: one.who,
      about: one.about.slice(0, 120),
      voice: one.voice.slice(0, 160),
      picture: one.picture,
      ...(one.role && { role: one.role })
    }));
  const groups = answer.groups.slice(0, 8).flatMap(({ name, channels }) => {
    const rooms = channels.slice(0, 12).flatMap((channel): TemplateChannel[] => {
      const label = channel.kind === 'voice' ? channel.name.trim().slice(0, 60) : roomName(channel.name);
      if (!label) return [];
      const topic = channel.topic?.slice(0, 140) || undefined;
      if (channel.kind === 'voice') return [{ name: label, kind: 'voice' }];
      if (/(^|[^a-z])(rules|guidelines|code-of-conduct)([^a-z]|$)/i.test(label))
        return [{ name: label, kind: 'rules', readOnly: true }];
      if (channel.kind === 'announcement')
        return [{ name: label, kind: 'announcement', topic, readOnly: true }];
      if (channel.kind === 'forum') return [{ name: label, kind: 'forum', topic }];
      return [
        {
          ...(/^\W*(rules|welcome|start-?here|roles|faq|server-?guide)\W*$/i.test(label)
            ? officialRoom(label)
            : {}),
          name: label,
          topic,
          slowmodeSec: channel.slow ? 10 : undefined
        }
      ];
    });
    return rooms.length ? [{ name: name.trim().slice(0, 60), channels: rooms }] : [];
  });
  if (!groups.length || known.length < 3) throw new Error('A server needs rooms and people');
  const entryNow: PublicServer = {
    ...now,
    category: listedBy(real.id)?.category ?? answer.category,
    vibe: answer.vibe.slice(0, 900),
    news: { ...now.news, query: answer.news.slice(0, 80) || now.news.query },
    rules: answer.rules.slice(0, 10).map((rule) => rule.replace(/^\d+[.)]\s*/, '').slice(0, 260)),
    roles,
    people: known,
    questions: answer.questions
      .map(({ ask, options }) => ({
        ask: ask.slice(0, 140),
        options: options.slice(0, 8).map((o) => o.slice(0, 40))
      }))
      .filter(({ options }) => options.length > 1)
      .slice(0, 3),
    welcome: answer.welcome.slice(0, 1200),
    groups: withFirstRoom(now.real ?? real, groups),
    written: true
  };
  keepFound([entryNow]);
  const copy = joinedCopy(real);
  if (copy) furnish(copy.id, entryNow, true);
}
const roomNames = ({ groups }: PublicServer): string =>
  groups.flatMap(({ channels }) => channels.map(({ name }) => `#${name}`)).join(', ') || '(none)';
/** As they write it: emoji and separators stay, spaces cannot be in a channel's name. */
const roomName = (name: string): string => name.trim().replace(/^#\s*/, '').replace(/\s+/g, '-').slice(0, 60);

/* --------------------------------------------- moving in what Claude wrote ---------------------------------------- */

const written = (channelId: Id): boolean => messagesIn(channelId).some(({ authorId }) => authorId === myId());

/** Rooms, roles and people as described. Rooms with the same name stay the same ones, and so does whatever the player wrote in. */
export function furnish(serverId: Id, entry: PublicServer, seen = false): void {
  const server = serverOf(serverId);
  if (!server) return;
  const now = clock.now();
  const before = channelsOf(serverId);
  const twins = new Map(
    before
      .filter(({ kind }) => kind !== 'thread')
      .map((channel) => [`${channel.kind === 'category'}:${bare(channel.name) || channel.name}`, channel])
  );
  const fresh = channelsFrom({ id: serverId }, entry.groups, server.createdAt);
  const renamed = new Map<Id, Id>();
  const next: Channel[] = fresh.map((channel) => {
    const key = `${channel.kind === 'category'}:${bare(channel.name) || channel.name}`;
    const twin = twins.get(key);
    if (!twin) return channel;
    twins.delete(key);
    renamed.set(channel.id, twin.id);
    return { ...channel, id: twin.id, createdAt: twin.createdAt };
  });
  const parents = new Set<Id>();
  // Where the player already said something stays, below the rest when the server has no such room. So does every room
  // they have looked at: nobody's list of channels is exchanged while they stand in it.
  const kept = before.filter(
    (channel) =>
      channel.kind !== 'category' &&
      channel.kind !== 'thread' &&
      !next.some(({ id }) => id === channel.id) &&
      (seen ||
        written(channel.id) ||
        live.get().openId === channel.id ||
        before.some(({ kind, parentId, id }) => kind === 'thread' && parentId === channel.id && written(id)))
  );
  for (const { parentId } of kept) if (parentId) parents.add(parentId);
  const all = [
    ...next.map((channel) => ({
      ...channel,
      parentId: channel.parentId && (renamed.get(channel.parentId) ?? channel.parentId)
    })),
    ...before.filter(({ id }) => parents.has(id) && !next.some((channel) => channel.id === id)),
    ...kept
  ].map((channel, position) => ({ ...channel, position }));
  const staying = new Set(all.map(({ id }) => id));

  const [admin, moderator] = server.roles;
  const wanted = entry.roles ?? [];
  const lead = wanted.find(({ who }) => who === 'staff');
  const keeper = wanted.find(({ who }) => who === 'moderator');
  const roles: Role[] = [
    { ...admin, name: lead?.name ?? admin.name, color: lead?.color ?? admin.color },
    { ...moderator, name: keeper?.name ?? moderator.name, color: keeper?.color ?? moderator.color },
    ...wanted
      .filter((role) => role !== lead && role !== keeper)
      .map(({ name, color, who }): Role => ({
        id: newId('role'),
        name,
        color,
        permissions: who === 'moderator' ? [...MODERATOR_PERMISSIONS] : [],
        hoist: who !== 'regular',
        mentionable: false
      })),
    server.roles.find(({ id }) => id === serverId) ?? {
      id: serverId,
      name: '@everyone',
      color: null,
      permissions: [...DEFAULT_PERMISSIONS],
      hoist: false,
      mentionable: false
    }
  ];
  const idOf = (name: string | undefined): Id | undefined =>
    roles.find((role) => role.id !== serverId && name && bare(role.name) === bare(name))?.id;
  // Answers to the questions at the door are roles too.
  for (const option of (entry.questions ?? []).flatMap(({ options }) => options))
    if (!idOf(option))
      roles.splice(-1, 0, {
        id: newId('role'),
        name: option,
        color: null,
        permissions: [],
        hoist: false,
        mentionable: false
      });
  const people = knownOf(entry);
  const free = roles.slice(2, -1).filter(({ permissions, hoist }) => !permissions.length && !hoist);

  setServer(serverId, (s) => {
    s.roles = roles;
    s.rules = entry.rules;
    const inCharge = s.members[myId()]?.roleIds.includes(admin.id);
    for (const [id, member] of Object.entries(s.members)) {
      if (id === myId()) {
        member.roleIds = inCharge
          ? [admin.id]
          : member.roleIds.filter((role) => roles.some((r) => r.id === role));
        continue;
      }
      // Until now somebody had to be the owner and keep order; from here on others do.
      const r = rng(`role:${id}`);
      member.roleIds = free.length && r.chance(0.55) ? [r.pick(free).id] : [];
    }
    people.forEach((actor, i) => {
      const { who, role } = entry.people![i];
      const base = who === 'staff' ? admin.id : who === 'moderator' ? moderator.id : undefined;
      const own = idOf(role);
      const special = own && roles.find(({ id }) => id === own);
      const mayHold = special && (who !== 'regular' || (!special.hoist && !special.permissions.length));
      s.members[actor.id] = {
        roleIds: [...new Set([base, mayHold ? own : undefined].filter((id) => id !== undefined))],
        joinedAt: joinedAt(actor.id, server.createdAt, now)
      };
    });
    const boss = people[entry.people!.findIndex(({ who }) => who === 'staff')];
    if (boss && s.ownerId !== myId()) s.ownerId = boss.id;
  });
  guilds.set((s) => {
    for (const channel of Object.values(s.channels))
      if (
        channel.serverId === serverId &&
        !staying.has(channel.id) &&
        !(channel.kind === 'thread' && channel.parentId && staying.has(channel.parentId))
      )
        delete s.channels[channel.id];
    for (const channel of all) s.channels[channel.id] = channel;
  });
  const gone = before.filter(({ id }) => !serverHas(id));
  if (gone.length)
    messages.set((s) => {
      for (const { id } of gone) delete s.byChannel[id];
    });
  setMe((m) => {
    for (const { id } of gone) delete m.read[id];
    for (const { id } of all) m.read[id] ??= now;
  });
  settleHouse(serverId);
}
const serverHas = (channelId: Id): boolean => !!guilds.get().channels[channelId];

/* ----------------------------------------------------- entering --------------------------------------------------- */

export type Entered = { ok: true; server: Server; path: string } | { ok: false; why: 'banned' | 'gone' };

/** One tap: the player is in, whatever is known about the place so far. The rest arrives while they read the rules. */
export function enterReal(real: RealServer): Entered {
  const entry = realEntry(real);
  const copy = joinedCopy(real);
  if (copy?.bans.some(({ userId }) => userId === myId())) return { ok: false, why: 'banned' };
  const isNew = !copy?.members[myId()];
  const server = joinPublic(entry.id);
  if (!server) return { ok: false, why: 'gone' };
  if (isNew) {
    if (entry.written && !copy) furnish(server.id, entry);
    const first = channelsOf(server.id).find(({ kind }) => kind !== 'category' && kind !== 'voice');
    if (first) setMe((m) => void (m.lastChannel[server.id] = first.id));
    settleHouse(server.id);
  }
  void describe(entry.id);
  const here = serverOf(server.id) ?? server;
  return { ok: true, server: here, path: `/channels/${here.id}/${firstChannel(here)?.id ?? ''}` };
}

/* ---------------------------------------------- who runs the organisation ----------------------------------------- */

/** The one mind behind the organisation, where the directory or somebody in this world has met it. */
export function orgBehind(entry: PublicServer | undefined): Actor | undefined {
  if (!entry?.org) return undefined;
  const org = findOrg(entry.org);
  return org ? orgActor(org) : getActor(`org:${entry.org}`);
}

/** Whoever runs the company in this world runs its server too, and stops doing so when they no longer do. */
export function settleHouse(serverId: Id): void {
  const server = serverOf(serverId);
  const entry = publicServer(server?.catalogueId);
  const member = server?.members[myId()];
  if (!server || !entry?.org || !member) return;
  const top = server.roles[0];
  if (!top.permissions.includes('administrator')) return;
  const org = orgBehind(entry);
  const inCharge = !!org && (controls(org.id) || !!activeSeat(org.id));
  const has = member.roleIds.includes(top.id);
  if (inCharge === has) return;
  setServer(serverId, (s) => {
    const me = s.members[myId()];
    me.roleIds = inCharge ? [top.id, ...me.roleIds] : me.roleIds.filter((id) => id !== top.id);
    if (inCharge) delete me.pending;
  });
}
const settleAll = (): void => {
  for (const { id, catalogueId } of Object.values(guilds.get().servers))
    if (catalogueId?.startsWith('real-')) settleHouse(id);
};

/* ------------------------------------------------- what they know there ------------------------------------------- */

const briefs = new Map<string, { at: number; text: string }>();
/** What staff and regulars know about the organisation: its real posts, news and models, and what it did in this world. */
export const briefOf = (entry: PublicServer | undefined): string =>
  (entry?.real && briefs.get(entry.id)?.text) || '';

/** Looks it up, at most every few hours. Bounded: a conversation does not wait for a slow newspaper. */
export async function learnAbout(entry: PublicServer): Promise<void> {
  if (!entry.org || Date.now() - (briefs.get(entry.id)?.at ?? 0) < 3 * HOUR) return;
  const agency = tryService('agency');
  const work = (async () => {
    const actor = orgBehind(entry) ?? (await agency?.meet(entry.org!)) ?? undefined;
    if (!actor) return;
    const known = await agency?.dossier(actor.id);
    briefs.set(entry.id, { at: Date.now(), text: (known ?? '').slice(0, 2600) });
  })().catch(() => undefined);
  await Promise.race([work, new Promise((resolve) => setTimeout(resolve, 6 * SECOND))]);
}

/** What the player means to the organisation: partnership, quarrel, seat. Only what is public or what it took part in. */
export function reputationIn(entry: PublicServer | undefined): string[] {
  const actor = orgBehind(entry);
  if (!actor) return [];
  const notes = actor.relation.notes.slice(-3).map(({ text }) => text.slice(0, 220));
  return [
    ...new Set([
      ...notes,
      ...recall({ actorId: actor.id, about: actor.name, limit: 4 }).map((l) => l.slice(0, 220))
    ])
  ].slice(0, 6);
}

/** Once a day the numbers, the name and the picture are read again, when somebody looks. */
export function renew(entry: PublicServer): void {
  if (entry.real && !isFresh(entry.real))
    void readInvite(entry.real.code).then((answer) => {
      // A code that was given to somebody else leads elsewhere now. This one stays what it was.
      if (answer.ok && answer.server.id === entry.real?.id) realEntry(answer.server);
    });
}

export const startPlaces = (): Unsubscribe[] => {
  settleAll();
  return [bus.on('holding.changed', settleAll)];
};

/** An answer at the door, or in "Channels & Roles". Only roles without any power can be taken like this. */
export function pickRole(serverId: Id, name: string, on: boolean): void {
  setServer(serverId, (s) => {
    const role = s.roles.find((one) => one.id !== s.id && one.name.toLowerCase() === name.toLowerCase());
    const member = s.members[myId()];
    if (!role || role.permissions.length || !member) return;
    member.roleIds = on
      ? [...new Set([...member.roleIds, role.id])]
      : member.roleIds.filter((id) => id !== role.id);
  });
}
