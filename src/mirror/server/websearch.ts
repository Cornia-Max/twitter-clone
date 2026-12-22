import { parseBingNews, parseBingWeb } from './feeds';
import { getJson, requestOk } from './http';
import { hostOf } from './text';
import { storiesFromAlgolia, wikiSearch } from './knowledge';
import { count, coverage, questionsOf, rank, STOP } from './relevance';
import type { StackAnswer, WebResult } from './relevance';

const XML = 'application/rss+xml, application/xml;q=0.9, */*;q=0.8';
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

/** The meaningful words in the order they were typed. */
const bare = (query: string): string =>
  query
    .split(/\s+/)
    .filter((word) => !STOP.has(word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')))
    .join(' ');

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
  // Now and then all ten come from one place.
  const sites = new Set(main.map(({ site }) => site)).size;
  if (quality >= 0.6 && sites >= Math.min(3, main.length)) return main;

  const q = encodeURIComponent(query);
  const technical = getJson<StackAnswer>(
    `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q=${q}&site=stackoverflow&pagesize=8&page=${index + 1}`
  ).then(questionsOf);
  const stories = getJson<Parameters<typeof storiesFromAlgolia>[0]>(
    `https://hn.algolia.com/api/v1/search?query=${q}&optionalWords=${q}&tags=story&hitsPerPage=12&page=${index}`
  ).then((answer) =>
    storiesFromAlgolia(answer)
      // It also finds what shares a single word with the question.
      .filter((story) => story.points > 4)
      .map((story) => ({
        title: story.title,
        url: story.url,
        snippet: `${count(story.points, 'point')} and ${count(story.comments, 'comment')} on Hacker News`,
        site: hostOf(story.url)
      }))
      .filter((story) => coverage(query, story) >= 0.7)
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
  const again = [...new Set([bare(query), refocus(query)])]
    .filter((words) => words && words !== query)
    .map((words) => bing(words, index * 10 + 1));
  const [news, wiki, hn, stack, ...more] = await Promise.all(
    [guides, pages, stories, technical, ...again].map(soon)
  );
  const ranked = rank(query, [
    { weight: 1, results: main },
    ...more.map((results) => ({ weight: 1, results })),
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
