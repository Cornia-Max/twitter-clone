import { useEffect, useState } from 'react';
import { joinPublic, publicServers } from '../engine/catalogue';
import { heldUp, levers } from '@/world/levers';
import { findOrg } from '@/world/orgs';
import { describe, enterReal, joinedCopy, realEntry } from '../engine/place';
import { codeOf, readInvite, realServers } from '../engine/real';
import { firstChannel, joinServer, serverByInvite } from '../engine/servers';
import { guilds, myId, serverOf } from '../engine/state';
import type { PublicServer } from '../engine/catalogue';
import type { Invitation, RealServer } from '../engine/real';
import type { Server } from '../engine/types';
import type { Shell } from './kit';

/*
 * Whatever an invite leads to: a server of this world, an invented community, or one of the real Discord. Everything the
 * player can tap on, page, card in a chat, dialog or discovery, goes through here.
 */

export type Refusal = Extract<Invitation, { ok: false }>['why'] | 'banned';
export const REFUSALS: Record<Refusal, string> = {
  invalid: 'The invite is invalid or has expired.',
  adult: 'Discord marks this server as 18+. It cannot be joined here.',
  offline: 'Discord could not be reached. Check your connection and try again.',
  banned: 'You are banned from this server.'
};

export interface Invited {
  /** Null while Discord is being asked. */
  state: 'ready' | 'loading' | Refusal;
  /** The player's copy, joined or not. */
  server?: Server;
  entry?: PublicServer;
  real?: RealServer;
}

const inventedBy = (code: string): PublicServer | undefined =>
  publicServers().find(({ vanity, real }) => !real && vanity.toLowerCase() === code.toLowerCase());

/** `soon`: somebody is about to enter, so what the place is like is worked out while they look at the card. */
export function useInvite(text: string, options: { soon?: boolean; attempt?: number } = {}): Invited {
  const { soon, attempt = 0 } = options;
  const code = codeOf(text) ?? '';
  levers.use((s) => s.holds);
  guilds.use((s) => s.servers);
  const [answer, setAnswer] = useState<{ code: string; attempt: number; result: Invitation } | null>(null);
  const own = code ? serverByInvite(code) : undefined;
  const entry = own ? undefined : inventedBy(code);
  const known = realServers.use((s) => s.byCode[code.toLowerCase()]);
  const elsewhere = !!code && (!own || !!own.catalogueId?.startsWith('real-')) && !entry;
  useEffect(() => {
    if (!elsewhere) return;
    let alive = true;
    void readInvite(code).then((result) => {
      if (!alive) return;
      setAnswer({ code, attempt, result });
      if (result.ok && soon) void describe(realEntry(result.server).id);
    });
    return () => {
      alive = false;
    };
  }, [code, elsewhere, soon, attempt]);
  if (own && !own.catalogueId?.startsWith('real-')) return { state: refusalOf(own) ?? 'ready', server: own };
  if (entry) return { state: 'ready', entry };
  if (!code) return { state: 'invalid' };
  const result = answer?.code === code && answer.attempt === attempt ? answer.result : null;
  if (result && !result.ok && !own) return { state: result.why };
  const real = result?.ok ? result.server : known;
  const copy = real ? joinedCopy(real) : own;
  if (!real && !copy) return { state: 'loading' };
  if (real && isLocked(realEntry(real))) return { state: 'invalid' };
  return { state: refusalOf(copy) ?? 'ready', server: copy, real };
}
const refusalOf = (server: Server | undefined): 'banned' | undefined =>
  server?.bans.some(({ userId }) => userId === myId()) ? 'banned' : undefined;

/** Discord has disabled the server of a company: its invites lead nowhere. */
const isLocked = (entry: PublicServer): boolean => {
  const domain = entry.org && (findOrg(entry.org)?.domain ?? entry.org);
  return !!domain && !!heldUp('server', domain);
};

export type Accepted = { ok: true; path: string } | { ok: false; why: Refusal };

/** Takes the player in at once. Doing it twice only leads there again. */
export async function acceptInvite(text: string): Promise<Accepted> {
  const code = codeOf(text);
  if (!code) return { ok: false, why: 'invalid' };
  const own = serverByInvite(code);
  if (own && refusalOf(own)) return { ok: false, why: 'banned' };
  if (own) {
    joinServer(own.id);
    return arrived(own);
  }
  const entry = inventedBy(code);
  if (entry) return enterEntry(entry);
  const answer = await readInvite(code);
  if (!answer.ok) return answer;
  if (isLocked(realEntry(answer.server))) return { ok: false, why: 'invalid' };
  const entered = enterReal(answer.server);
  return entered.ok ? entered : { ok: false, why: entered.why === 'banned' ? 'banned' : 'invalid' };
}

export function enterEntry(entry: PublicServer): Accepted {
  if (entry.real) {
    const entered = enterReal(entry.real);
    return entered.ok ? entered : { ok: false, why: entered.why === 'banned' ? 'banned' : 'invalid' };
  }
  const server = joinPublic(entry.id);
  if (!server) return { ok: false, why: 'invalid' };
  return refusalOf(server) ? { ok: false, why: 'banned' } : arrived(server);
}
const arrived = (server: Server): Accepted => {
  const now = serverOf(server.id) ?? server;
  return { ok: true, path: `/channels/${now.id}/${firstChannel(now)?.id ?? ''}` };
};

/** The channels of the server an address lies in. On a phone that is where the way back from a channel leads. */
export const homeOf = (path: string): string => /^\/channels\/[^/?]+/.exec(path)?.[0] ?? path;

/** Into a server from any other screen. */
export function goInside({ go, narrow, path: here }: Shell, path: string): void {
  if (narrow && homeOf(here) !== homeOf(path)) go(homeOf(path));
  go(path);
}
