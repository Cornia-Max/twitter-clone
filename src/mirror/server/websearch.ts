import { parseBingNews, parseBingWeb } from './feeds';
import { getJson, requestOk } from './http';
import { hostOf } from './text';
import { storiesFromAlgolia, wikiSearch } from './knowledge';

export interface WebResult {
  title: string;
  url: string;
  snippet: string;
  site: string;
}

const XML = 'application/rss+xml, application/xml;q=0.9, */*;q=0.8';
const STOP = new Set(
  'a an the of to in on for and or is are was be as at by with from it how what why when where who which do does can i my me you your best vs'.split(
    ' '
  )
);

const tokens = (text: string): string[] =>
  (
    text
      .toLowerCase()
      .normalize('NFKD')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).filter((word) => word.length > 1);
/** "tuning", "tuned" and "tune" are the same word to somebody searching. */
const stem = (word: string): string =>
  word.length > 4 ? word.replace(/(ings?|ed|es|s|e)$/, '').replace(/(.)\1$/, '$1') : word.replace(/s$/, '');

/** Share of the meaningful words of the query that a result mentions, 0..1. */
export function coverage(query: string, result: WebResult): number {
  const wanted = [
    ...new Set(
      tokens(query)
        .filter((word) => !STOP.has(word))
        .map(stem)
    )
  ];
  if (!wanted.length) return 1;
  const present = new Set(tokens(`${result.title} ${result.snippet} ${result.url}`).map(stem));
  const compact = `${result.title}${result.url}`.toLowerCase().replace(/[^a-z\d]/g, '');
  return wanted.filter((word) => present.has(word) || compact.includes(word)).length / wanted.length;
}

/** Interleaves sources by relevance, best first, one entry per address and at most three per site. */
export function rank(
  query: string,
  sources: { weight: number; results: WebResult[] }[],
  limit = 10
): WebResult[] {
  const seen = new Set<string>();
  const perSite = new Map<string, number>();
  return sources
    .flatMap(({ weight, results }) =>
      results.map((result, position) => ({
        result,
        score: coverage(query, result) ** 2 * weight - position * 0.02
      }))
    )
    .sort((a, b) => b.score - a.score)
    .filter(({ result, score }) => {
      const key = result.url
        .replace(/^https?:\/\/(www\.|m\.)?/, '')
        .replace(/[/#?].*$/, (rest) => rest.replace(/[/#]+$/, ''));
      const count = perSite.get(result.site) ?? 0;
      if (seen.has(key) || count >= 3 || score < 0.12) return false;
      seen.add(key);
      perSite.set(result.site, count + 1);
      return true;
    })
    .slice(0, limit)
    .map(({ result }) => result);
}

const bing = async (query: string, first: number): Promise<WebResult[]> =>
  parseBingWeb(
    (
      await requestOk(
        `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&first=${first}&count=10`,
        { accept: XML }
      )
    ).text()
  );

/** The query with its most telling words first: names and abbreviations, then long words. */
export const refocus = (query: string): string => {
  const weight = (word: string): number => (/\p{Lu}/u.test(word) ? 20 : 0) + word.length;
  return query
    .split(/\s+/)
    .filter((word) => word && !STOP.has(word.toLowerCase()))
    .sort((a, b) => weight(b) - weight(a))
    .join(' ');
};

/** The value, or [] when it fails or takes longer than the player would wait. */
const soon = (work: Promise<WebResult[]>): Promise<WebResult[]> =>
  Promise.race([
    work.catch((): WebResult[] => []),
    new Promise<WebResult[]>((resolve) => setTimeout(resolve, 3000, []))
  ]);

/**
 * Bing's feed answers names and short queries well, but falls back to the first word of longer ones. When its results
 * miss the question, guides from its news index, Wikipedia, Hacker News and Stack Overflow fill in.
 */
export async function webSearch(query: string, page = 1): Promise<WebResult[]> {
  const index = Math.max(1, Math.min(page, 20)) - 1;
  const main = await bing(query, index * 10 + 1).catch((): WebResult[] => []);
  const quality = main.length ? main.reduce((sum, r) => sum + coverage(query, r), 0) / main.length : 0;
  if (quality >= 0.6) return main;

  const q = encodeURIComponent(query);
  const technical = getJson<{
    items?: { title?: string; link?: string; score?: number; answer_count?: number }[];
  }>(
    `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${q}&site=stackoverflow&pagesize=8&page=${index + 1}`
  ).then((answer) =>
    (answer.items ?? []).flatMap((item) =>
      item.link && item.title
        ? [
            {
              title: item.title
                .replace(/&#39;/g, "'")
                .replace(/&quot;/g, '"')
                .replace(/&amp;/g, '&'),
              url: item.link,
              snippet: `${item.answer_count ?? 0} answers · score ${item.score ?? 0} · Stack Overflow`,
              site: 'stackoverflow.com'
            }
          ]
        : []
    )
  );
  const stories = getJson<Parameters<typeof storiesFromAlgolia>[0]>(
    `https://hn.algolia.com/api/v1/search?query=${q}&optionalWords=${q}&tags=story&hitsPerPage=12&page=${index}`
  ).then((answer) =>
    storiesFromAlgolia(answer).map((story) => ({
      title: story.title,
      url: story.url,
      snippet: `${story.points} points and ${story.comments} comments on Hacker News`,
      site: hostOf(story.url)
    }))
  );
  const guides = requestOk(`https://www.bing.com/news/search?q=${q}&format=rss&first=${index * 10 + 1}`, {
    accept: XML
  }).then((response) =>
    parseBingNews(response.text()).map((item) => ({
      title: item.title,
      url: item.url,
      snippet: item.snippet ?? '',
      site: item.sourceDomain ?? ''
    }))
  );
  const pages = wikiSearch(query, 6).then((found) =>
    found.map((entry) => ({ ...entry, title: `${entry.title} - Wikipedia`, site: 'en.wikipedia.org' }))
  );
  const second = bing(refocus(query), index * 10 + 1);
  const [news, wiki, hn, stack, more] = await Promise.all(
    [guides, pages, stories, technical, second].map(soon)
  );
  const ranked = rank(query, [
    { weight: 1, results: main },
    { weight: 1, results: more },
    { weight: 1.05, results: news },
    { weight: 0.85, results: index ? [] : wiki },
    { weight: 1, results: hn },
    { weight: 0.9, results: stack }
  ]);
  if (!ranked.length && !main.length) throw new Error('No search source answered');
  return ranked.length ? ranked : main;
}

/** What people type next, for the address bar. */
export async function suggest(query: string): Promise<string[]> {
  const answer = await requestOk(
    `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&q=${encodeURIComponent(query)}`
  );
  const [, words] = JSON.parse(answer.text()) as [string, unknown];
  return Array.isArray(words) ? words.filter((word): word is string => typeof word === 'string') : [];
}
