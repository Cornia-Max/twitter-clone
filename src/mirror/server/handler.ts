import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { MirrorError } from './guard';
import { Lru } from './limits';
import { flatQuery, Provisional, ROUTES, statusOf } from './routes';
import { refusal, turnAway } from './visitors';
import type { NextApiRequest, NextApiResponse } from 'next';

interface Answer {
  body: string;
  provisional: boolean;
}
const cache = new Lru<Answer>(800, 40_000_000);
const running = new Map<string, Promise<Answer>>();
const PROVISIONAL_MS = 5 * 60_000;

/** Functions of the host end after thirty seconds, without a word. */
const LONGEST_MS = 25_000;
const inTime = <T>(work: Promise<T>): Promise<T> => {
  let timer: NodeJS.Timeout;
  const over = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new MirrorError('timeout', 'Took too long to respond')), LONGEST_MS);
  });
  return Promise.race([work, over]).finally(() => clearTimeout(timer));
};

/** What a visitor can point at any address there is. */
const DOCUMENTS = new Set(['page', 'raw', 'article', 'file']);

const ICON_AGE = 30 * 86_400;

const pack = promisify(gzip);
/** From this size on, an answer is packed here. Hosts limit what a function may return to a few megabytes. */
const LARGE = 500_000;

async function sendText(req: NextApiRequest, res: NextApiResponse, text: string): Promise<void> {
  res.status(200);
  const packed = text.length > LARGE && /\bgzip\b/.test(`${req.headers['accept-encoding'] ?? ''}`);
  if (!packed) return res.send(text);
  res.setHeader('Content-Encoding', 'gzip');
  res.appendHeader('Vary', 'Accept-Encoding');
  res.send(await pack(text, { level: 5 }));
}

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

async function sendPage(
  req: NextApiRequest,
  query: Record<string, string>,
  res: NextApiResponse,
  problem?: string
): Promise<void> {
  const { errorPage, page, securityPolicy } = await import('./page');
  const snapshot = problem
    ? { ...errorPage(query.url ?? '', problem, query.theme), error: problem }
    : await inTime(page(query.url ?? '', query.theme)).catch((error: unknown) => {
        if (!(error instanceof MirrorError)) throw error;
        return { ...errorPage(query.url ?? '', error.reason, query.theme), error: error.reason };
      });
  res.setHeader('Content-Security-Policy', securityPolicy(snapshot.nonce));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.appendHeader('Vary', 'Sec-Fetch-Dest');
  res.setHeader(
    'Cache-Control',
    snapshot.error ? 'no-store' : 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600'
  );
  return sendText(req, res, snapshot.html);
}

/** The one door between the simulated world and the real one. Read-only, anonymous and cached. */
export async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  const name = [req.query.path ?? []].flat().join('/');
  const query = flatQuery(req.query);
  // Copies of answers wait at the edge, where nobody asks who wants them: other sites may not embed them either.
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  const refused = refusal(req, DOCUMENTS.has(name));
  if (refused?.error === 'busy' && name === 'page') return sendPage(req, query, res, 'busy');
  if (refused) return turnAway(res, refused);
  if (name === 'favicon') return sendFavicon(query, res);
  if (name === 'page') return sendPage(req, query, res);
  if (name === 'file')
    return query.url
      ? (await import('./file')).sendFile(query.url.slice(0, 4000), res)
      : res.status(400).json({ error: 'invalid' });

  const route = Object.hasOwn(ROUTES, name) ? ROUTES[name] : undefined;
  if (!route) return res.status(404).json({ error: 'unknown' });
  const normal = route.key(query);
  if (!normal) return res.status(400).json({ error: 'invalid' });

  const header = req.headers['x-mirror-x-token'];
  const token = route.personal && typeof header === 'string' && header ? header : undefined;
  const owner = token ? createHash('sha256').update(token).digest('hex').slice(0, 24) : '';
  const key = `${name}|${owner}|${new URLSearchParams(normal)}`;

  const reply = (body: string, stale: boolean): Promise<void> => {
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
    return sendText(req, res, body);
  };

  const cached = route.uncached ? undefined : cache.get(key);
  if (cached) return reply(cached.body, cached.provisional);
  try {
    let work = running.get(key);
    if (!work) {
      work = route.run(normal, token).then((data) => {
        const provisional = data instanceof Provisional;
        const body = JSON.stringify((provisional ? data.data : data) ?? null);
        const answer = { body, provisional };
        const keepMs = provisional ? (data.keepMs ?? PROVISIONAL_MS) : route.ttl * 1000;
        if (!route.uncached) cache.set(key, answer, keepMs, body.length);
        return answer;
      });
      running.set(key, work);
      void work.catch(() => undefined).finally(() => running.delete(key));
    }
    const answer = await inTime(work);
    await reply(answer.body, answer.provisional);
  } catch (error) {
    const old = cache.stale(key);
    if (old) return reply(old.body, true);
    res.setHeader('Cache-Control', 'no-store');
    res.status(statusOf(error)).json({ error: error instanceof MirrorError ? error.reason : 'failed' });
  }
}
