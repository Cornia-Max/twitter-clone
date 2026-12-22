import { MirrorError } from './guard';

/** Least recently used map with an expiry per entry. Expired entries stay readable through `stale` until evicted. */
export class Lru<T> {
  private map = new Map<string, { value: T; expires: number; weight: number }>();
  private weight = 0;

  constructor(
    private maxEntries: number,
    private maxWeight = Infinity
  ) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry || entry.expires < Date.now()) return undefined;
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  stale(key: string): T | undefined {
    return this.map.get(key)?.value;
  }

  set(key: string, value: T, ttlMs: number, weight = 1): void {
    this.delete(key);
    this.map.set(key, { value, expires: Date.now() + ttlMs, weight });
    this.weight += weight;
    for (const oldest of this.map.keys()) {
      if (this.map.size <= this.maxEntries && this.weight <= this.maxWeight) break;
      this.delete(oldest);
    }
  }

  delete(key: string): void {
    this.weight -= this.map.get(key)?.weight ?? 0;
    this.map.delete(key);
  }

  get size(): number {
    return this.map.size;
  }
}

/** Requests per second we allow ourselves per upstream host, and how many may come at once. */
const RATES: Record<string, { burst: number; perSecond: number }> = {
  'api.vxtwitter.com': { burst: 12, perSecond: 4 },
  'api.fxtwitter.com': { burst: 12, perSecond: 4 },
  'syndication.twitter.com': { burst: 4, perSecond: 0.5 },
  'news.google.com': { burst: 8, perSecond: 1 },
  // Icons: a launcher full of apps asks for dozens at once, each of them only every 30 days.
  'www.google.com': { burst: 60, perSecond: 20 },
  'icons.duckduckgo.com': { burst: 60, perSecond: 20 },
  'www.bing.com': { burst: 8, perSecond: 1.5 },
  'trends.google.com': { burst: 3, perSecond: 0.2 },
  'huggingface.co': { burst: 20, perSecond: 5 },
  'datasets-server.huggingface.co': { burst: 8, perSecond: 2 },
  'api.github.com': { burst: 10, perSecond: 1 },
  'codeload.github.com': { burst: 3, perSecond: 0.3 },
  'commons.wikimedia.org': { burst: 4, perSecond: 1 },
  'en.wikipedia.org': { burst: 6, perSecond: 2 },
  'api.openverse.org': { burst: 2, perSecond: 0.3 },
  'api.open-meteo.com': { burst: 5, perSecond: 1 },
  'openrouter.ai': { burst: 2, perSecond: 0.1 },
  'api.runpod.io': { burst: 2, perSecond: 0.1 }
};
const DEFAULT_RATE = { burst: 12, perSecond: 4 };
const MAX_WAIT_MS = 2500;

const buckets = new Map<string, { tokens: number; at: number; blockedUntil: number }>();

function bucketOf(host: string, now: number): { tokens: number; at: number; blockedUntil: number } {
  const { burst, perSecond } = RATES[host] ?? DEFAULT_RATE;
  let bucket = buckets.get(host);
  if (!bucket) {
    if (buckets.size > 500) buckets.clear();
    buckets.set(host, (bucket = { tokens: burst, at: now, blockedUntil: 0 }));
  }
  bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * perSecond);
  bucket.at = now;
  return bucket;
}

/** Waits for a turn, or gives up at once when the queue is too long or the host asked us to stay away. */
export async function takeTurn(host: string, now = Date.now()): Promise<void> {
  const bucket = bucketOf(host, now);
  if (bucket.blockedUntil > now) throw new MirrorError('busy', `${host} asked us to slow down`, 429);
  const waitMs = Math.max(0, ((1 - bucket.tokens) / (RATES[host] ?? DEFAULT_RATE).perSecond) * 1000);
  if (waitMs > MAX_WAIT_MS) throw new MirrorError('busy', `Too many requests for ${host}`, 429);
  bucket.tokens -= 1;
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

/** After a 429 or 503: leave the host alone for as long as it says (a minute when it does not), at most an hour. */
export function backOff(host: string, retryAfter: string | undefined, now = Date.now()): void {
  const seconds = Number(retryAfter);
  const until = retryAfter && Number.isNaN(seconds) ? Date.parse(retryAfter) - now : seconds * 1000;
  const waitMs = Number.isFinite(until) && until > 0 ? until : 60_000;
  bucketOf(host, now).blockedUntil = now + Math.min(waitMs, 3_600_000);
}

export const resetLimits = (): void => buckets.clear();
