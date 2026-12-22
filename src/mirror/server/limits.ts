import { MirrorError } from './guard';

export { Lru } from './lru';

/** Requests per second we allow ourselves per upstream host, and how many may come at once. */
const RATES: Record<string, { burst: number; perSecond: number }> = {
  'api.vxtwitter.com': { burst: 12, perSecond: 4 },
  // They allow a thousand a minute.
  'api.fxtwitter.com': { burst: 30, perSecond: 12 },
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
  'codeload.github.com': { burst: 8, perSecond: 0.5 },
  // One `pip install` asks for the versions of forty projects, and for a few names of each file. Both live behind a
  // content network made for every pip there is.
  'pypi.org': { burst: 60, perSecond: 12 },
  'files.pythonhosted.org': { burst: 200, perSecond: 50 },
  // One search is fifteen questions here; they ask for less than 80 a second.
  'collectionapi.metmuseum.org': { burst: 60, perSecond: 30 },
  'en.wikipedia.org': { burst: 6, perSecond: 2 },
  'api.open-meteo.com': { burst: 5, perSecond: 1 },
  // Its robots.txt asks for five seconds between two requests.
  'www.loc.gov': { burst: 4, perSecond: 0.2 },
  'www.flickr.com': { burst: 8, perSecond: 2 },
  // Ten questions a day without an account. Only asked when the other archives have nothing.
  'api.openverse.org': { burst: 5, perSecond: 0.0002 },
  // Its list of models, and the hosts of one model for each page somebody opens there.
  'openrouter.ai': { burst: 8, perSecond: 0.5 },
  'api.runpod.io': { burst: 2, perSecond: 0.1 },
  // Invite cards. They turn away whoever asks faster.
  'discord.com': { burst: 6, perSecond: 1.5 }
};
const DEFAULT_RATE = { burst: 12, perSecond: 4 };
/** For all names below one domain together, so that nobody is flooded through made-up subdomains. */
const SITE_RATE = { burst: 36, perSecond: 10 };
const SITE = 'site:';
const rateOf = (host: string): { burst: number; perSecond: number } =>
  RATES[host] ?? (host.startsWith(SITE) ? SITE_RATE : DEFAULT_RATE);
const MOST_BUCKETS = 1000;
const MAX_WAIT_MS = 2500;

const buckets = new Map<string, { tokens: number; at: number; blockedUntil: number }>();

function bucketOf(host: string, now: number): { tokens: number; at: number; blockedUntil: number } {
  const { burst, perSecond } = rateOf(host);
  const bucket = buckets.get(host) ?? { tokens: burst, at: now, blockedUntil: 0 };
  buckets.delete(host);
  buckets.set(host, bucket);
  if (buckets.size > MOST_BUCKETS)
    for (const [name, { blockedUntil }] of buckets) {
      if (buckets.size <= MOST_BUCKETS) break;
      // Whoever asked us to stay away is remembered; the rest has filled up again since.
      if (blockedUntil <= now && name !== host) buckets.delete(name);
    }
  bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * perSecond);
  bucket.at = now;
  return bucket;
}

/** `co.uk` and its like count as one ending. */
function siteOf(host: string): string | undefined {
  if (RATES[host] || /^[\d.]+$|^\[/.test(host)) return undefined;
  const labels = host.split('.');
  const ending = labels.length > 2 && labels.at(-1)!.length === 2 && labels.at(-2)!.length <= 3 ? 3 : 2;
  return SITE + labels.slice(-ending).join('.');
}

/** Waits for a turn, or gives up at once when the queue is too long or the host asked us to stay away. */
export async function takeTurn(host: string, now = Date.now()): Promise<void> {
  const site = siteOf(host);
  const taken = [host, ...(site ? [site] : [])].map((name) => ({
    bucket: bucketOf(name, now),
    perSecond: rateOf(name).perSecond
  }));
  if (taken[0].bucket.blockedUntil > now) throw new MirrorError('busy', `${host} asked us to slow down`, 429);
  const waitMs = Math.max(
    0,
    ...taken.map(({ bucket, perSecond }) => ((1 - bucket.tokens) / perSecond) * 1000)
  );
  if (waitMs > MAX_WAIT_MS) throw new MirrorError('busy', `Too many requests for ${host}`, 429);
  for (const { bucket } of taken) bucket.tokens -= 1;
  if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
}

/** Those who turn away single requests in a crowd and take the next one a few seconds later. */
const SHORT_BREATH: Record<string, number> = { 'query1.finance.yahoo.com': 3000 };

/** After a 429 or 503: leave the host alone for as long as it says (a minute when it does not), at most an hour. */
export function backOff(host: string, retryAfter: string | undefined, now = Date.now()): void {
  const seconds = Number(retryAfter);
  const until = retryAfter && Number.isNaN(seconds) ? Date.parse(retryAfter) - now : seconds * 1000;
  const waitMs = Number.isFinite(until) && until > 0 ? until : (SHORT_BREATH[host] ?? 60_000);
  bucketOf(host, now).blockedUntil = now + Math.min(waitMs, 3_600_000);
}

export const resetLimits = (): void => buckets.clear();
