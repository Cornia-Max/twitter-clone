import type { MirrorApi } from '@/contracts/mirror';

const nothing = (): Promise<null> => Promise.resolve(null);
const none = (): Promise<never[]> => Promise.resolve([]);

/** Read-only windows onto the real world. */
export const mirror: MirrorApi = {
  xProfile: nothing,
  xPost: nothing,
  xSearch: none,
  trends: none,
  news: none,
  hackerNews: none,
  webSearch: none,
  article: nothing,
  pageUrl: (url) => `/api/mirror/page?url=${encodeURIComponent(url)}`,
  raw: nothing,
  faviconUrl: (domain, size = 64) => `/api/mirror/favicon?domain=${encodeURIComponent(domain)}&size=${size}`,
  wikiSearch: none,
  wikiSummary: nothing,
  images: none,
  hfList: none,
  hfRepo: nothing,
  hfReadme: nothing,
  hfOwner: nothing,
  hfRows: nothing,
  hfPapers: none,
  aiModels: none,
  gpuPrices: none,
  githubRepo: nothing,
  githubTree: none,
  weather: nothing,
  hazards: none,
  reverseGeocode: nothing,
  searchPlace: none,
  domain: nothing
};
