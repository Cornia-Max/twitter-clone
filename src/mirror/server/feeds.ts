import { XMLParser } from 'fast-xml-parser';
import { clip, hostOf, httpsUrl, plain, toMs } from './text';
import type { NewsItem, TrendItem } from '@/contracts/mirror';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: '#',
  // Our own decoder runs afterwards; leaving entities alone also keeps entity bombs inert.
  processEntities: false,
  parseTagValue: false,
  parseAttributeValue: false
});

type Node = string | { [key: string]: Node | Node[] | undefined };
const list = (node: Node | Node[] | undefined): Node[] =>
  node === undefined ? [] : Array.isArray(node) ? node : [node];
const child = (node: Node | undefined, key: string): Node | undefined =>
  typeof node === 'object' ? list(node[key])[0] : undefined;
const text = (node: Node | undefined): string =>
  typeof node === 'string' ? node : typeof node === 'object' ? text(child(node, '#')) : '';

const strip = (xml: string): string => xml.replace(/<!DOCTYPE[\s\S]*?(?:\[[\s\S]*?\])?>/i, '');

function entries(xml: string): { items: Node[]; channel: Node | undefined } {
  const root = parser.parse(strip(xml)) as { [key: string]: Node };
  const channel = child(root.rss, 'channel') ?? child(root, 'feed') ?? child(root, 'rdf:RDF');
  if (typeof channel !== 'object') return { items: [], channel };
  const rdf = root['rdf:RDF'];
  const items = channel.item ?? channel.entry ?? (typeof rdf === 'object' ? rdf.item : undefined);
  return { items: list(items), channel };
}

/** Stable id of an item, so React keys and "already seen" checks survive a refetch. */
export function hash(value: string): string {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < value.length; i++)
    h = ((h ^ BigInt(value.charCodeAt(i))) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(36);
}

const TRACKING =
  /^(utm_\w+|cmpid|cid|ref|smid|fbclid|gclid|ncid|traffic_source|at_medium|at_campaign|guccounter)$/i;
export function cleanLink(value: string): string {
  try {
    const url = new URL(value);
    if (url.protocol === 'http:') url.protocol = 'https:';
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    return url.href.replace(/\?$/, '');
  } catch {
    return value;
  }
}

function imageOf(item: Node): string | undefined {
  const candidates = [
    ...list(typeof item === 'object' ? item['media:content'] : undefined),
    ...list(typeof item === 'object' ? item['media:thumbnail'] : undefined),
    ...list(child(item, 'media:group')).flatMap((g) =>
      list(typeof g === 'object' ? g['media:content'] : undefined)
    ),
    ...list(typeof item === 'object' ? item.enclosure : undefined)
  ];
  const usable = candidates.filter((node) => {
    const type = `${text(child(node, '@type'))} ${text(child(node, '@medium'))}`.trim();
    return !type || /image/.test(type);
  });
  const widest = usable.sort(
    (a, b) => Number(text(child(b, '@width')) || 0) - Number(text(child(a, '@width')) || 0)
  )[0];
  const fromTag = httpsUrl(text(child(widest, '@url')));
  if (fromTag) return fromTag;
  const html = text(child(item, 'content:encoded')) || text(child(item, 'description'));
  const inline = /<img[^>]+src=["']([^"']+)/i.exec(
    html
      .replace(/&lt;/g, '<')
      .replace(/&quot;/g, '"')
      .replace(/&gt;/g, '>')
  );
  const url = httpsUrl(inline?.[1]);
  return url && !/pixel|1x1|feedburner|doubleclick|\/b\.gif/i.test(url) ? url : undefined;
}

const linkOf = (item: Node): string => {
  const plainLink = text(child(item, 'link')).trim();
  if (plainLink) return plainLink;
  const links = typeof item === 'object' ? list(item.link) : [];
  const best = links.find((l) => ['', 'alternate'].includes(text(child(l, '@rel')))) ?? links[0];
  return text(child(best, '@href'));
};

const dateOf = (item: Node): number =>
  toMs(
    text(child(item, 'pubDate')) ||
      text(child(item, 'published')) ||
      text(child(item, 'dc:date')) ||
      text(child(item, 'updated'))
  );

/** RSS 2.0, Atom and RDF. */
export function parseFeed(xml: string, source: string): NewsItem[] {
  return entries(xml).items.flatMap((item): NewsItem[] => {
    const title = plain(text(child(item, 'title')));
    const url = cleanLink(plain(linkOf(item)));
    const publishedAt = dateOf(item);
    if (!title || !/^https:/.test(url) || !publishedAt) return [];
    const snippet = clip(plain(text(child(item, 'description')) || text(child(item, 'summary'))), 280);
    return [
      {
        id: hash(url),
        title,
        url,
        source,
        sourceDomain: hostOf(url),
        publishedAt,
        imageUrl: imageOf(item),
        snippet: snippet && snippet !== title ? snippet : undefined
      }
    ];
  });
}

/** Google News: the title carries " - Publisher" and links go through a redirector. */
export function parseGoogleNews(xml: string): NewsItem[] {
  return entries(xml).items.flatMap((item): NewsItem[] => {
    const publisher = child(item, 'source');
    const source = plain(text(publisher));
    const full = plain(text(child(item, 'title')));
    const title = source && full.endsWith(` - ${source}`) ? full.slice(0, -source.length - 3) : full;
    const url = plain(linkOf(item));
    const publishedAt = dateOf(item);
    return title && url && publishedAt
      ? [
          {
            id: hash(url),
            title,
            url,
            source: source || 'Google News',
            sourceDomain: hostOf(plain(text(child(publisher, '@url')))) || undefined,
            publishedAt
          }
        ]
      : [];
  });
}

/** Bing News: links go through apiclick.aspx with the article in `url`. */
export function parseBingNews(xml: string): NewsItem[] {
  return entries(xml).items.flatMap((item): NewsItem[] => {
    const click = plain(linkOf(item));
    let target = click;
    try {
      target = new URL(click).searchParams.get('url') ?? click;
    } catch {
      return [];
    }
    const url = cleanLink(target);
    const image = httpsUrl(plain(text(child(item, 'News:Image'))));
    const title = plain(text(child(item, 'title')));
    const publishedAt = dateOf(item);
    if (!title || !publishedAt || !/^https:/.test(url)) return [];
    return [
      {
        id: hash(url),
        title,
        url,
        source: plain(text(child(item, 'News:Source'))).replace(/ on MSN(\.com)?$/i, '') || hostOf(url),
        sourceDomain: hostOf(url),
        publishedAt,
        imageUrl: image && `${image}&w=700&h=366&c=14`,
        snippet: clip(plain(text(child(item, 'description'))), 280) || undefined
      }
    ];
  });
}

export function parseBingWeb(xml: string): { title: string; url: string; snippet: string; site: string }[] {
  return entries(xml).items.flatMap((item) => {
    const url = plain(linkOf(item));
    const title = plain(text(child(item, 'title')));
    return title && /^https?:/.test(url)
      ? [{ title, url, snippet: plain(text(child(item, 'description'))), site: hostOf(url) }]
      : [];
  });
}

export function parseTrends(xml: string): TrendItem[] {
  return entries(xml).items.flatMap((item): TrendItem[] => {
    const title = plain(text(child(item, 'title')));
    if (!title) return [];
    const traffic = text(child(item, 'ht:approx_traffic')).replace(/[,+\s]/g, '');
    const scale = /m$/i.test(traffic) ? 1e6 : /k$/i.test(traffic) ? 1e3 : 1;
    return [
      {
        title,
        traffic: (parseFloat(traffic) || 0) * scale,
        news: (typeof item === 'object' ? list(item['ht:news_item']) : []).flatMap((entry) => {
          const url = plain(text(child(entry, 'ht:news_item_url')));
          return url
            ? [
                {
                  title: plain(text(child(entry, 'ht:news_item_title'))),
                  url: cleanLink(url),
                  source: plain(text(child(entry, 'ht:news_item_source'))),
                  imageUrl: httpsUrl(plain(text(child(entry, 'ht:news_item_picture'))))
                }
              ]
            : [];
        })
      }
    ];
  });
}

/* --------------------------------------------------- de-duplication --------------------------------------------------- */

const STOP = new Set(
  'a an the of to in on for and or is are was were be as at by with from it its his her their after over into new says say said how why what will has have not that this you your'.split(
    ' '
  )
);
const words = (title: string): Set<string> =>
  new Set(
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .split(/\s+/)
      .filter((word) => word.length > 1 && !STOP.has(word))
  );

/** Share of the smaller headline's words that both have. */
export function similarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared++;
  return shared / Math.min(a.size, b.size);
}

const isRedirect = (item: NewsItem): boolean => item.url.startsWith('https://news.google.com/');

/** How much a reader gets out of an entry: a readable address, a picture, a summary, and above all recency. */
const appeal = (item: NewsItem, now: number): number =>
  (isRedirect(item) ? 0 : 1) +
  (item.imageUrl ? 0.7 : 0) +
  (item.snippet ? 0.3 : 0) -
  Math.max(0, now - item.publishedAt) / (18 * 3_600_000);

/**
 * One entry per story. Of several versions the one with a direct link and a picture survives and takes over whatever
 * the others knew. When there are more stories than asked for, the most useful ones stay. Newest first. `lead` is how
 * many entries at the top of each list its editors consider the day's main stories.
 */
export function mergeNews(lists: NewsItem[][], limit: number, now = Date.now(), lead = 8): NewsItem[] {
  const leading = new Set(lists.flatMap((items) => items.slice(0, lead).map((item) => item.id)));
  const kept: { item: NewsItem; words: Set<string>; versions: number }[] = [];
  const score = (item: NewsItem): number =>
    (isRedirect(item) ? 0 : 2) + (item.imageUrl ? 1 : 0) + (item.snippet ? 0.5 : 0);
  const all = lists
    .flat()
    .filter((item) => item.publishedAt < now + 10 * 60_000)
    .sort((a, b) => score(b) - score(a) || b.publishedAt - a.publishedAt);
  for (const item of all) {
    const own = words(item.title);
    const twin = kept.find(
      (entry) =>
        entry.item.url === item.url ||
        (similarity(entry.words, own) >= (Math.min(own.size, entry.words.size) < 5 ? 1 : 0.75) &&
          Math.abs(entry.item.publishedAt - item.publishedAt) < 3 * 86_400_000)
    );
    if (!twin) kept.push({ item, words: own, versions: leading.has(item.id) ? 1 : 0 });
    else {
      twin.versions += leading.has(item.id) ? 1 : 0.5;
      twin.item = {
        ...twin.item,
        imageUrl: twin.item.imageUrl ?? item.imageUrl,
        snippet: twin.item.snippet ?? item.snippet
      };
    }
  }
  return kept
    .map(({ item, versions }) => ({ item, value: appeal(item, now) + Math.min(versions, 3) * 0.6 }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)
    .map((entry) => entry.item)
    .sort((a, b) => b.publishedAt - a.publishedAt);
}
