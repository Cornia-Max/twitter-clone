import { createHash } from 'node:crypto';
import { MirrorError } from './guard';
import { Lru } from './limits';
import { flatQuery, ROUTES, statusOf } from './routes';
import type { NextApiRequest, NextApiResponse } from 'next';

const cache = new Lru<{ body: string }>(800, 40_000_000);
const running = new Map<string, Promise<string>>();

const ICON_AGE = 30 * 86_400;

async function sendFavicon(query: Record<string, string>, res: NextApiResponse): Promise<void> {
  const { favicon, GLOBE } = await import('./domains');
  const size = [16, 32, 64, 128, 256].find((s) => s >= (Number(query.size) || 64)) ?? 256;
  let icon: Awaited<ReturnType<typeof favicon>> = null;
  let failed = false;
  try {
    icon = await favicon(query.domain ?? '', size);
  } catch {
    failed = true;
  }
  // Without an answer the neutral globe is only good until somebody can be asked again.
  const age = failed ? 300 : icon ? ICON_AGE : 86_400;
  res.setHeader('Cache-Control', `public, max-age=${age}, s-maxage=${age}, stale-while-revalidate=${age}`);
  res.setHeader('Content-Type', icon?.type ?? 'image/svg+xml');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  res.status(200).send(icon?.body ?? GLOBE);
}

async function sendPage(query: Record<string, string>, res: NextApiResponse): Promise<void> {
  const { page, securityPolicy } = await import('./page');
  const snapshot = await page(query.url ?? '', query.theme);
  res.setHeader('Content-Security-Policy', securityPolicy(snapshot.nonce));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Cache-Control',
    snapshot.error ? 'no-store' : 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600'
  );
  res.status(200).send(snapshot.html);
}

/** The one door between the simulated world and the real one. Read-only, anonymous and cached. */
export async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).json({ error: 'method' });
  }
  // Other websites do not get to use this as their proxy.
  if (req.headers['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error: 'cross-site' });
  const name = [req.query.path ?? []].flat().join('/');
  const query = flatQuery(req.query);
  if (name === 'favicon') return sendFavicon(query, res);
  if (name === 'page') return sendPage(query, res);

  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined;
  if (!route) return res.status(404).json({ error: 'unknown' });
  const normal = route.key(query);
  if (!normal) return res.status(400).json({ error: 'invalid' });

  const header = req.headers['x-mirror-x-token'];
  const token = route.personal && typeof header === 'string' && header ? header : undefined;
  const owner = token ? createHash('sha256').update(token).digest('hex').slice(0, 24) : '';
  const key = `${name}|${owner}|${new URLSearchParams(normal)}`;

  const reply = (body: string, stale: boolean): void => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader(
      'Cache-Control',
      token
        ? 'private, no-store'
        : stale
          ? 'public, max-age=0, s-maxage=30'
          : `public, max-age=${Math.min(route.ttl, 60)}, s-maxage=${route.ttl}, stale-while-revalidate=${route.swr}`
    );
    if (route.personal) res.setHeader('Vary', 'x-mirror-x-token');
    if (stale) res.setHeader('X-Mirror-Stale', '1');
    res.status(200).send(body);
  };

  const cached = route.uncached ? undefined : cache.get(key);
  if (cached) return reply(cached.body, false);
  try {
    let work = running.get(key);
    if (!work) {
      work = route.run(normal, token).then((data) => {
        const body = JSON.stringify(data ?? null);
        if (!route.uncached) cache.set(key, { body }, route.ttl * 1000, body.length);
        return body;
      });
      running.set(key, work);
      void work.catch(() => undefined).finally(() => running.delete(key));
    }
    reply(await work, false);
  } catch (error) {
    const old = cache.stale(key);
    if (old) return reply(old.body, true);
    res.setHeader('Cache-Control', 'no-store');
    res.status(statusOf(error)).json({ error: error instanceof MirrorError ? error.reason : 'failed' });
  }
}
