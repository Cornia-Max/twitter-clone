import ipaddr from 'ipaddr.js';
import { isPublicAddress } from './guard';
import type { NextApiRequest, NextApiResponse } from 'next';

/* Who may ask how often. A deployment has an address anybody can find, and must not become a proxy for strangers. */

/** Whole pages and files, as many as a person or a script in the terminal needs; and everything else. */
const ALLOWANCE = {
  documents: { burst: 90, perSecond: 3 },
  answers: { burst: 500, perSecond: 15 }
};
const buckets = new Map<string, { tokens: number; at: number }>();
const MOST_BUCKETS = 5000;

/**
 * The address a request came from. Without a proxy in front it is the socket's, and X-Forwarded-For is only what the
 * visitor claims; behind one the last entry is what the proxy saw. Undefined inside our own network.
 */
export function visitorOf(req: Pick<NextApiRequest, 'headers' | 'socket'>): string | undefined {
  const forwarded = [req.headers['x-forwarded-for'] ?? []].flat().join(',').split(',').at(-1);
  const address = [req.socket?.remoteAddress, forwarded]
    .map((candidate) => (candidate ?? '').trim().replace(/^::ffff:/i, ''))
    .find(isPublicAddress);
  // One connection usually has a whole /64 of IPv6 to itself.
  return address?.includes(':') ? ipaddr.parse(address).toByteArray().slice(0, 8).join('.') : address;
}

function mayAsk(visitor: string, kind: keyof typeof ALLOWANCE, now: number): boolean {
  const { burst, perSecond } = ALLOWANCE[kind];
  const key = `${kind}|${visitor}`;
  const last = buckets.get(key);
  const tokens = last ? Math.min(burst, last.tokens + ((now - last.at) / 1000) * perSecond) : burst;
  buckets.delete(key);
  buckets.set(key, { tokens: Math.max(0, tokens - 1), at: now });
  if (buckets.size > MOST_BUCKETS) buckets.delete(buckets.keys().next().value!);
  return tokens >= 1;
}

export type Refusal = { status: 403 | 405 | 429; error: 'method' | 'cross-site' | 'framed-only' | 'busy' };

/** Why a request is not answered, if it is not. `document`: it wants a whole page or file from anywhere. */
export function refusal(req: NextApiRequest, document = false, now = Date.now()): Refusal | undefined {
  if (req.method !== 'GET' && req.method !== 'HEAD') return { status: 405, error: 'method' };
  const site = req.headers['sec-fetch-site'];
  // Other websites do not get to use this as their proxy. Browsers name themselves wherever the connection is secure.
  const secure = [req.headers['x-forwarded-proto'] ?? []].flat().join(',').startsWith('https');
  if (site === 'cross-site' || (document && secure && !site)) return { status: 403, error: 'cross-site' };
  // A copy of a real page belongs into the browser of the phone. On its own, behind a link somebody sent, it would
  // look like the real one at the wrong address.
  if (document && req.headers['sec-fetch-dest'] === 'document') return { status: 403, error: 'framed-only' };
  const visitor = visitorOf(req);
  return visitor && !mayAsk(visitor, document ? 'documents' : 'answers', now)
    ? { status: 429, error: 'busy' }
    : undefined;
}

export function turnAway(res: NextApiResponse, { status, error }: Refusal): void {
  if (status === 405) res.setHeader('Allow', 'GET, HEAD');
  if (status === 429) res.setHeader('Retry-After', '10');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ error });
}
