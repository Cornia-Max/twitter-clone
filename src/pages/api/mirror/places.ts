import { MirrorError } from '@/mirror/server/guard';
import { getJson } from '@/mirror/server/http';
import { Lru } from '@/mirror/server/limits';
import { photonUrl, placesFromPhoton } from '@/mirror/server/photon';
import { statusOf } from '@/mirror/server/routes';
import { refusal, turnAway } from '@/mirror/server/visitors';
import { placesFromNominatim } from '@/modules/outside/engine/nominatim';
import type { NextApiRequest, NextApiResponse } from 'next';
import type { FoundPlace } from '@/modules/outside/engine/nominatim';

/**
 * Search for places and addresses on OpenStreetMap. The usage policy of Nominatim asks for one request per second at
 * most, a caching proxy and an honest User-Agent (src/mirror/server/http.ts sends "Mirrorworld/1.0"). When it turns us away, Photon has the same map.
 */
const DAY = 86_400;
const EVERY_MS = 1100;
/** More people waiting than this, and it is better to say so. */
const LONGEST_QUEUE_MS = 8000;

const cache = new Lru<FoundPlace[]>(1500);
const running = new Map<string, Promise<FoundPlace[]>>();
let nextAt = 0;

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const at = Math.max(now, nextAt);
  if (at - now > LONGEST_QUEUE_MS) throw new MirrorError('busy', 'Too many searches at once', 429);
  nextAt = at + EVERY_MS;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  return work();
}

async function ask(params: URLSearchParams): Promise<FoundPlace[]> {
  const other = photonUrl(params);
  const second = async (): Promise<FoundPlace[]> => (other ? placesFromPhoton(await getJson(other)) : []);
  let first: FoundPlace[];
  try {
    first = placesFromNominatim(await getJson(`https://nominatim.openstreetmap.org/search?${params}`));
  } catch (error) {
    if (!other) throw error;
    return second();
  }
  // Nominatim knows 'cafe' as a kind of place, 'pizza' only as a whole name.
  return first.length || !params.get('bounded') ? first : second().catch(() => first);
}

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value) ?? '';

export default async function handler(req: NextApiRequest, res: NextApiResponse): Promise<void> {
  const refused = refusal(req);
  if (refused) return turnAway(res, refused);

  const q = one(req.query.q).replace(/\s+/g, ' ').trim().slice(0, 160);
  if (q.length < 2) return res.status(400).json({ error: 'invalid' });
  const params = new URLSearchParams({
    q,
    format: 'jsonv2',
    addressdetails: '1',
    extratags: '1',
    'accept-language': 'en',
    limit: String(Math.min(40, Math.max(1, Math.floor(Number(one(req.query.limit)) || 12))))
  });
  const lat = Number(one(req.query.lat));
  const lon = Number(one(req.query.lon));
  if (one(req.query.lat) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180) {
    // The spot is rounded to about a kilometre: neighbours share an answer and nobody learns where exactly we look from.
    const radius = Math.min(3, Math.max(0.01, Number(one(req.query.radius)) || 0.25));
    const [y, x] = [Math.round(lat * 100) / 100, Math.round(lon * 100) / 100];
    params.set(
      'viewbox',
      [x - radius, y + radius, x + radius, y - radius].map((n) => n.toFixed(3)).join(',')
    );
    if (one(req.query.bounded) === '1') params.set('bounded', '1');
  }

  const key = params.toString().toLowerCase();
  const reply = (found: FoundPlace[]): void => {
    res.setHeader(
      'Cache-Control',
      `public, max-age=3600, s-maxage=${DAY}, stale-while-revalidate=${7 * DAY}`
    );
    res.status(200).json(found);
  };
  const known = cache.get(key);
  if (known) return reply(known);
  try {
    let work = running.get(key);
    if (!work) {
      work = inTurn(async () => {
        const found = await ask(params);
        cache.set(key, found, DAY * 1000);
        return found;
      });
      running.set(key, work);
      void work.catch(() => undefined).finally(() => running.delete(key));
    }
    reply(await work);
  } catch (error) {
    const old = cache.stale(key);
    if (old) return reply(old);
    res.setHeader('Cache-Control', 'no-store');
    res.status(statusOf(error)).json({ error: error instanceof MirrorError ? error.reason : 'failed' });
  }
}
