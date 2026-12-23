import type { GeoPlace, Ms } from './common';
import type { PageEdit, SiteLook } from './sites';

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
  /** Where `latest` ends. `xPosts` with this cursor gives what was posted before `than`. */
  older?: { cursor: string; than: Ms };
}

/** One page of an account's real timeline. */
/** The tops of several profiles, without posts. Handles in neither list could not be read right now. */
/** An app in the real Google Play. What the page does not say is left out. */
export interface MirrorPlayApp {
  id: string;
  title: string;
  developer: string;
  /** '500M+' */
  downloads?: string;
  rating?: number;
  ratings?: number;
  /** How many gave five, four, three, two and one star. */
  stars?: number[];
  icon?: string;
  /** Pictures of the store page, on Google's own servers. */
  screenshots?: string[];
  summary?: string;
  /** Plain text with line breaks. */
  description?: string;
  category?: string;
  contentRating?: string;
  updatedAt?: Ms;
  whatsNew?: string;
  website?: string;
}
/** The numbers below a video on YouTube. */
export interface MirrorVideo {
  id: string;
  views?: number;
  likes?: number;
}
export interface MirrorChannel {
  name: string;
  picture?: string;
  about?: string;
  /** '4.57M' */
  subscribers?: string;
  videos?: string;
  /** Its newest videos. */
  latest?: { id: string; title: string; views?: string; publishedAt?: Ms; seconds?: number }[];
}

export interface MirrorShort {
  id: string;
  title: string;
  /** '109K' */
  views?: string;
}

export interface MirrorXCounts {
  profiles: MirrorXProfile[];
  /** There is no such account. */
  missing: string[];
}
export interface MirrorXFound {
  profile: MirrorXProfile | null;
  /** Nobody could be asked; `profile: null` alone means that there is no such account. */
  failed?: boolean;
}

export interface MirrorXPage {
  posts: MirrorXPost[];
  /** What the replies among them answer, as far as X shows it with them. */
  parents?: MirrorXPost[];
  /** Asks for the page after this one; absent when there is nothing older. */
  cursor?: string;
  /** X could not be reached: this page says nothing about what is there. */
  failed?: true;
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
  /** An Article published with it. `body` is Markdown; a timeline only brings the `preview`, `xPost` the whole text. */
  article?: { title: string; preview: string; coverUrl?: string; body?: string };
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

/** A real Discord server as its public invite shows it to somebody who has not joined. */
export interface MirrorDiscordServer {
  /** Of the server itself: two invites with the same id lead to the same place. */
  id: string;
  /** Its own short address when it has one, else the code that was asked for. */
  code: string;
  name: string;
  description: string;
  icon?: string;
  banner?: string;
  splash?: string;
  members: number;
  online: number;
  boosts: number;
  verified: boolean;
  partnered: boolean;
  community: boolean;
  onboarding: boolean;
  guide: boolean;
  /** New members agree to rules before they can write. */
  screening: boolean;
  /** 0 none .. 4 highest. */
  verification: number;
  adult: boolean;
  /** The few letters members can wear beside their name. */
  tag?: string;
  /** Where the invite leads. `type` is Discord's number: 0 text, 5 announcements, 15 forum. */
  channel?: { name: string; type: number };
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

/** Where numbers come from. Shown wherever they are shown: the licence asks for it, and the player should know. */
export interface DataCredit {
  text: string;
  url: string;
  licence: string;
}

/** The Intelligence Index of Artificial Analysis as published, best first. */
export interface AiIndex {
  models: { name: string; index: number }[];
  credit: DataCredit;
}

export interface BenchmarkInfo {
  /** 'gpqa-diamond' */
  id: string;
  name: string;
  /** What it asks, for the widely known ones. */
  about?: string;
  /** 'percent' is 0..100. */
  unit: 'percent' | 'elo' | 'minutes';
  /** How many models have taken it. */
  models: number;
}

export interface BenchmarkedModel {
  /** 'Claude Opus 5.6' */
  name: string;
  /** 'Anthropic' */
  lab: string;
  country?: string;
  releasedAt: Ms;
  openWeights: boolean;
  /** 'API access', 'Limited access'... */
  access?: string;
  /** Floating-point operations of its training, where known or estimated by Epoch AI. */
  trainingFlop?: number;
  /** Epoch Capabilities Index: all tests in one number, with the range it may be in. */
  index?: { score: number; low: number; high: number };
  /** Best result per test id, and the thinking setting it was reached with. */
  scores: Record<string, { score: number; setting?: string }>;
}

/** Real results of real models, newest model first. Never mixed with invented ones without a mark. */
export interface AiBenchmarks {
  credit: DataCredit;
  newestAt: Ms;
  benchmarks: BenchmarkInfo[];
  models: BenchmarkedModel[];
}

/** What people preferred in blind tests, as Arena (LMArena) publishes it. */
export interface ArenaBoard {
  credit: DataCredit;
  board: string;
  category: string;
  categories: string[];
  publishedAt: Ms;
  rows: {
    rank: number;
    name: string;
    /** Lower-case key: 'anthropic', 'openai', 'google'... */
    lab: string;
    licence: string;
    rating: number;
    low: number;
    high: number;
    votes: number;
  }[];
}

export type ArenaBoardId =
  | 'text'
  | 'webdev'
  | 'vision'
  | 'document'
  | 'search'
  | 'agent'
  | 'text_to_image'
  | 'image_edit'
  | 'text_to_video'
  | 'image_to_video';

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

/** A file in one piece and with all its bytes, up to 64 MB. `refused`: longer than that, or its site wants no programs. */
export type MirrorFile =
  | {
      status: number;
      contentType: string;
      url: string;
      headers: Record<string, string>;
      body: Uint8Array;
      refused?: undefined;
    }
  | { refused: 'too-large' | 'robots' };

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
  | { type: 'mirror:blocked'; reason: string; url?: string }
  /** Answer to 'mirror:find'. */
  | { type: 'mirror:found'; text: string; count: number }
  /** Edits were laid over the page: for each one, whether what it was made for is still there. */
  | { type: 'mirror:edited'; results: { group: string; ok: boolean }[] }
  /** Answer to 'mirror:inspect'. */
  | ({ type: 'mirror:inspected' } & PageInspection)
  /** Somebody left a mail address in the newsletter box of a page. Answer with 'mirror:formDone'. */
  | { type: 'mirror:subscribe'; email: string; name: string }
  /**
   * A letter to the people behind the site was sent with a form. Answer with 'mirror:formDone'. Every other form of a
   * real site ends in 'mirror:blocked'.
   */
  | { type: 'mirror:form'; url: string; fields: [name: string, value: string][] };

/** A rendered page as a web team sees it, with everything changed so far. */
export interface PageInspection {
  /** The body. Every element carries data-mw-i, its index in `boxes`, and data-mw-p, its number in the untouched page. */
  html: string;
  /** [x, y, width, height, visible (0 or 1), font size] in CSS pixels, from the top left corner of the page. */
  boxes: number[][];
  /** Elements that are painted, as index and colour: what is put on them has to be legible there. */
  fills?: [number, string][];
  look: SiteLook;
  width: number;
  height: number;
  /** By how many pixels the page is wider than its window. */
  overflow: number;
}

/** What the embedder may send to `iframe.contentWindow` (targetOrigin '*'). */
export type PageCommand =
  | { type: 'mirror:scrollTo'; y: number }
  /** Highlights and scrolls to the next match. An empty text clears the selection. */
  | { type: 'mirror:find'; text: string; backwards?: boolean }
  /** Lays what the owner of the page changed in this world over it (src/world/sites.ts). Replaces earlier edits. */
  | { type: 'mirror:edit'; edits: PageEdit[] }
  | { type: 'mirror:inspect' }
  /** More of a page that is still being written: <main> and <footer> as they are now, and further style rules. */
  | { type: 'mirror:grow'; main: string; footer: string; css: string }
  /** The form was delivered; `text` stands in where the page has no words of its own for that. */
  | { type: 'mirror:formDone'; text: string };

/**
 * `name` of the iframe that shows a mirrored page. The page finds its edits there before it is painted, so the untouched
 * version never flashes up. Afterwards 'mirror:edit' replaces them.
 */
export const frameName = (edits: PageEdit[]): string =>
  edits.length ? JSON.stringify({ mirrorEdits: edits }) : '';

export type QuoteRange = '1D' | '1W' | '1M' | '3M' | 'YTD' | '1Y' | '5Y' | 'ALL';

/** A listed share or fund as its exchange sees it. Prices are in `currency`, not cents. */
export interface MarketQuote {
  symbol: string;
  name: string;
  exchange: string;
  currency: string;
  kind: 'stock' | 'etf' | 'other';
  /** Last trade, whichever session it happened in. */
  price: number;
  /** Last price of the regular session, and when it was made. */
  regular: number;
  at: Ms;
  /** Close of the trading day before `at`. */
  previousClose: number;
  dayHigh?: number;
  dayLow?: number;
  volume?: number;
  yearHigh?: number;
  yearLow?: number;
  /** The latest trading day with its early and late sessions, every five minutes. */
  day: { at: Ms; price: number }[];
}

export interface MarketBar {
  at: Ms;
  price: number;
  open?: number;
  high?: number;
  low?: number;
  volume?: number;
}

export interface MarketHistory {
  symbol: string;
  range: QuoteRange;
  bars: MarketBar[];
  /** Close just before the first bar. */
  previousClose?: number;
  /** Per share, by the day a holder starts to be entitled to it. */
  dividends: { at: Ms; amount: number }[];
  splits: { at: Ms; ratio: number }[];
}

/** From published accounts and Wikipedia; every field may be missing. */
export interface ListedCompany {
  symbol: string;
  sharesOutstanding?: number;
  netIncome?: number;
  revenue?: number;
  /** End of the last quarter in the two figures above, which cover twelve months. */
  asOf?: string;
  about?: string;
  aboutUrl?: string;
  ceo?: string;
  employees?: string;
  headquarters?: string;
  founded?: string;
}

export interface TickerItem {
  symbol: string;
  name: string;
  exchange: string;
  etf: boolean;
}

export interface Gif {
  id: string;
  /** A short film without sound, or a GIF file. Show it with `<Media>` as kind 'gif'. */
  url: string;
  /** Small and moving, for the grid. */
  thumbUrl: string;
  title: string;
  width: number;
  height: number;
  sourceUrl: string;
}
export interface GifTopic {
  term: string;
  /** Moving. */
  imageUrl: string;
}

export interface ArchivePicture {
  /** About 1000 pixels wide. */
  url: string;
  thumbUrl: string;
  title: string;
  /** Of the original. 0 when the archive does not say. */
  width: number;
  height: number;
  credit: string;
  sourceUrl: string;
}

export interface Typeface {
  family: string;
  /** What the family has, which may not be what was asked for. */
  weight: number;
  italic: boolean;
  dataUrl: string;
}

/** A project on the Python Package Index. */
export interface PypiProject {
  name: string;
  summary: string;
  /** Oldest first. */
  versions: string[];
  /** There are older ones: see MirrorApi.pypiOlder. */
  partial?: boolean;
}
/** The file pip installs on Linux for one version, read from the file itself. */
export interface PypiRelease {
  /** As the project writes it. */
  name: string;
  version: string;
  filename: string;
  url: string;
  size: number;
  /** Requires-Dist lines. Missing when only the source is there. */
  requires?: string[];
  requiresPython?: string;
  summary?: string;
  homepage?: string;
  license?: string;
  author?: string;
  /** Commands it installs: name to "module:function". */
  scripts?: Record<string, string>;
  /** What can be imported once it is installed. */
  modules?: string[];
}

export interface MirrorApi {
  xProfile(handle: string): Promise<MirrorXProfile | null>;
  /** Names, pictures and numbers of up to twenty accounts in one question. */
  xCounts(handles: string[]): Promise<MirrorXCounts>;
  /** The account of somebody real, by name and website: what their own site links to, or Wikidata, or a right guess. */
  xFind(who: { name: string; site?: string; guesses?: string[] }): Promise<MirrorXFound>;
  /**
   * What an account really posted, newest first, about twenty entries at a time: posts and reposts, the same with its
   * replies to others, or only posts with pictures and films. Pass `cursor` back for the older ones.
   */
  xPosts(
    handle: string,
    options?: { kind?: 'posts' | 'replies' | 'media'; cursor?: string }
  ): Promise<MirrorXPage>;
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
  /** What a Discord invite leads to. `missing`: no such invite. Null: nobody could be asked right now. */
  discordInvite(code: string): Promise<MirrorDiscordServer | { missing: true } | null>;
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
  /** GET for what is larger than `raw` brings: archives, datasets. Not cached. */
  file(url: string, onProgress?: (received: number, total?: number) => void): Promise<MirrorFile | null>;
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
  /** Tenor. Without a query: what is popular right now, and what people look for. */
  gifs(query?: string): Promise<{ gifs: Gif[]; topics: GifTopic[] }>;
  /** Public-domain pictures of museums and archives: old engravings, plates, photographs. May be cut up and changed. */
  archive(query: string, limit?: number): Promise<ArchivePicture[]>;
  /** A typeface of Google Fonts with only the characters of `text`. Null when there is no family of that name. */
  typeface(wanted: {
    family: string;
    weight: number;
    italic: boolean;
    /** Pixels. Some families are drawn differently for headlines and for small print. */
    size: number;
    text: string;
  }): Promise<Typeface | null>;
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
  /** What stands on the leaderboard of Artificial Analysis today. Null when it cannot be read. */
  aiIndex(): Promise<AiIndex | null>;
  /** Real benchmark results. Null when the source cannot be reached. */
  aiBenchmarks(): Promise<AiBenchmarks | null>;
  /** Real rankings from blind votes. `category`: 'overall', 'coding', 'math'... one of the board's `categories`. */
  arena(board: ArenaBoardId, category?: string): Promise<ArenaBoard | null>;
  gpuPrices(): Promise<GpuPriceItem[]>;
  githubRepo(fullName: string): Promise<{
    fullName: string;
    description: string;
    stars: number;
    forks: number;
    /** Unknown when only a counting service answered. */
    watchers?: number;
    language: string;
    defaultBranch: string;
    readme?: string;
  } | null>;
  githubTree(fullName: string, limitFiles?: number): Promise<{ path: string; content: string }[]>;
  /** Names in the form pip compares: lower case with dashes. */
  pypiProject(name: string): Promise<PypiProject | null>;
  pypiOlder(name: string): Promise<string[]>;
  pypiRelease(name: string, version: string): Promise<PypiRelease | null>;
  /** Null: no such app in the store, or it could not be asked. */
  playApp(id: string): Promise<MirrorPlayApp | null>;
  /** Package names of real Android apps for a few words, from Wikidata: 'com.spotify.music'. */
  playFind(query: string): Promise<string[]>;
  youtubeVideo(id: string): Promise<MirrorVideo | null>;
  /** '/@name' or '/channel/UC…' */
  youtubeChannel(path: string): Promise<MirrorChannel | null>;
  /** The newest Shorts of a channel, by the same path. */
  youtubeShorts(path: string): Promise<MirrorShort[]>;
  weather(lat: number, lon: number): Promise<WeatherNow | null>;
  hazards(lat: number, lon: number): Promise<HazardItem[]>;
  reverseGeocode(lat: number, lon: number): Promise<GeoPlace | null>;
  searchPlace(query: string): Promise<GeoPlace[]>;
  /** Real registration status via RDAP. */
  domain(name: string): Promise<{
    name: string;
    registered: boolean;
    registrar?: string;
    createdAt?: Ms;
    expiresAt?: Ms;
    /** Where the name is delegated to. Marketplaces and parking pages are recognised by them. */
    nameservers?: string[];
  } | null>;
  /** Delayed prices of up to 25 shares at once. Symbols nobody knows are left out. */
  quotes(symbols: string[]): Promise<MarketQuote[]>;
  priceHistory(symbol: string, range: QuoteRange): Promise<MarketHistory | null>;
  /** Shares and funds listed in the United States, by symbol or name. */
  tickers(query: string): Promise<TickerItem[]>;
  listedCompany(symbol: string, name: string): Promise<ListedCompany | null>;
}
