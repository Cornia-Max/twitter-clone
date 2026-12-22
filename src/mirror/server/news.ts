import { requestOk } from './http';
import { webSearch } from './websearch';
import { mergeNews, parseBingNews, parseFeed, parseGoogleNews, parseTrends, similarity } from './feeds';
import { Lru } from './limits';
import { linkMetas } from './meta';
import { hostOf } from './text';
import { GOOGLE_TOPIC, PUBLISHERS, topicOf } from './publishers';
import type { NewsItem, TrendItem } from '@/contracts/mirror';

const MINUTE = 60_000;
const feeds = new Lru<NewsItem[]>(120);
/** Google News links lead to a redirector; remembering their headline lets us find the article itself later. */
const headlineOf = new Lru<NewsItem>(3000);

const XML = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.8';

async function feed(url: string, parse: (xml: string) => NewsItem[]): Promise<NewsItem[]> {
  const cached = feeds.get(url);
  if (cached) return cached;
  try {
    const items = parse((await requestOk(url, { accept: XML, timeoutMs: 6000 })).text());
    feeds.set(url, items, 5 * MINUTE);
    return items;
  } catch {
    // Remember the failure for a moment: a publisher that blocks us should not be asked on every refresh.
    feeds.set(url, feeds.stale(url) ?? [], 2 * MINUTE);
    return feeds.stale(url) ?? [];
  }
}

export interface NewsQuery {
  query?: string;
  topic?: string;
  countryCode?: string;
  lang?: string;
  limit?: number;
}

export async function news({
  query,
  topic,
  countryCode = 'US',
  lang = 'en',
  limit = 40
}: NewsQuery): Promise<NewsItem[]> {
  const country = /^[a-z]{2}$/i.test(countryCode) ? countryCode.toUpperCase() : 'US';
  const language = /^[a-z]{2}$/i.test(lang) ? lang.toLowerCase() : 'en';
  const known = query ? null : topicOf(topic);
  const search = query || (known ? (known === 'ai' ? 'artificial intelligence' : undefined) : topic);
  const locale = `hl=${language}-${country}&gl=${country}&ceid=${country}:${language}`;
  const market = `setmkt=${language}-${country}`;
  const section = known && GOOGLE_TOPIC[known];

  const google = search
    ? `search?q=${encodeURIComponent(search)}&${locale}`
    : section
      ? `headlines/section/topic/${section}?${locale}`
      : `?${locale}`;
  const jobs = [
    feed(`https://news.google.com/rss${google.startsWith('?') ? '' : '/'}${google}`, parseGoogleNews),
    // Bing's feed only answers real searches, not sections.
    ...(search
      ? [
          feed(
            `https://www.bing.com/news/search?q=${encodeURIComponent(search)}&format=rss&${market}&qft=sortbydate%3d%221%22`,
            parseBingNews
          )
        ]
      : []),
    ...(known && language === 'en'
      ? PUBLISHERS[known].map(([source, url]) => feed(url, (xml) => parseFeed(xml, source)))
      : [])
  ];

  // Slow publishers must not hold up the front page: whatever is in after 3.5 s is what gets shown.
  const done: NewsItem[][] = [];
  const all = Promise.all(
    jobs.map(async (job, i) => {
      done[i] = await job;
    })
  );
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 3500))]);
  if (!done.some((items) => items?.length)) await all;
  const items = mergeNews(done.filter(Boolean), Math.min(Math.max(limit, 1), 100));
  if (!items.length) throw new Error('No news source answered');
  for (const item of items)
    if (item.url.includes('news.google.com')) headlineOf.set(item.url, item, 1440 * MINUTE);
  // Some publishers leave the picture out of their feed; their pages name it.
  const bare = items.filter((item) => !item.imageUrl && !item.url.includes('news.google.com')).slice(0, 16);
  const metas = await linkMetas(
    bare.map((item) => item.url),
    1500
  );
  return items.map((item) => ({ ...item, imageUrl: item.imageUrl ?? metas.get(item.url)?.imageUrl }));
}

/** The article behind a Google News link we handed out, found by its headline. */
export async function resolveNewsLink(url: string): Promise<string> {
  const item = hostOf(url) === 'news.google.com' ? headlineOf.get(url) : undefined;
  if (!item) return url;
  const wanted = new Set(item.title.toLowerCase().match(/[\p{L}\p{N}]+/gu));
  const scope = item.sourceDomain ? ` site:${item.sourceDomain}` : '';
  const results = await webSearch(`${item.title}${scope}`).catch(() => []);
  const hit = results.find(
    (result) =>
      (!item.sourceDomain || result.site.endsWith(item.sourceDomain)) &&
      similarity(wanted, new Set(result.title.toLowerCase().match(/[\p{L}\p{N}]+/gu))) >= 0.7
  );
  return hit?.url ?? url;
}

export async function trends(countryCode: string): Promise<TrendItem[]> {
  const geo = /^[a-z]{2}$/i.test(countryCode) ? countryCode.toUpperCase() : 'US';
  return parseTrends(
    (await requestOk(`https://trends.google.com/trending/rss?geo=${geo}`, { accept: XML })).text()
  );
}
