import type { Id } from '@/contracts/common';

export type Route =
  | { at: 'home' }
  | { at: 'login' }
  | { at: 'register' }
  | { at: 'invite'; code: string }
  | { at: 'store' }
  | { at: 'discover' }
  | { at: 'inbox' }
  | { at: 'you' }
  | { at: 'me' }
  | { at: 'friends'; tab?: string }
  | { at: 'actor'; actorId: Id }
  | { at: 'dm'; channelId: Id; messageId?: Id }
  | { at: 'server'; serverId: Id; channelId?: Id; messageId?: Id };

/** Where an accepted invite leads. */
const INSIDE = /^\/(channels\/|(login|register)(\?|$)|invite\/)/;

/** Every address of discord.com and discord.gg that works here. */
export function routeOf(path: string, host = 'discord.com'): Route {
  const parts = path.split(/[?#]/)[0].split('/').filter(Boolean).map(decode);
  // discord.gg/<code> and nothing else. Once inside, the page goes on under the same host.
  if (host === 'discord.gg' && !INSIDE.test(path))
    return parts[0] ? { at: 'invite', code: parts[0] } : { at: 'home' };
  const [a, b, c, d] = parts;
  switch (a) {
    case 'login':
    case 'register':
    case 'store':
    case 'discover':
    case 'inbox':
    case 'you':
      return { at: a };
    case 'invite':
      return b ? { at: 'invite', code: b } : { at: 'home' };
    case 'servers':
      return { at: 'discover' };
    case 'nitro':
      return { at: 'store' };
    case 'channels':
      if (!b) return { at: 'me' };
      if (b !== '@me') return { at: 'server', serverId: b, channelId: c, messageId: d };
      if (!c) return { at: 'me' };
      if (c === 'friends') return { at: 'friends', tab: d };
      if (c === 'actor') return d ? { at: 'actor', actorId: d } : { at: 'me' };
      return { at: 'dm', channelId: c, messageId: d };
    default:
      return { at: 'home' };
  }
}
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}
/** Where to go after signing in. Only addresses inside Discord. */
export function nextOf(path: string): string | null {
  const next = new URLSearchParams(path.split('?')[1] ?? '').get('next');
  return next && /^\/(channels|invite|store|discover)\b/.test(next) ? next : null;
}
