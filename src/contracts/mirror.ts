import type { GeoPlace, Ms } from './common';

/**
 * Read-only windows onto the real world. Everything here is fetched through our own /api/mirror routes, cached, and
 * may be unavailable: every method resolves to null/[] rather than throwing.
 */
export interface MirrorXProfile {
  handle: string;
  id: string;
  name: string;
  bio: string;
  avatarUrl: string;
  bannerUrl?: string;
  location?: string;
  website?: string;
  followers: number;
  following: number;
  posts: number;
  joinedAt: Ms;
  verified: 'none' | 'blue' | 'gold' | 'grey';
  protected: boolean;
  sourceUrl: string;
  /** Which provider answered: 'x-api' (official, needs the player's token) or 'embed' (public embed service). */
  via: 'x-api' | 'embed';
  latest: MirrorXPost[];
}

export interface MirrorXPost {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string;
  text: string;
  createdAt: Ms;
  likes: number;
  reposts: number;
  replies: number;
  views?: number;
  media: {
    kind: 'image' | 'video' | 'gif';
    url: string;
    posterUrl?: string;
    width?: number;
    height?: number;
    durationMs?: number;
  }[];
  replyToId?: string;
  replyToHandle?: string;
  quoteUrl?: string;
  sourceUrl: string;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  sourceDomain?: string;
  publishedAt: Ms;
  imageUrl?: string;
  snippet?: string;
}

export interface TrendItem {
  title: string;
  traffic: number;
  news: { title: string; url: string; source: string; imageUrl?: string }[];
}

export interface ArticleView {
  url: string;
  title: string;
  site: string;
  byline?: string;
  publishedAt?: Ms;
  heroImage?: string;
  /** Sanitised reader HTML. */
  html: string;
  text: string;
}

export interface HfListItem {
  id: string;
  author: string;
  likes: number;
  downloads: number;
  trendingScore: number;
  pipeline?: string;
  library?: string;
  tags: string[];
  createdAt: Ms;
  updatedAt: Ms;
  private: boolean;
  gated: boolean;
  params?: number;
  /** Spaces only */
  sdk?: string;
  emoji?: string;
  title?: string;
}

export interface AiModelItem {
  id: string;
  name: string;
  vendor: string;
  createdAt: Ms;
  contextLength: number;
  inputPerMUsd: number;
  outputPerMUsd: number;
  description: string;
  modalities: string[];
}

export interface GpuPriceItem {
  name: string;
  vramGb: number;
  secureUsd?: number;
  communityUsd?: number;
  spotUsd?: number;
}

export interface WeatherNow {
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKph: number;
  code: number;
  isDay: boolean;
  hourly: { at: Ms; tempC: number; code: number; precipProb: number }[];
  daily: { at: Ms; minC: number; maxC: number; code: number; precipProb: number }[];
}

export interface HazardItem {
  id: string;
  kind: 'alert' | 'storm' | 'quake';
  title: string;
  detail: string;
  severity: 'minor' | 'moderate' | 'severe' | 'extreme';
  startsAt: Ms;
  endsAt?: Ms;
  lat?: number;
  lon?: number;
  url?: string;
}

export interface MirrorApi {
  xProfile(handle: string): Promise<MirrorXProfile | null>;
  xPost(id: string, handle?: string): Promise<MirrorXPost | null>;
  /** Official API only (player supplied token); [] otherwise. */
  xSearch(query: string): Promise<MirrorXPost[]>;
  trends(countryCode: string): Promise<TrendItem[]>;
  news(opts: {
    query?: string;
    topic?: string;
    countryCode?: string;
    lang?: string;
    limit?: number;
  }): Promise<NewsItem[]>;
  hackerNews(
    kind: 'top' | 'new' | 'best' | 'show' | 'ask',
    limit?: number
  ): Promise<
    { id: string; title: string; url: string; points: number; author: string; comments: number; at: Ms }[]
  >;
  /** Real web results for the simulated Google. */
  webSearch(
    query: string,
    page?: number
  ): Promise<{ title: string; url: string; snippet: string; site: string }[]>;
  article(url: string): Promise<ArticleView | null>;
  /** URL of a script-free snapshot of a real page, for a sandboxed iframe. */
  pageUrl(url: string): string;
  /** Raw GET of a public resource as text (robots-respecting, size-capped), for curl/requests in the simulated terminal. */
  raw(url: string): Promise<{ status: number; contentType: string; body: string } | null>;
  /** Proxied brand icon of any domain. */
  faviconUrl(domain: string, size?: number): string;
  wikiSearch(
    query: string,
    limit?: number
  ): Promise<{ title: string; snippet: string; url: string; imageUrl?: string }[]>;
  wikiSummary(
    title: string
  ): Promise<{ title: string; extract: string; url: string; imageUrl?: string; description?: string } | null>;
  images(
    query: string,
    limit?: number
  ): Promise<
    {
      url: string;
      thumbUrl: string;
      title: string;
      width: number;
      height: number;
      credit: string;
      sourceUrl: string;
    }[]
  >;
  hfList(type: 'models' | 'datasets' | 'spaces', params: Record<string, string>): Promise<HfListItem[]>;
  hfRepo(
    type: 'models' | 'datasets' | 'spaces',
    id: string
  ): Promise<
    | (HfListItem & { siblings: { path: string; size?: number }[]; license?: string; baseModel?: string })
    | null
  >;
  hfReadme(type: 'models' | 'datasets' | 'spaces', id: string): Promise<string | null>;
  hfOwner(name: string): Promise<{
    name: string;
    fullname: string;
    avatarUrl?: string;
    isOrg: boolean;
    verified: boolean;
    numModels: number;
    numDatasets: number;
    numSpaces: number;
    numFollowers: number;
    numUsers: number;
  } | null>;
  /** First rows of a dataset, as text, via the public datasets-server. */
  hfRows(
    datasetId: string,
    limit?: number
  ): Promise<{ rows: Record<string, unknown>[]; numRows?: number; numBytes?: number } | null>;
  hfPapers(): Promise<
    {
      id: string;
      title: string;
      summary: string;
      upvotes: number;
      authors: string[];
      publishedAt: Ms;
      imageUrl?: string;
    }[]
  >;
  aiModels(): Promise<AiModelItem[]>;
  gpuPrices(): Promise<GpuPriceItem[]>;
  githubRepo(fullName: string): Promise<{
    fullName: string;
    description: string;
    stars: number;
    forks: number;
    language: string;
    defaultBranch: string;
    readme?: string;
  } | null>;
  githubTree(fullName: string, limitFiles?: number): Promise<{ path: string; content: string }[]>;
  weather(lat: number, lon: number): Promise<WeatherNow | null>;
  hazards(lat: number, lon: number): Promise<HazardItem[]>;
  reverseGeocode(lat: number, lon: number): Promise<GeoPlace | null>;
  searchPlace(query: string): Promise<GeoPlace[]>;
  /** Real registration status via RDAP. */
  domain(
    name: string
  ): Promise<{ name: string; registered: boolean; registrar?: string; createdAt?: Ms } | null>;
}
