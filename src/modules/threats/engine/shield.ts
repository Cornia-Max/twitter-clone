import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { threats } from './state';
import type { Shield } from '@/contracts/security';

const PROXIES = /(^|\.)(ns\.cloudflare\.com|fastly\.net|akam\.net|edgesuite\.net|sucuri\.net)\.?$/i;

/** What stands in front of a host: what was switched on, and what its nameservers say. */
export function shieldOf(host: string): Shield {
  const wanted = host.toLowerCase();
  const { shields } = threats.get();
  const domain = tryService('web')
    ?.domains()
    .find(({ name }) => wanted === name || wanted.endsWith(`.${name}`));
  const set = shields[wanted] ?? (domain && shields[domain.name]) ?? {};
  const live = domain && clock.now() >= (domain.nameserversLiveAt ?? 0) ? domain.nameservers : [];
  return { ...set, proxy: set.proxy ?? live.some((name) => PROXIES.test(name)) };
}

export function guarded(host: string): boolean {
  const { proxy, rateLimit, challengeUntil = 0 } = shieldOf(host);
  return !!proxy || !!rateLimit || challengeUntil > clock.now();
}

export const setShield = (host: string, patch: Shield): void =>
  threats.set((s) => void (s.shields[host.toLowerCase()] = { ...s.shields[host.toLowerCase()], ...patch }));
