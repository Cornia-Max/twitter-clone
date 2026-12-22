import type { GeoPlace, Ms } from './common';
import type { PageEdit } from './sites';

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
  /** Badge of the organisation this account belongs to, shown next to the check mark. */
  affiliation?: { name: string; imageUrl?: string };
  sourceUrl: string;
  /** Which provider answered: 'x-api' (official, needs the player's token) or 'embed' (public embed service). */
  via: 'x-api' | 'embed';
  /** Newest first, reposts included (see `repostOf`). */
  latest: MirrorXPost[];
  /** Older posts the platform itself puts forward as this account's best. Not every account has them. */
  highlights?: MirrorXPost[];
}

export interface MirrorXPost {
  id: string;
  handle: string;
  name: string;
  avatarUrl: string;
  verified?: MirrorXProfile['verified'];
  authorFollowers?: number;
  text: string;
  createdAt: Ms;
  likes: number;
  reposts: number;
  replies: number;
  views?: number;
  quotes?: number;
  bookmarks?: number;
  /** When `card` is set and has a picture, the same picture is also media[0]: render the card OR the media. */
  media: {
    kind: 'image' | 'video' | 'gif';
    url: string;
    posterUrl?: string;
    width?: number;
    height?: number;
    durationMs?: number;
    alt?: string;
  }[];
  /** Link preview. */
  card?: { url: string; domain: string; title?: string; description?: string; imageUrl?: string };
  poll?: { options: { label: string; votes: number }[]; endsAt?: Ms };
  communityNote?: string;
  replyToId?: string;
  replyToHandle?: string;
  quoteUrl?: string;
  /** The quoted post, when the source included it. Otherwise xPost(id in quoteUrl). */
  quote?: MirrorXPost;
  /** This entry is a repost: show `repostOf`, or load xPost(repostOfId). `text` then starts with "RT @handle: ". */
  repostOfId?: string;
  repostOf?: MirrorXPost;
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
  /** Sanitised reader HTML: text formatting, links, lists, tables, figures. The hero image is not repeated in it. */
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
  /** OpenRouter id, e.g. 'anthropic/claude-opus-5.6'. The part before the slash is the vendor's slug. */
  id: string;
  /** Without the vendor: 'Claude Opus 5.6'. */
  name: string;
  /** Display name: 'Anthropic'. */
  vendor: string;
  createdAt: Ms;
  contextLength: number;
  inputPerMUsd: number;
  outputPerMUsd: number;
  description: string;
  modalities: string[];
  openWeights?: boolean;
  huggingFaceId?: string;
}

export interface GpuPriceItem {
  name: string;
  vramGb: number;
  secureUsd?: number;
  communityUsd?: number;
  spotUsd?: number;
  /** 'High' | 'Medium' | 'Low' right now; missing when none are free. */
  stock?: string;
  /** Provider id, e.g. 'NVIDIA GeForce RTX 4090'. */
  id?: string;
}

export interface WeatherNow {
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKph: number;
  code: number;
  isDay: boolean;
  hourly: { at: Ms; tempC: number; code: number; precipProb: number }[];
  /** `at` is local midnight of the day. */
  daily: {
    at: Ms;
    minC: number;
    maxC: number;
    code: number;
    precipProb: number;
    sunriseAt?: Ms;
    sunsetAt?: Ms;
  }[];
  gustKph?: number;
  windDirection?: number;
  pressureHpa?: number;
  uvIndex?: number;
  visibilityKm?: number;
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

export interface RawResponse {
  status: number;
  contentType: string;
  body: string;
  /** Set when `body` is base64. */
  encoding?: 'base64';
  /** After redirects. */
  url?: string;
  /** The harmless ones: date, server, last-modified, etag, location, content-length... */
  headers?: Record<string, string>;
  /** The body was longer than the cap. */
  truncated?: boolean;
}

/**
 * What a mirrored page (MirrorApi.pageUrl) tells the window that embeds it, via postMessage. The frame has an opaque
 * origin, so check `event.source === iframe.contentWindow` instead of `event.origin`, and treat every field as
 * untrusted text.
 */
export type PageMessage =
  /** Parsed and painted. `url` is the address after redirects, `title` the document title ('' when it has none). */
  | {
      type: 'mirror:loaded';
      url: string;
      title: string;
      icon?: string;
      themeColor?: string;
      /** Set when our own error page is showing instead: 'dns' | 'timeout' | 'refused' | 'forbidden' | 'needs-js' ... */
      error?: string;
    }
  /** A link was clicked or a GET form submitted. Nothing happens unless the embedder loads pageUrl(url). */
  | { type: 'mirror:navigate'; url: string; newTab: boolean }
  /** Vertical scroll position in px, at most ten times a second; `max` is the furthest possible. */
  | { type: 'mirror:scroll'; y: number; max: number }
  /** The page asked for something a read-only mirror does not do: 'post-form' | 'sign-in' | 'download'. */
  | { type: 'mirror:blocked'; reason: string }
  /** Answer to 'mirror:find'. */
  | { type: 'mirror:found'; text: string; count: number };

/** What the embedder may send to `iframe.contentWindow` (targetOrigin '*'). */
export type PageCommand =
  | { type: 'mirror:scrollTo'; y: number }
  /** Highlights and scrolls to the next match. An empty text clears the selection. */
  | { type: 'mirror:find'; text: string; backwards?: boolean }
  /** Lays what the owner of the page changed in this world over it (src/world/sites.ts). Replaces earlier edits. */
  | { type: 'mirror:edit'; edits: PageEdit[] };

export interface MirrorApi {
  xProfile(handle: string): Promise<MirrorXProfile | null>;
  xPost(id: string, handle?: string): Promise<MirrorXPost | null>;
  /** Real replies under a post, best first. */
  xReplies(postId: string): Promise<MirrorXPost[]>;
  /** Official API only (player supplied token); [] otherwise. Supports X search operators. */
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
  /** Completions of a half-typed search, for the address bar. */
  suggest(query: string): Promise<string[]>;
  article(url: string): Promise<ArticleView | null>;
  /**
   * URL of a script-free snapshot of a real page, for `<iframe sandbox='allow-scripts'>`. See PageMessage for what it
   * reports. `theme` only affects our own error pages and plain-text/image viewers.
   */
  pageUrl(url: string, options?: { theme?: 'dark' | 'light' }): string;
  /**
   * Raw GET of a public resource (robots-respecting, up to 5 MB), for curl/requests in the simulated terminal. Any HTTP
   * status is a result; null means the host could not be reached. Binary bodies arrive base64-encoded (see `encoding`);
   * `base64: true` asks for that with text too.
   */
  raw(url: string, options?: { base64?: boolean }): Promise<RawResponse | null>;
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
  /**
   * `params` as on the Hub: search, author, filter (comma-separated tags), pipeline_tag, library, language, license, sdk,
   * sort ('trending' | 'likes' | 'downloads' | 'created' | 'modified') and limit (up to 200, default 30).
   */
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
  /** First rows (up to 500) of a dataset, via the public datasets-server. */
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
