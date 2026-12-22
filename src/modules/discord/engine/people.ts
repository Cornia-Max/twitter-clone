import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { accountsState } from '@/world/accounts';
import { actors, getActor, rememberActor } from '@/world/actors';
import { activeEmployees, companies } from '@/world/company';
import { persona } from '@/world/personas';
import { getPlayer } from '@/world/player';
import { meOf, mine, SERVICE } from './state';
import { APPS } from './apps';
import type { Server, Status, UserId } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Provenance } from '@/contracts/common';

/** How anyone is drawn: name, picture, colour. */
export interface User {
  id: UserId;
  name: string;
  username: string;
  avatarUrl?: string;
  accent: string;
  isPlayer: boolean;
  isApp: boolean;
  provenance: Provenance;
  actor?: Actor;
}

const ACCENTS = [
  '#5865f2',
  '#3d9e60',
  '#ca7d33',
  '#d83a82',
  '#b4567d',
  '#4f7bd9',
  '#7a5af0',
  '#c7493a',
  '#2c8f94'
];
export const accentOf = (seed: string): string => ACCENTS[hash(seed) % ACCENTS.length];

/** People of a public server exist before they ever say something; they are only stored once they do. */
const cast = new Map<Id, Actor>();
export function castMember(seed: string): Actor {
  const actor = persona(seed);
  if (!cast.has(actor.id)) cast.set(actor.id, actor);
  return actor;
}
/** Invented people who speak as staff of a real organisation: their words carry the mark of simulated ones. */
const spokespeople = new Set<Id>();
/** Somebody made for one server: `known` overrides what their seed says. */
export function castAs(seed: string, known: Partial<Actor>, speaksForOrg = false): Actor {
  const drawn = persona(seed);
  const actor = { ...drawn, ...known, handles: { ...drawn.handles, ...known.handles } };
  if (speaksForOrg) spokespeople.add(actor.id);
  if (!cast.has(actor.id)) cast.set(actor.id, actor);
  return actor;
}
export const actorOf = (id: UserId): Actor | undefined => getActor(id) ?? cast.get(id);
/** Someone the player deals with is remembered by the world from then on. */
export function keepActor(id: UserId): Actor | undefined {
  const known = getActor(id);
  if (known) return known;
  const fresh = cast.get(id);
  return fresh && rememberActor(fresh);
}

const discordName = (actor: Actor): string =>
  actor.handles.discord ??
  (actor.handles.x ?? actor.name)
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '')
    .slice(0, 32);

export function userOf(id: UserId): User {
  const login = accountsState.get().accounts[id];
  if (login?.service === SERVICE)
    return {
      id,
      name: login.displayName || login.username || 'You',
      username: login.username ?? '',
      avatarUrl: login.avatarUrl,
      accent: meOf(id).accent ?? '#5865f2',
      isPlayer: true,
      isApp: false,
      provenance: 'player'
    };
  const app = APPS[id];
  if (app)
    return {
      id,
      name: app.name,
      username: app.id,
      avatarUrl: app.iconUrl,
      accent: app.color,
      isPlayer: false,
      isApp: true,
      provenance: 'system'
    };
  const actor = actorOf(id);
  if (!actor)
    return {
      id,
      name: 'Deleted User',
      username: 'deleted_user',
      accent: '#5f606a',
      isPlayer: false,
      isApp: false,
      provenance: 'system'
    };
  return {
    id,
    name: actor.name,
    username: discordName(actor),
    avatarUrl: actor.avatarUrl,
    accent: accentOf(id),
    isPlayer: false,
    isApp: false,
    provenance: actor.real || spokespeople.has(id) ? 'simulated' : 'fictional',
    actor
  };
}

/** Re-renders when that person changes (avatar, name, account). */
export function useUser(id: UserId): User {
  accountsState.use((s) => ({ account: s.accounts[id] }));
  actors.use((s) => ({ actor: s.byId[id] }));
  mine.use((s) => ({ accent: s.byId[id]?.accent }));
  return userOf(id);
}

/** The nickname they carry in a server, or their display name. */
export const nameIn = (server: Pick<Server, 'members'> | undefined, id: UserId): string =>
  server?.members[id]?.nick || userOf(id).name;

/** Colour of the highest coloured role. */
export const colorIn = (
  server: Pick<Server, 'members' | 'roles'> | undefined,
  id: UserId
): string | undefined => {
  const held = server?.members[id]?.roleIds;
  return (
    (held?.length && server?.roles.find(({ id: role, color }) => color && held.includes(role))?.color) ||
    undefined
  );
};

/* ----------------------------------------------- where and when they live ---------------------------------------- */

const ZONES: [RegExp, string][] = [
  [/lagos|accra/i, 'Africa/Lagos'],
  [/são paulo|sao paulo|brazil/i, 'America/Sao_Paulo'],
  [/buenos aires/i, 'America/Argentina/Buenos_Aires'],
  [/berlin|paris|madrid|milan|warsaw|stockholm|oslo|amsterdam|germany|france/i, 'Europe/Berlin'],
  [/kyiv|cairo|cape town/i, 'Europe/Kyiv'],
  [/istanbul|nairobi/i, 'Africa/Nairobi'],
  [/london|leeds|dublin|lisbon|uk\b/i, 'Europe/London'],
  [/bengaluru|pune|mumbai|delhi|hyderabad|india/i, 'Asia/Kolkata'],
  [/karachi/i, 'Asia/Karachi'],
  [/dhaka/i, 'Asia/Dhaka'],
  [/jakarta|hanoi|bangkok/i, 'Asia/Jakarta'],
  [/manila|singapore|taipei|shanghai|beijing/i, 'Asia/Singapore'],
  [/seoul|tokyo/i, 'Asia/Tokyo'],
  [/melbourne|sydney/i, 'Australia/Melbourne'],
  [/vancouver|\bsf\b|san francisco|los angeles|seattle|portland|, ca\b/i, 'America/Los_Angeles'],
  [/denver|phoenix|, co\b|, az\b/i, 'America/Denver'],
  [/austin|houston|chicago|mexico city|midwest|, tx\b|, il\b/i, 'America/Chicago'],
  [
    /brooklyn|new york|toronto|montreal|atlanta|ohio|raleigh|detroit|tampa|bogot|boston|miami|, (ny|ga|fl|nc|ma)\b/i,
    'America/New_York'
  ]
];
const HOME = 'America/New_York';

export const zoneOf = (actor: Pick<Actor, 'location'>): string =>
  ZONES.find(([pattern]) => actor.location && pattern.test(actor.location))?.[1] ??
  getPlayer()?.home.timezone ??
  HOME;

const formats = new Map<string, Intl.DateTimeFormat>();
/** Hour with fraction (0..24) and weekday (0 Sunday) on their wall. */
export function localTime(zone: string, at: Ms): { hour: number; day: number } {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric'
    });
    formats.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, value]));
  return {
    hour: Number(parts.hour) + Number(parts.minute) / 60,
    day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday)
  };
}

/** When they start and stop working, in their own time. Everyone is a little different, always in the same way. */
export function shiftOf(actorId: Id): { from: number; to: number } {
  const r = rng(`shift:${actorId}`);
  const from = r.pick([8, 8.5, 9, 9, 9.5, 10, 10.5]);
  return { from, to: from + r.pick([8, 8.5, 9, 9]) };
}
export function onShift(actor: Pick<Actor, 'id' | 'location'>, at: Ms): boolean {
  const { hour, day } = localTime(zoneOf(actor), at);
  const { from, to } = shiftOf(actor.id);
  return day >= 1 && day <= 5 && hour >= from && hour < to;
}
/** The next moment they are at work: now, later today, or Monday morning. */
export function nextShift(actor: Pick<Actor, 'id' | 'location'>, at: Ms): Ms {
  for (let t = at; t < at + 5 * 24 * HOUR; t += 10 * MINUTE) if (onShift(actor, t)) return t;
  return at + 24 * HOUR;
}

export const isEmployee = (actorId: Id): boolean => activeEmployees().some((e) => e.actorId === actorId);
export const employeeOf = (actorId: Id): ReturnType<typeof activeEmployees>[number] | undefined =>
  Object.values(companies.get().employees).find(
    (e) => e.actorId === actorId && (e.status === 'active' || e.status === 'on_leave')
  );

/**
 * Whether someone is around, from nothing but who they are and the time: asleep at night, at their desk during work if
 * they work for the player, otherwise online as often as their temperament says, in stretches of 25 minutes.
 */
export function presenceOf(id: UserId, at: Ms = clock.now()): Status {
  const login = mine.get().byId[id];
  if (login) return login.status === 'invisible' ? 'offline' : login.status;
  if (APPS[id]) return 'online';
  const actor = actorOf(id);
  if (!actor) return 'offline';
  const { hour } = localTime(zoneOf(actor), at);
  const slot = Math.floor(at / (25 * MINUTE));
  const r = rng(`presence:${id}:${slot}`);
  if (actor.kind !== 'persona') return r.chance(0.6) ? 'online' : 'idle';
  if (employeeOf(id)?.status === 'active' && onShift(actor, at))
    return r.chance(0.82) ? 'online' : r.pick(['idle', 'dnd']);
  const night = hash(`owl:${id}`) % 5;
  const asleep = hour >= 0 + night && hour < 7 + night / 2;
  const chance = (asleep ? 0.06 : 0.28 + actor.traits.activity * 0.6) * (hour >= 18 ? 1.15 : 1);
  if (!r.chance(Math.min(0.95, chance))) return 'offline';
  return r.weighted<Status>([
    { item: 'online', weight: 64 },
    { item: 'idle', weight: 24 },
    { item: 'dnd', weight: 12 }
  ]);
}
export const isAround = (id: UserId, at?: Ms): boolean => presenceOf(id, at) !== 'offline';
