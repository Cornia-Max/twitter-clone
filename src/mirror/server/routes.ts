import { MirrorError } from './guard';
import type { QuoteRange } from '@/contracts/mirror';
import type { NextApiRequest } from 'next';

/* Every JSON endpoint in one table: what it needs, how long its answer stays good, and who produces it. The producers
   are imported on demand so a cold start only pays for what it uses. */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const CODE = /^[\p{L}\p{N}_-]{2,100}$/u;

/** What `run` returns when a source was missing: good enough to show, to be asked for again soon. */
export class Provisional {
  constructor(
    readonly data: unknown,
    /** How soon. The handler's default when left out. */
    readonly keepMs?: number
  ) {}
}

export type Query = Record<string, string>;

export interface Route {
  /** Seconds the answer is fresh, here and at the edge. */
  ttl: number;
  /** Seconds it may still be served while a new one is fetched. */
  swr: number;
  /** The parts of the query that matter, normalised; also the cache key. Null refuses the request. */
  key: (query: Query) => Query | null;
  run: (query: Query, token?: string) => Promise<unknown>;
  /** Uses the player's own X token when they have one. */
  personal?: boolean;
  /** Too large or too varied to keep in memory. */
  uncached?: boolean;
}

const HANDLE = /^\w{1,15}$/;
const int = (value: string | undefined, fallback: number, max: number): string => {
  const n = Math.floor(Number(value));
  return String(value && Number.isFinite(n) ? Math.min(Math.max(n, 1), max) : fallback);
};
const words = (value: string | undefined): string => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
const country = (value: string | undefined): string =>
  /^[a-z]{2}$/i.test(value ?? '') ? value!.toUpperCase() : 'US';

/** Coordinates rounded to about a kilometre: neighbours share a cache entry and the exact spot stays private. */
const point = (query: Query): Query | null => {
  const lat = Number(query.lat);
  const lon = Number(query.lon);
  if (!query.lat || !query.lon || !(Math.abs(lat) <= 90) || !(Math.abs(lon) <= 180)) return null;
  return { lat: lat.toFixed(2), lon: lon.toFixed(2) };
};
const at = (query: Query): [number, number] => [Number(query.lat), Number(query.lon)];
const hub = (query: Query): Query | null =>
  /^(models|datasets|spaces)$/.test(query.type) && /^[\w.-]+(\/[\w.-]+)?$/.test(query.id ?? '')
    ? { type: query.type, id: query.id }
    : null;
const github = (query: Query): Query | null =>
  /^[\w.-]+\/[\w.-]+$/.test(query.repo ?? '') && !query.repo.includes('..') ? { repo: query.repo } : null;
const link = (query: Query): Query | null => (query.url ? { url: query.url.slice(0, 4000) } : null);
const ARENA =
  /^(text|webdev|vision|document|search|agent|text_to_image|image_edit|text_to_video|image_to_video)$/;
/** Names of Python projects as pip compares them. */
const DIST = /^[a-z0-9](?:[a-z0-9-]{0,100}[a-z0-9])?$/;
const SYMBOL = /^[A-Z0-9^][A-Z0-9.=^-]{0,14}$/;
type HubKind = 'models' | 'datasets' | 'spaces';

export const ROUTES: Record<string, Route> = {
  'x/profile': {
    ttl: 5 * MINUTE,
    swr: HOUR,
    personal: true,
    key: (q) => (HANDLE.test(q.handle ?? '') ? { handle: q.handle.toLowerCase() } : null),
    run: async (q, token) => (await import('./x')).xProfile(q.handle, token)
  },
  'x/counts': {
    ttl: 30 * MINUTE,
    swr: DAY,
    key: (q) => {
      const handles = (q.handles ?? '')
        .toLowerCase()
        .split(',')
        .filter((one) => HANDLE.test(one));
      return handles.length ? { handles: [...new Set(handles)].sort().slice(0, 20).join(',') } : null;
    },
    run: async (q) => {
      const handles = q.handles.split(',');
      const answer = await (await import('./x/counts')).xCounts(handles);
      const complete = answer.profiles.length + answer.missing.length === handles.length;
      return complete ? answer : new Provisional(answer);
    }
  },
  'x/find': {
    ttl: 7 * DAY,
    swr: 30 * DAY,
    key: (q) =>
      words(q.name)
        ? {
            name: words(q.name).slice(0, 80),
            site: (q.site ?? '').trim().toLowerCase().slice(0, 200),
            guess: (q.guess ?? '')
              .split(',')
              .filter((one) => HANDLE.test(one))
              .slice(0, 4)
              .join(',')
          }
        : null,
    run: async (q) => (await import('./x/counts')).xFind(q.name, q.site, q.guess.split(',').filter(Boolean))
  },
  'x/posts': {
    ttl: 5 * MINUTE,
    swr: HOUR,
    key: (q) =>
      HANDLE.test(q.handle ?? '') && /^(r:)?(\d{13}\.)?[\w+/=-]{0,300}$/.test(q.cursor ?? '')
        ? {
            handle: q.handle.toLowerCase(),
            kind: /^(replies|media)$/.test(q.kind ?? '') ? q.kind : 'posts',
            cursor: q.cursor ?? ''
          }
        : null,
    run: async (q) => (await import('./x')).xPosts(q.handle, q.kind, q.cursor)
  },
  'x/post': {
    ttl: 5 * MINUTE,
    swr: DAY,
    personal: true,
    key: (q) =>
      /^\d{1,20}$/.test(q.id ?? '')
        ? { id: q.id, handle: HANDLE.test(q.handle ?? '') ? q.handle : 'i' }
        : null,
    run: async (q, token) => (await import('./x')).xPost(q.id, q.handle, token)
  },
  'x/replies': {
    ttl: 5 * MINUTE,
    swr: DAY,
    personal: true,
    key: (q) => (/^\d{1,20}$/.test(q.id ?? '') ? { id: q.id } : null),
    run: async (q, token) => (await import('./x')).xReplies(q.id, token)
  },
  'x/search': {
    ttl: 2 * MINUTE,
    swr: 10 * MINUTE,
    personal: true,
    key: (q) => (words(q.q) ? { q: words(q.q) } : null),
    run: async (q, token) => (await import('./x')).xSearch(q.q, token)
  },
  trends: {
    ttl: 15 * MINUTE,
    swr: DAY,
    key: (q) => ({ country: country(q.country) }),
    run: async (q) => (await import('./news')).trends(q.country)
  },
  news: {
    ttl: 5 * MINUTE,
    swr: HOUR,
    key: (q) => ({
      query: words(q.query),
      topic: words(q.topic).toLowerCase(),
      country: country(q.country),
      lang: /^[a-z]{2}$/i.test(q.lang ?? '') ? q.lang.toLowerCase() : 'en',
      limit: int(q.limit, 40, 100)
    }),
    run: async (q) =>
      (await import('./news')).news({
        query: q.query,
        topic: q.topic,
        countryCode: q.country,
        lang: q.lang,
        limit: Number(q.limit)
      })
  },
  hackernews: {
    ttl: 5 * MINUTE,
    swr: HOUR,
    key: (q) => ({
      kind: /^(top|new|best|show|ask)$/.test(q.kind ?? '') ? q.kind : 'top',
      limit: int(q.limit, 30, 100)
    }),
    run: async (q) => (await import('./knowledge')).hackerNews(q.kind, Number(q.limit))
  },
  search: {
    ttl: 30 * MINUTE,
    swr: DAY,
    key: (q) => (words(q.q) ? { q: words(q.q), page: int(q.page, 1, 20) } : null),
    run: async (q) => (await import('./websearch')).webSearch(q.q, Number(q.page))
  },
  suggest: {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q).toLowerCase() } : null),
    run: async (q) => (await import('./websearch')).suggest(q.q)
  },
  article: {
    ttl: DAY,
    swr: 7 * DAY,
    key: link,
    run: async (q) => (await import('./article')).article(q.url)
  },
  raw: {
    ttl: MINUTE,
    swr: 10 * MINUTE,
    uncached: true,
    key: (q) => (q.url ? { url: q.url.slice(0, 4000), base64: q.base64 === '1' ? '1' : '' } : null),
    run: async (q) => (await import('./raw')).raw(q.url, !!q.base64)
  },
  'discord/invite': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (CODE.test(q.code ?? '') ? { code: q.code } : null),
    run: async (q) => {
      const server = await (await import('./discord')).discordInvite(q.code);
      // Somebody may create that invite tomorrow; until then nobody asks more than once an hour.
      return server ?? new Provisional({ missing: true }, 60 * 60_000);
    }
  },
  'wiki/search': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q), limit: int(q.limit, 10, 50) } : null),
    run: async (q) => (await import('./knowledge')).wikiSearch(q.q, Number(q.limit))
  },
  'wiki/summary': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (words(q.title) ? { title: words(q.title) } : null),
    run: async (q) => (await import('./knowledge')).wikiSummary(q.title)
  },
  images: {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q).toLowerCase(), limit: int(q.limit, 20, 50) } : null),
    run: async (q) => (await import('./knowledge')).images(q.q, Number(q.limit))
  },
  gifs: {
    ttl: HOUR,
    swr: 7 * DAY,
    key: (q) => ({ q: words(q.q).toLowerCase().slice(0, 80) }),
    run: async (q) => (await import('./gifs')).gifs(q.q)
  },
  archive: {
    ttl: 7 * DAY,
    swr: 60 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q).toLowerCase(), limit: int(q.limit, 8, 24) } : null),
    run: async (q) => (await import('./studio')).archive(q.q, Number(q.limit))
  },
  typeface: {
    ttl: 60 * DAY,
    swr: 300 * DAY,
    uncached: true,
    key: (q) =>
      /^[\w -]{2,40}$/.test(q.family ?? '') && q.text
        ? {
            family: q.family.trim(),
            weight: String(Math.min(Math.max(Math.round(Number(q.weight || 400) / 100), 1), 9) * 100),
            italic: q.italic === '1' ? '1' : '',
            size: int(q.size, 16, 400),
            text: q.text.slice(0, 500)
          }
        : null,
    run: async (q) =>
      (await import('./studio')).typeface(q.family, Number(q.weight), !!q.italic, Number(q.size), q.text)
  },
  'hf/list': {
    ttl: 10 * MINUTE,
    swr: DAY,
    key: ({ type, ...rest }) =>
      /^(models|datasets|spaces)$/.test(type)
        ? {
            type,
            ...Object.fromEntries(
              Object.entries(rest)
                .filter(([name, value]) => /^\w{1,24}$/.test(name) && value)
                .slice(0, 16)
                .map(([name, value]) => [name, words(value)])
                .sort(([a], [b]) => a.localeCompare(b))
            )
          }
        : null,
    run: async ({ type, ...params }) => (await import('./hub')).hfList(type as HubKind, params)
  },
  'hf/repo': {
    ttl: 10 * MINUTE,
    swr: DAY,
    key: hub,
    run: async (q) => (await import('./hub')).hfRepo(q.type as HubKind, q.id)
  },
  'hf/readme': {
    ttl: HOUR,
    swr: 7 * DAY,
    key: hub,
    run: async (q) => (await import('./hub')).hfReadme(q.type as HubKind, q.id)
  },
  'hf/owner': {
    ttl: HOUR,
    swr: 7 * DAY,
    key: (q) => (/^[\w.-]{1,96}$/.test(q.name ?? '') ? { name: q.name } : null),
    run: async (q) => (await import('./hub')).hfOwner(q.name)
  },
  'hf/rows': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) =>
      /^[\w.-]+(\/[\w.-]+)?$/.test(q.id ?? '') ? { id: q.id, limit: int(q.limit, 100, 500) } : null,
    run: async (q) => (await import('./hub')).hfRows(q.id, Number(q.limit))
  },
  'hf/papers': {
    ttl: HOUR,
    swr: DAY,
    key: () => ({}),
    run: async () => (await import('./hub')).hfPapers()
  },
  models: {
    ttl: 6 * HOUR,
    swr: 7 * DAY,
    key: () => ({}),
    run: async () => (await import('./knowledge')).aiModels()
  },
  'models/benchmarks': {
    ttl: 12 * HOUR,
    swr: 14 * DAY,
    key: () => ({}),
    run: async () => (await import('./benchmarks')).aiBenchmarks()
  },
  'models/index': {
    ttl: 12 * HOUR,
    swr: 14 * DAY,
    key: () => ({}),
    run: async () => (await import('./ai-index')).aiIndex()
  },
  'models/arena': {
    ttl: 12 * HOUR,
    swr: 14 * DAY,
    key: (q) =>
      ARENA.test(q.board ?? '') && /^[\w-]{1,80}$/.test(q.category ?? '')
        ? { board: q.board, category: q.category }
        : null,
    run: async (q) => (await import('./benchmarks')).arena(q.board, q.category)
  },
  gpus: {
    ttl: 6 * HOUR,
    swr: 7 * DAY,
    key: () => ({}),
    run: async () => (await import('./knowledge')).gpuPrices()
  },
  'play/app': {
    ttl: DAY,
    swr: 14 * DAY,
    key: (q) => (/^[a-zA-Z]\w*(\.\w+){1,8}$/.test(q.id ?? '') ? { id: q.id } : null),
    run: async (q) => (await import('./listings')).playApp(q.id)
  },
  'play/find': {
    ttl: 7 * DAY,
    swr: 30 * DAY,
    key: (q) => (q.q?.trim() ? { q: q.q.trim().toLowerCase().slice(0, 80) } : null),
    run: async (q) => (await import('./listings')).playFind(q.q)
  },
  'youtube/video': {
    ttl: 3 * HOUR,
    swr: 7 * DAY,
    key: (q) => (/^[\w-]{11}$/.test(q.id ?? '') ? { id: q.id } : null),
    run: async (q) => (await import('./listings')).video(q.id)
  },
  'youtube/channel': {
    ttl: 12 * HOUR,
    swr: 14 * DAY,
    key: (q) =>
      /^\/(@[\w.-]{3,30}|channel\/UC[\w-]{22})$/.test(q.channel ?? '') ? { channel: q.channel } : null,
    run: async (q) => (await import('./listings')).channel(q.channel)
  },
  'youtube/shorts': {
    ttl: 12 * HOUR,
    swr: 14 * DAY,
    key: (q) =>
      /^\/(@[\w.-]{3,30}|channel\/UC[\w-]{22})$/.test(q.channel ?? '') ? { channel: q.channel } : null,
    run: async (q) => (await import('./listings')).shorts(q.channel)
  },
  'github/repo': {
    ttl: HOUR,
    swr: 7 * DAY,
    key: github,
    run: async (q) => (await import('./knowledge')).githubRepo(q.repo)
  },
  'github/tree': {
    ttl: 6 * HOUR,
    swr: 7 * DAY,
    uncached: true,
    key: (q) => {
      const repo = github(q);
      return repo && { ...repo, limit: int(q.limit, 200, 600) };
    },
    run: async (q) => (await import('./hub')).githubTree(q.repo, Number(q.limit))
  },
  'pypi/project': {
    ttl: 30 * MINUTE,
    swr: 7 * DAY,
    key: (q) => (DIST.test(q.name ?? '') ? { name: q.name } : null),
    run: async (q) => (await import('./wheels')).pypiProject(q.name)
  },
  'pypi/older': {
    ttl: 7 * DAY,
    swr: 30 * DAY,
    key: (q) => (DIST.test(q.name ?? '') ? { name: q.name } : null),
    run: async (q) => (await import('./wheels')).olderVersions(q.name)
  },
  'pypi/release': {
    ttl: 30 * DAY,
    swr: 60 * DAY,
    key: (q) =>
      DIST.test(q.name ?? '') && /^[\w.!-]{1,60}$/.test(q.version ?? '')
        ? // The number changes with the names of files it knows: what was not found before is looked for again.
          { name: q.name, version: q.version, any: q.any === '1' ? '1' : '', names: '2' }
        : null,
    run: async (q) => {
      const release = await (await import('./wheels')).pypiRelease(q.name, q.version, !!q.any);
      // Built for other machines only, or not uploaded yet.
      return release ?? new Provisional(null, 60 * 60_000);
    }
  },
  weather: {
    ttl: 10 * MINUTE,
    swr: HOUR,
    key: point,
    run: async (q) => (await import('./earth')).weather(...at(q))
  },
  hazards: {
    ttl: 10 * MINUTE,
    swr: HOUR,
    key: point,
    run: async (q) => (await import('./earth')).hazards(...at(q))
  },
  'geo/reverse': {
    ttl: 30 * DAY,
    swr: 30 * DAY,
    key: point,
    run: async (q) => (await import('./earth')).reverseGeocode(...at(q))
  },
  'geo/search': {
    ttl: 30 * DAY,
    swr: 30 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q) } : null),
    run: async (q) => (await import('./earth')).searchPlace(q.q)
  },
  domain: {
    ttl: HOUR,
    swr: DAY,
    key: (q) => (q.name ? { name: q.name.trim().toLowerCase().slice(0, 253) } : null),
    run: async (q) => (await import('./domains')).domain(q.name)
  },
  quotes: {
    ttl: 15,
    swr: MINUTE,
    key: (q) => {
      const symbols = (q.symbols ?? '')
        .toUpperCase()
        .split(',')
        .filter((s) => SYMBOL.test(s));
      return symbols.length ? { symbols: [...new Set(symbols)].slice(0, 25).join(',') } : null;
    },
    run: async (q) => (await import('./quotes')).quotes(q.symbols.split(','))
  },
  'quotes/history': {
    ttl: MINUTE,
    swr: HOUR,
    key: (q) =>
      SYMBOL.test(q.symbol ?? '') && /^(1D|1W|1M|3M|YTD|1Y|5Y|ALL)$/.test(q.range ?? '')
        ? { symbol: q.symbol, range: q.range }
        : null,
    run: async (q) => (await import('./quotes')).priceHistory(q.symbol, q.range as QuoteRange)
  },
  'quotes/search': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (words(q.q) ? { q: words(q.q).toLowerCase() } : null),
    run: async (q) => (await import('./quotes')).tickers(q.q)
  },
  'quotes/company': {
    ttl: DAY,
    swr: 7 * DAY,
    key: (q) => (SYMBOL.test(q.symbol ?? '') ? { symbol: q.symbol, name: words(q.name) } : null),
    run: async (q) => {
      const { company, complete } = await (await import('./quotes')).listedCompany(q.symbol, q.name);
      return complete ? company : new Provisional(company);
    }
  }
};

export const flatQuery = (query: NextApiRequest['query']): Query =>
  Object.fromEntries(
    Object.entries(query).flatMap(([name, value]) => {
      const text = Array.isArray(value) ? value.join(',') : value;
      return text === undefined || name === 'path' ? [] : [[name, text]];
    })
  );

/** HTTP status for a failure. 502 and 504 tell the client to fall back to what it has. */
export const statusOf = (error: unknown): number => {
  if (!(error instanceof MirrorError)) return 502;
  if (error.reason === 'invalid-url' || error.reason === 'private-address') return 400;
  if (error.reason === 'timeout') return 504;
  if (error.reason === 'busy') return 429;
  return 502;
};
