import { clock } from '@/kernel/clock';
import { siteStorage } from './state';
import type { StoredCookie } from './state';

/** Cookies and localStorage the player's own browser keeps for a site. */

export function parseSetCookie(line: string): (StoredCookie & { gone: boolean }) | null {
  const [pair, ...attributes] = line.split(';');
  const eq = pair.indexOf('=');
  if (eq < 1) return null;
  const cookie: StoredCookie & { gone: boolean } = {
    name: pair.slice(0, eq).trim(),
    value: pair.slice(eq + 1).trim(),
    path: '/',
    gone: false
  };
  let maxAge: number | undefined;
  for (const attribute of attributes) {
    const [key, value = ''] = attribute.split(/=(.*)/s).map((part) => part.trim());
    const name = key.toLowerCase();
    if (name === 'path' && value.startsWith('/')) cookie.path = value;
    else if (name === 'httponly') cookie.httpOnly = true;
    else if (name === 'max-age') maxAge = Number(value);
    else if (name === 'expires' && !Number.isNaN(Date.parse(value))) cookie.expiresAt ??= Date.parse(value);
  }
  if (maxAge !== undefined && !Number.isNaN(maxAge)) cookie.expiresAt = clock.now() + maxAge * 1000;
  cookie.gone = cookie.expiresAt !== undefined && cookie.expiresAt <= clock.now();
  return cookie;
}

export function saveCookies(host: string, lines: string[], fromPage = false): void {
  siteStorage.set((s) => {
    const jar = (s.cookies[host] ??= []);
    for (const line of lines) {
      const parsed = parseSetCookie(line);
      if (!parsed) continue;
      const { gone, ...cookie } = parsed;
      const at = jar.findIndex(({ name, path }) => name === cookie.name && path === cookie.path);
      if (fromPage && (cookie.httpOnly || jar[at]?.httpOnly)) continue;
      if (at >= 0) jar.splice(at, 1);
      if (!gone) jar.push(cookie);
    }
  });
}

export function cookieHeader(host: string, path: string, options: { script?: boolean } = {}): string {
  const now = clock.now();
  return (siteStorage.get().cookies[host] ?? [])
    .filter(
      (cookie) =>
        (cookie.expiresAt ?? Infinity) > now &&
        path.startsWith(cookie.path) &&
        !(options.script && cookie.httpOnly)
    )
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ');
}

export const localData = (origin: string): Record<string, string> => siteStorage.get().local[origin] ?? {};

/** 5 MB per origin, like a browser. */
export function saveLocal(origin: string, key: string | null, value: string | null): void {
  siteStorage.set((s) => {
    if (key === null) return void delete s.local[origin];
    const data = (s.local[origin] ??= {});
    if (value === null) delete data[key];
    else if (value.length + Object.values(data).join('').length < 5_000_000) data[key] = value;
  });
}
