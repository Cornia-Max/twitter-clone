import { createSlice } from '@/kernel/slice';
import { clock, DAY } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { isArticlePath, noteForward, placeOf } from '@/world/sites';
import { labelOf } from './dom';
import type { Ms } from '@/contracts/common';

/** Where the news of an organisation is, found once: an article whose layout serves as pattern, and the list of them. */
interface Newsroom {
  articles: string[];
  list?: string;
  at: Ms;
}

export const newsrooms = createSlice('siteNewsrooms', () => ({ byHost: {} as Record<string, Newsroom> }));

const LIST =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(news|newsroom|blog|press|announcements?|updates|company\/news)$/i;
const NOT_NEWS =
  /\/(category|categories|tag|tags|topics?|authors?|page|careers?|jobs|events?|customers?|case-stud\w+|podcasts?|videos?|webinars?|rss|feed|company-announcements)(\/|$)/i;

interface Link {
  url: string;
  words: string;
}

async function linksOn(url: string): Promise<Link[]> {
  try {
    const response = await fetch(mirror.pageUrl(url));
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const info = JSON.parse(page.querySelector('script[data-info]')?.getAttribute('data-info') ?? '{}') as {
      url?: string;
    };
    if (info.url) noteForward(url, info.url);
    return [...page.querySelectorAll('a[href^="http"]')].map((link) => ({
      url: link.getAttribute('href')!.replace(/[?#].*$/, ''),
      words: labelOf(link) || (link.getAttribute('aria-label') ?? '')
    }));
  } catch {
    return [];
  }
}

const family = (host: string): string => host.split('.').slice(-2).join('.');

/** Articles among some links, the ones about the organisation's own news first. */
function articlesIn(links: Link[], host: string): string[] {
  const found = new Map<string, number>();
  for (const { url, words } of links) {
    const place = placeOf(url);
    const slug = place.path.split('/').pop() ?? '';
    if (family(place.host) !== family(host) || !isArticlePath(place.path) || NOT_NEWS.test(place.path))
      continue;
    const parts = slug.split('-').length + (/\d/.test(slug) ? 1 : 0);
    // '/news/ai-adoption' is a category, '/news/introducing-something-new' an article.
    if (parts < 2 || slug.length < 5) continue;
    const doubt =
      (parts < 3 && words.length < 28 ? 4 : 0) +
      (/research|engineering/.test(place.path) ? 1 : 0) +
      (place.host === host ? 0 : 1);
    found.set(url, Math.min(doubt, found.get(url) ?? 9));
  }
  return [...found].sort(([, a], [, b]) => a - b).map(([url]) => url);
}

/** A few real articles of an organisation, newest first as far as the site shows them. */
export async function newsroomOf(host: string): Promise<Newsroom> {
  const known = newsrooms.get().byHost[host];
  if (known && clock.now() - known.at < (known.articles.length ? 14 : 2) * DAY) return known;
  const home = await linksOn(`https://${host}/`);
  const lists = [
    ...new Set(
      home
        .filter(({ url }) => {
          const place = placeOf(url);
          return family(place.host) === family(host) && LIST.test(place.path);
        })
        .map(({ url }) => url)
    )
  ].sort((a, b) => Number(/blog|updates/.test(a)) - Number(/blog|updates/.test(b)));
  if (!lists.length) lists.push(`https://${host}/news`, `https://${host}/blog`);
  let articles: string[] = [];
  let list: string | undefined;
  for (const url of lists.slice(0, 3)) {
    articles = articlesIn(await linksOn(url), host);
    if (articles.length > 1) {
      list = url;
      break;
    }
  }
  if (articles.length < 2) articles = [...new Set([...articles, ...articlesIn(home, host)])];
  const found: Newsroom = { articles: articles.slice(0, 5), list, at: clock.now() };
  newsrooms.set((s) => void (s.byHost[host] = found));
  return found;
}

/** The article that turned out to serve best comes first from now on. */
export function preferArticle(host: string, url: string): void {
  newsrooms.set((s) => {
    const room = s.byHost[host];
    if (room) room.articles = [url, ...room.articles.filter((other) => other !== url)];
  });
}

/** Where a new article belongs: next to the others. */
export function folderFor({ articles, list }: Newsroom, template: string): string {
  const folder = (url: string): string => url.replace(/[^/]+\/?$/, '');
  const own = folder(template);
  const shared = articles.filter((url) => folder(url) === own).length > 1;
  return shared || !list ? own : `${list.replace(/\/$/, '')}/`;
}
