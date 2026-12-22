import { createSlice } from '@/kernel/slice';
import { DAY } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import { LISTED } from './listed';
import type { MirrorDiscordServer } from '@/contracts/mirror';

/*
 * Servers of the real Discord, as its public invite preview describes them: name, pictures and numbers are Discord's.
 * Everybody who talks in them is invented, see place.ts.
 */

export interface RealServer extends Omit<MirrorDiscordServer, 'adult'> {
  /** Real time at which it was read. */
  at: number;
}

/** Cards of the discovery page come from here at once, also without a connection. */
const KEPT = 260;
interface Cards {
  byCode: Record<string, RealServer | undefined>;
}
export const realServers = createSlice('discord.real', (): Cards => ({ byCode: {} }), {
  version: 2,
  // Until version 2 these were pictures to look at, without what is needed to enter. They are read again.
  migrate: (): Cards => ({ byCode: {} })
});

/**
 * The code in whatever somebody pastes: 'https://discord.gg/openai', 'www.discord.com/invite/openai?event=1',
 * 'discord.gg/openai/' or only 'openai'. Null when it cannot be an invite.
 */
export function codeOf(text: string): string | null {
  const plain = text
    .trim()
    .replace(/^<|>$/g, '')
    .replace(/^https?:\/\//i, '')
    .replace(/^(?:www|canary|ptb)\./i, '');
  const linked =
    /^(?:discord\.gg(?:\/invite)?|discord(?:app)?\.com\/invite|dsc\.gg|discord\.me)\/([^\s/?#]+)/i.exec(
      plain
    );
  const code = linked ? decoded(linked[1]) : plain.replace(/\/+$/, '');
  return /^[\p{L}\p{N}_-]{2,100}$/u.test(code) ? code : null;
}
function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export type Invitation =
  | { ok: true; server: RealServer }
  /** `invalid`: expired or never existed. `adult`: marked 18+ by Discord. `offline`: nobody could be asked. */
  | { ok: false; why: 'invalid' | 'adult' | 'offline' };

export const isFresh = (server: RealServer | undefined): boolean =>
  !!server && Math.abs(Date.now() - server.at) < DAY;

const running = new Map<string, Promise<Invitation>>();

/** What an invite leads to. Known ones answer from memory for a day, and for longer while nobody can be asked. */
export function readInvite(text: string): Promise<Invitation> {
  const code = codeOf(text);
  if (!code) return Promise.resolve({ ok: false, why: 'invalid' });
  const known = remembered(code);
  if (known && isFresh(known)) return Promise.resolve({ ok: true, server: known });
  const before = running.get(code);
  if (before) return before;
  const asked = (async (): Promise<Invitation> => {
    const answer = await mirror.discordInvite(code).catch(() => null);
    if (!answer) return known ? { ok: true, server: known } : { ok: false, why: 'offline' };
    if ('missing' in answer) return { ok: false, why: 'invalid' };
    const { adult, ...rest } = answer;
    if (adult) return { ok: false, why: 'adult' };
    const server: RealServer = { ...rest, at: Date.now() };
    realServers.set((s) => {
      s.byCode[code.toLowerCase()] = server;
      const codes = Object.keys(s.byCode);
      if (codes.length > KEPT)
        for (const old of codes
          .sort((a, b) => (s.byCode[a]?.at ?? 0) - (s.byCode[b]?.at ?? 0))
          .slice(0, codes.length - KEPT))
          delete s.byCode[old];
    });
    return { ok: true, server };
  })().finally(() => running.delete(code));
  running.set(code, asked);
  return asked;
}

/** Codes of random invites are case sensitive, so another spelling only counts when it is the server's own address. */
function remembered(code: string): RealServer | undefined {
  const known = realServers.get().byCode[code.toLowerCase()];
  return known && (known.code === code || known.code.toLowerCase() === code.toLowerCase() || isListed(code))
    ? known
    : undefined;
}
const isListed = (code: string): boolean => LISTED.some((one) => one.code === code.toLowerCase());

/* --------------------------------------------- a page full of cards ----------------------------------------------- */

/** Discord answers a slow visitor for as long as they like, and turns a fast one away. */
const PAUSE = 450;
const queue: string[] = [];
let working = false;

/** Cards that came into view: read one after the other, the last ones seen first. */
export function wantCards(codes: string[]): void {
  for (const code of codes) {
    const at = queue.indexOf(code);
    if (at >= 0) queue.splice(at, 1);
    if (!isFresh(realServers.get().byCode[code])) queue.push(code);
  }
  if (!working) void work();
}
async function work(): Promise<void> {
  working = true;
  let refused = 0;
  try {
    while (queue.length && isOnline() && refused < 3) {
      const answer = await readInvite(queue.pop()!);
      // Three times nothing in a row is a closed door, not a bad moment.
      refused = !answer.ok && answer.why === 'offline' ? refused + 1 : 0;
      await new Promise((resolve) => setTimeout(resolve, PAUSE));
    }
  } finally {
    queue.length = 0;
    working = false;
  }
}
