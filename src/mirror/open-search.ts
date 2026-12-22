import { clip, plain } from './server/text';
import { coverage, questionsOf, rank } from './server/relevance';
import { ask } from './store';
import type { StackAnswer, WebResult } from './server/relevance';

/* Wikipedia and Stack Overflow, asked by the browser itself: both turn a hosted server away once the strangers it shares
   its address with have used up its questions. */

const PATIENCE_MS = 3500;
const soon = <T>(work: Promise<T>, otherwise: T): Promise<T> =>
  Promise.race([work, new Promise<T>((resolve) => setTimeout(resolve, PATIENCE_MS, otherwise))]);

interface WikiAnswer {
  pages?: { key?: string; title?: string; excerpt?: string; description?: string }[];
}

const wikipedia = async (query: string): Promise<WebResult[]> => {
  const { pages = [] } = await ask<WikiAnswer>(
    'wiki',
    'https://en.wikipedia.org/w/rest.php/v1/search/page',
    { q: query, limit: 6 },
    {}
  );
  return pages.flatMap(({ key, title, excerpt, description }) =>
    key && title
      ? [
          {
            title: `${title} - Wikipedia`,
            url: `https://en.wikipedia.org/wiki/${encodeURIComponent(key).replace(/%2F/g, '/')}`,
            snippet: clip([description, plain(excerpt ?? '')].filter(Boolean).join('. '), 300),
            site: 'en.wikipedia.org'
          }
        ]
      : []
  );
};

const stackOverflow = async (query: string): Promise<WebResult[]> =>
  questionsOf(
    await ask<StackAnswer>(
      'search',
      'https://api.stackexchange.com/2.3/search/advanced',
      { order: 'desc', sort: 'relevance', q: query, site: 'stackoverflow', pagesize: 8 },
      {}
    )
  );

/** The first page of results, filled up when most of it misses the question. */
export async function filledUp(query: string, results: WebResult[]): Promise<WebResult[]> {
  const fit = results.reduce((sum, one) => sum + coverage(query, one), 0) / (results.length || 1);
  const has = (site: string): boolean => results.some((one) => one.site.endsWith(site));
  if (fit >= 0.8 && results.length >= 5) return results;
  const [wiki, stack] = await Promise.all([
    has('wikipedia.org') ? [] : soon(wikipedia(query), []),
    has('stackoverflow.com') ? [] : soon(stackOverflow(query), [])
  ]);
  if (!wiki.length && !stack.length) return results;
  const all = rank(query, [
    { weight: 1, results },
    { weight: 0.9, results: wiki },
    { weight: 0.95, results: stack }
  ]);
  return all.length ? all : results;
}
