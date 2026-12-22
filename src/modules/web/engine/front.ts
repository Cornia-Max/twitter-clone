import type { SimRequest, SimResponse } from '@/contracts/web';
import type { Unsubscribe } from '@/contracts/common';

/**
 * What stands between visitors and a website: the firewall of the host, a proxy in front of it. Each may answer itself,
 * change the request, or add to the answer from behind.
 */
export type Front = (
  request: SimRequest,
  next: (request: SimRequest) => Promise<SimResponse>
) => Promise<SimResponse>;

/** Where a host is really answered when a front hides the server behind it; null for hosts it has nothing to do with. */
type Addresses = (host: string) => string[] | null;

const fronts: { front: Front; addresses?: Addresses }[] = [];

/** `outermost`: visitors meet it before the others. */
export function stand(
  front: Front,
  { outermost, addresses }: { outermost?: boolean; addresses?: Addresses } = {}
): Unsubscribe {
  const one = { front, addresses };
  if (outermost) fronts.unshift(one);
  else fronts.push(one);
  return () => void fronts.splice(fronts.indexOf(one), 1);
}

/** The addresses resolvers hand out for a host behind a proxy. */
export const hiddenBehind = (host: string): string[] | null =>
  fronts.reduce<string[] | null>((found, { addresses }) => found ?? addresses?.(host) ?? null, null);

export const through = (
  request: SimRequest,
  behind: (request: SimRequest) => Promise<SimResponse>
): Promise<SimResponse> =>
  fronts.reduceRight<(r: SimRequest) => Promise<SimResponse>>(
    (next, { front }) =>
      (r) =>
        front(r, next),
    behind
  )(request);

const SCRIPT =
  /curl|wget|python|httpx?\b|axios|node-fetch|undici|go-http|java\/|libwww|scrapy|zgrab|bot\b|spider/i;

const headerOf = ({ headers }: SimRequest, name: string): string =>
  Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

/** A person's browser solves the riddle of a check and keeps the cookie it gets for that. A script cannot. */
export function passedCheck(request: SimRequest, cookie: string): boolean {
  if (headerOf(request, 'cookie').includes(`${cookie}=`)) return true;
  return request.origin === 'visitor' && !SCRIPT.test(headerOf(request, 'user-agent'));
}

/** The script of a check: shows itself for some seconds, sets the cookie, and lets the page load. */
export const checkScript = (cookie: string, seconds: number): string =>
  `<script>setTimeout(function(){document.cookie=${JSON.stringify(`${cookie}=1; path=/; max-age=3600`)};location.reload()},${seconds * 1000})</script>`;

/** Who asks, as far as a server can tell: everything on the player's own devices comes from one address. */
export const clientOf = (request: SimRequest): string =>
  headerOf(request, 'x-real-ip') || (request.origin === 'visitor' ? 'visitor' : 'home');

export class Limiter {
  private readonly seen = new Map<string, number[]>();
  /** Seconds until the next request of this client is let through; 0 when this one is. */
  wait(client: string, limit: number, windowMs: number, now: number): number {
    const recent = (this.seen.get(client) ?? []).filter((at) => now - at < windowMs);
    if (recent.length >= limit) {
      this.seen.set(client, recent);
      return Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
    }
    this.seen.set(client, [...recent, now]);
    if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value!);
    return 0;
  }
}
