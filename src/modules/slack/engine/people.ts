import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { actors, getActor } from '@/world/actors';
import { jobNow } from '@/world/hands';
import { localTime } from '@/world/orgs';
import { getPlayer, playerName, player } from '@/world/player';
import { ME } from './types';
import { slack, wsOf } from './state';
import type { Profile, UserId, Workspace } from './types';
import type { Actor } from '@/contracts/actors';
import type { Id, Ms, Provenance } from '@/contracts/common';

export interface User {
  id: UserId;
  name: string;
  /** 'maya.chen', how somebody is mentioned. */
  handle: string;
  avatarUrl?: string;
  title?: string;
  department?: string;
  email?: string;
  isMe: boolean;
  isTool: boolean;
  /** Brand of a tool. */
  brand?: string;
  /** Works there and can get in. */
  active: boolean;
  profile: Profile;
  provenance: Provenance;
  actor?: Actor;
}

const handleOf = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '.')
    .replace(/^\.|\.$/g, '') || 'member';

interface Colleague {
  actorId: Id;
  title: string;
  department: string;
  lead: boolean;
}
/** Who works there today and can get into Slack. */
export const staffOf = (ws: Pick<Workspace, 'id' | 'removed'>): Colleague[] =>
  (tryService('hq')?.staff(ws.id) ?? []).filter(
    ({ actorId }) => !ws.removed.includes(actorId) && getActor(actorId)
  );

export function userOf(ws: Workspace | undefined, id: UserId): User {
  const base = { isMe: false, isTool: false, active: true, profile: ws?.profiles[id] ?? {} };
  if (id === ME) {
    const holding = ws && tryService('hq')?.inside(ws.id);
    return {
      ...base,
      id,
      name: playerName(),
      handle: handleOf(playerName()),
      avatarUrl: getPlayer()?.avatarUrl,
      title: ws?.me.office ?? (holding?.own ? 'Founder' : 'Chief Executive Officer'),
      isMe: true,
      profile: { ...ws?.me, zone: getPlayer()?.home.timezone },
      provenance: 'player'
    };
  }
  const tool = ws?.tools[id];
  if (tool || id.startsWith('app:'))
    return {
      ...base,
      id,
      name: tool?.name ?? id.slice(4),
      handle: handleOf(tool?.name ?? id.slice(4)),
      isTool: true,
      brand: tool?.brand,
      provenance: 'system'
    };
  const actor = getActor(id);
  const job = ws && staffOf(ws).find(({ actorId }) => actorId === id);
  return {
    ...base,
    id,
    name: actor?.name ?? 'Deactivated account',
    handle: handleOf(actor?.name ?? 'deactivated'),
    avatarUrl: actor?.avatarUrl,
    title: job?.title ?? actor?.occupation?.split(' at ')[0],
    department: job?.department,
    email: actor?.handles.email,
    active: !!job,
    provenance: actor?.real ? 'simulated' : 'fictional',
    actor
  };
}

/** Draws them again when they change. */
export function useUser(wsId: Id, id: UserId): User {
  actors.use((s) => ({ actor: s.byId[id] }));
  player.use((s) => ({ me: s.me }));
  const { w } = slack.use((s) => ({ w: s.byId[wsId] }));
  return userOf(w, id);
}

/* ----------------------------------------------- where and when they work ---------------------------------------- */

const NEAR: [RegExp, string][] = [
  [
    /san francisco|los angeles|seattle|portland|vancouver|oakland|palo alto|, ca\b|california/i,
    'America/Los_Angeles'
  ],
  [/austin|houston|chicago|dallas|, tx\b/i, 'America/Chicago'],
  [/denver|phoenix|salt lake/i, 'America/Denver'],
  [/new york|brooklyn|boston|washington|atlanta|miami|toronto|montreal/i, 'America/New_York'],
  [/kingston|jamaica|montego/i, 'America/Jamaica'],
  [/london|manchester|dublin|edinburgh|lisbon/i, 'Europe/London'],
  [/berlin|munich|paris|madrid|amsterdam|zurich|zürich|stockholm|warsaw|milan|rome|vienna/i, 'Europe/Berlin'],
  [/bengaluru|bangalore|mumbai|delhi|hyderabad|pune|india/i, 'Asia/Kolkata'],
  [/beijing|shanghai|hangzhou|shenzhen|china/i, 'Asia/Shanghai'],
  [/singapore|taipei|manila|kuala lumpur/i, 'Asia/Singapore'],
  [/tokyo|osaka|japan|seoul|korea/i, 'Asia/Tokyo'],
  [/sydney|melbourne/i, 'Australia/Sydney'],
  [/tel aviv/i, 'Asia/Jerusalem'],
  [/dubai|abu dhabi/i, 'Asia/Dubai'],
  [/são paulo|sao paulo/i, 'America/Sao_Paulo'],
  [/lagos/i, 'Africa/Lagos'],
  [/nairobi/i, 'Africa/Nairobi']
];
/** An address of the time zone database, or nothing. */
export function realZone(zone: string | undefined | null): string | undefined {
  if (!zone?.includes('/')) return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}
export const zoneOf = (ws: Workspace, id: UserId): string => {
  if (id === ME) return getPlayer()?.home.timezone ?? 'UTC';
  const place = getActor(id)?.location ?? '';
  return (
    ws.profiles[id]?.zone ??
    NEAR.find(([pattern]) => pattern.test(place))?.[1] ??
    getPlayer()?.home.timezone ??
    'America/New_York'
  );
};

/** When they start and stop, on their own clock. Everybody is a little different, always in the same way. */
export function shiftOf(id: UserId): { from: number; to: number } {
  const r = rng(`shift:${id}`);
  const from = r.pick([8, 8.5, 9, 9, 9.5, 10, 10.5]);
  return { from, to: from + r.pick([8, 8.5, 9, 9]) };
}
export function atWork(ws: Workspace, id: UserId, at: Ms = clock.now()): boolean {
  const { hour, weekday } = localTime(zoneOf(ws, id), at);
  const { from, to } = shiftOf(id);
  return weekday >= 1 && weekday <= 5 && hour >= from && hour < to;
}
export function awake(ws: Workspace, id: UserId, at: Ms = clock.now()): boolean {
  const { hour } = localTime(zoneOf(ws, id), at);
  const late = hash(`owl:${id}`) % 3;
  return hour >= 7 || hour < late * 0.7;
}
/** When they next look at Slack because it is a working day. */
export function nextShift(ws: Workspace, id: UserId, at: Ms): Ms {
  for (let t = at; t < at + 5 * 24 * HOUR; t += 10 * MINUTE) if (atWork(ws, id, t)) return t;
  return at + 24 * HOUR;
}

/** The green dot. At work nearly always, in the evening now and then, never asleep. */
export function isActive(ws: Workspace, id: UserId, at: Ms = clock.now()): boolean {
  if (id === ME) return !ws.me.away;
  if (id.startsWith('app:')) return true;
  if (jobNow(id)) return true;
  if (!awake(ws, id, at)) return false;
  const r = rng(`presence:${id}:${Math.floor(at / (25 * MINUTE))}`);
  return r.chance(atWork(ws, id, at) ? 0.88 : 0.16);
}
/** Would see a message within minutes. */
export const around = (ws: Workspace, id: UserId, at?: Ms): boolean =>
  atWork(ws, id, at) || isActive(ws, id, at);

export const zoneName = (zone: string, at: Ms): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
    .format(at)
    .replace(/\u202f/g, ' ');

/** Somebody who can be written to, by what is typed after an @. */
export function findMember(wsId: Id, typed: string): User | undefined {
  const ws = wsOf(wsId);
  if (!ws) return undefined;
  const wanted = handleOf(typed);
  const all = [ME, ...staffOf(ws).map(({ actorId }) => actorId)].map((id) => userOf(ws, id));
  return (
    all.find(({ handle }) => handle === wanted) ??
    // A first name is enough when nobody else has it.
    ((found) => (found.length === 1 ? found[0] : undefined))(
      all.filter(({ handle }) => handle.split('.')[0] === wanted)
    )
  );
}
