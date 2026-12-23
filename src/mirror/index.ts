import { secrets } from '@/world/settings';
import { best, subjectOf } from './archive';
import { commons } from './commons';
import { file } from './file';
import { filledUp } from './open-search';
import { layered } from './layers';
import { ask } from './store';
import type { MirrorApi } from '@/contracts/mirror';
import type { WebResult } from './server/relevance';

export { useMirror } from './use-mirror';
export type { MirrorState } from './use-mirror';

/** The player's own X API token, when they entered one. It goes to our own server and from there only to X. */
const xToken = (): Record<string, string> | undefined => {
  const token = secrets.get().xBearerToken.trim();
  return token ? { 'x-mirror-x-token': token } : undefined;
};
const cleanHandle = (handle: string): string => handle.trim().replace(/^@/, '').toLowerCase();
const isHandle = (handle: string): boolean => /^\w{1,15}$/.test(handle);
const coordinates = (lat: number, lon: number): { lat: string; lon: string } => ({
  lat: lat.toFixed(2),
  lon: lon.toFixed(2)
});
const symbolOf = (symbol: string): string => symbol.trim().toUpperCase().replace('.', '-');
const REPO = /^[\w.-]+(\/[\w.-]+)?$/;

/** The real world as it is, without what was changed in this one. Only for the module that shows both. */
export const untouched: MirrorApi = {
  xProfile: async (handle) =>
    isHandle(cleanHandle(handle))
      ? ask('x.profile', 'x/profile', { handle: cleanHandle(handle) }, null, xToken())
      : null,
  xCounts: async (handles) => {
    const wanted = [...new Set(handles.map(cleanHandle).filter(isHandle))].sort().slice(0, 20);
    return wanted.length
      ? ask('x.post', 'x/counts', { handles: wanted.join(',') }, { profiles: [], missing: [] })
      : { profiles: [], missing: [] };
  },
  xFind: ({ name, site, guesses }) =>
    ask(
      'domain',
      'x/find',
      { name: name.trim(), site, guess: guesses?.map(cleanHandle).join(',') },
      { profile: null, failed: true }
    ),
  xPosts: async (handle, { kind = 'posts', cursor } = {}) =>
    isHandle(cleanHandle(handle))
      ? ask(
          'x.post',
          'x/posts',
          { handle: cleanHandle(handle), kind: kind === 'posts' ? undefined : kind, cursor },
          { posts: [], failed: true }
        )
      : { posts: [] },
  xPost: async (id, handle) =>
    /^\d+$/.test(id)
      ? ask('x.post', 'x/post', { id, handle: handle && cleanHandle(handle) }, null, xToken())
      : null,
  xReplies: async (id) => (/^\d+$/.test(id) ? ask('x.post', 'x/replies', { id }, [], xToken()) : []),
  xSearch: async (query) => {
    const token = xToken();
    return token && query.trim() ? ask('x.search', 'x/search', { q: query.trim() }, [], token) : [];
  },
  trends: (countryCode) => ask('trends', 'trends', { country: countryCode }, []),
  news: ({ query, topic, countryCode, lang, limit }) =>
    ask('news', 'news', { query, topic, country: countryCode, lang, limit }, []),
  hackerNews: (kind, limit) => ask('hackerNews', 'hackernews', { kind, limit }, []),
  discordInvite: (code) => ask('discord', 'discord/invite', { code }, null),
  webSearch: async (query, page = 1) => {
    const q = query.trim();
    if (!q) return [];
    const results = await ask<WebResult[]>('search', 'search', { q, page }, []);
    return page === 1 ? filledUp(q, results) : results;
  },
  suggest: async (query) =>
    query.trim() ? ask('search', 'suggest', { q: query.trim().toLowerCase() }, []) : [],
  article: (url) => ask('article', 'article', { url }, null),
  pageUrl: (url, options) =>
    `/api/mirror/page?url=${encodeURIComponent(url)}${options?.theme ? `&theme=${options.theme}` : ''}`,
  raw: (url, options) => ask('raw', 'raw', { url, base64: options?.base64 ? 1 : undefined }, null),
  file,
  faviconUrl: (domain, size = 64) => `/api/mirror/favicon?domain=${encodeURIComponent(domain)}&size=${size}`,
  wikiSearch: async (query, limit) =>
    query.trim() ? ask('wiki', 'wiki/search', { q: query.trim(), limit }, []) : [],
  wikiSummary: async (title) =>
    title.trim() ? ask('wiki', 'wiki/summary', { title: title.trim() }, null) : null,
  images: async (query, limit = 20) => {
    const q = query.trim();
    if (!q) return [];
    const [first, second] = await Promise.all([
      commons.images(q, limit),
      ask<Awaited<ReturnType<MirrorApi['images']>>>('images', 'images', { q, limit }, [])
    ]);
    return [...first, ...second].slice(0, limit);
  },
  archive: async (query, limit = 8) => {
    const q = query.trim().toLowerCase();
    if (!subjectOf(q).length) return [];
    const museums = ask<Awaited<ReturnType<MirrorApi['archive']>>>('images', 'archive', { q, limit: 24 }, []);
    return best(await Promise.all([commons.archive(q), museums]), q, limit);
  },
  gifs: (query) => ask('gifs', 'gifs', { q: query?.trim().toLowerCase() }, { gifs: [], topics: [] }),
  typeface: async ({ family, weight, italic, size, text }) =>
    text
      ? ask('images', 'typeface', { family, weight, italic: italic ? 1 : undefined, size, text }, null)
      : null,
  hfList: (type, params) =>
    ask('hf.list', 'hf/list', Object.fromEntries(Object.entries({ type, ...params }).sort()), []),
  hfRepo: async (type, id) => (REPO.test(id) ? ask('hf.repo', 'hf/repo', { type, id }, null) : null),
  hfReadme: async (type, id) => (REPO.test(id) ? ask('hf.repo', 'hf/readme', { type, id }, null) : null),
  hfOwner: async (name) => (/^[\w.-]+$/.test(name) ? ask('hf.repo', 'hf/owner', { name }, null) : null),
  hfRows: async (id, limit) => (REPO.test(id) ? ask('hf.rows', 'hf/rows', { id, limit }, null) : null),
  hfPapers: () => ask('hf.list', 'hf/papers', {}, []),
  aiModels: () => ask('aiModels', 'models', {}, []),
  aiIndex: () => ask('aiModels', 'models/index', {}, null),
  aiBenchmarks: () => ask('aiModels', 'models/benchmarks', {}, null),
  arena: (board, category = 'overall') => ask('aiModels', 'models/arena', { board, category }, null),
  gpuPrices: () => ask('gpuPrices', 'gpus', {}, []),
  githubRepo: async (repo) => (REPO.test(repo) ? ask('github', 'github/repo', { repo }, null) : null),
  githubTree: async (repo, limit) =>
    REPO.test(repo) ? ask('github', 'github/tree', { repo, limit }, []) : [],
  pypiProject: (name) => ask('github', 'pypi/project', { name }, null),
  pypiOlder: (name) => ask('domain', 'pypi/older', { name }, []),
  pypiRelease: (name, version) => ask('article', 'pypi/release', { name, version }, null),
  playApp: (id) => ask('domain', 'play/app', { id, v: 2 }, null),
  playFind: async (query) =>
    query.trim() ? ask('search', 'play/find', { q: query.trim().toLowerCase() }, []) : [],
  youtubeVideo: (id) => ask('github', 'youtube/video', { id }, null),
  youtubeChannel: (path) => ask('github', 'youtube/channel', { channel: path }, null),
  youtubeShorts: (path) => ask('github', 'youtube/shorts', { channel: path }, []),
  weather: (lat, lon) => ask('weather', 'weather', coordinates(lat, lon), null),
  hazards: (lat, lon) => ask('weather', 'hazards', coordinates(lat, lon), []),
  reverseGeocode: (lat, lon) => ask('geo', 'geo/reverse', coordinates(lat, lon), null),
  searchPlace: async (query) =>
    query.trim() ? ask('geo', 'geo/search', { q: query.trim().toLowerCase() }, []) : [],
  domain: async (name) =>
    name.trim() ? ask('domain', 'domain', { name: name.trim().toLowerCase() }, null) : null,
  // 'raw' answers are not kept here: the server has the cache, and the market keeps its own book of last prices.
  quotes: async (symbols) =>
    symbols.length
      ? ask('raw', 'quotes', { symbols: [...new Set(symbols.map(symbolOf))].sort().join(',') }, [])
      : [],
  priceHistory: (symbol, range) =>
    ask(
      range === '1D' || range === '1W' ? 'raw' : 'news',
      'quotes/history',
      { symbol: symbolOf(symbol), range },
      null
    ),
  tickers: async (query) =>
    query.trim() ? ask('search', 'quotes/search', { q: query.trim().toLowerCase() }, []) : [],
  listedCompany: (symbol, name) => ask('wiki', 'quotes/company', { symbol: symbolOf(symbol), name }, null)
};

/** Read-only windows onto the real world. Nothing here throws: no answer is null or []. */
export const mirror: MirrorApi = layered(untouched);
