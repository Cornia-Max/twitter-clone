import { brain, brainAvailable } from '@/brain';
import { clock, DAY } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { settings } from '@/world/settings';
import { parseQuery, relevance } from './rank';
import type { Ms } from '@/contracts/common';
import type { Result } from './rank';

/**
 * The free web search answers names and short searches well and long ones badly. For those the page is filled by a real
 * search of the web through the player's own Claude key. That costs a cent or two, so it is remembered.
 */
const found = createSlice(
  'deepSearch',
  () => ({ items: {} as Record<string, { at: Ms; results: Result[] }> }),
  {
    compact: (s) => ({
      items: Object.fromEntries(
        Object.entries(s.items)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 60)
      )
    })
  }
);
const FRESH = 7 * DAY;
const MOST_A_DAY = 20;

const SYSTEM = `You fetch what a web search engine shows on its first page. Search the web once, with the words that find the best pages for the query. Then print one line for every page found that really answers the query, best first, at most ten:
<address of the page> | <what the page says about it: one or two plain sentences, as in the grey text below a search result, at most 160 characters>
Only addresses from the results, unchanged. No other text, no headings, no numbering, no advice.`;

const key = (query: string): string => query.toLowerCase().replace(/\s+/g, ' ').trim();

/** Whether what the free search gave misses the question. */
export function missed(query: string, results: Result[]): boolean {
  const wanted = parseQuery(query);
  if (wanted.site || wanted.words.length < 3) return false;
  const top = results.slice(0, 5);
  const fit = top.map((result) => relevance(wanted, { ...result, text: '' }));
  return top.length < 3 || fit.reduce((sum, one) => sum + one, 0) / top.length < 0.42;
}

export const knownDeep = (query: string, now = clock.now()): Result[] | undefined => {
  const known = found.get().items[key(query)];
  return known && now - known.at < FRESH ? known.results : undefined;
};

export function mayGoDeeper(now = clock.now()): boolean {
  const today = Object.values(found.get().items).filter(({ at }) => now - at < DAY).length;
  return settings.get().allowWebSearch && today < MOST_A_DAY && brainAvailable('live');
}

/** The lines of the answer whose address was really found. */
export function readLines(text: string, sources: { title: string; url: string }[]): Result[] {
  const titles = new Map(sources.map(({ title, url }) => [url, title]));
  const said = text.split('\n').flatMap((line): Result[] => {
    const [, url, snippet] = /(https?:\/\/[^\s|>]+)>?\s*\|\s*(.+)$/.exec(line) ?? [];
    const title = url && titles.get(url);
    if (!title) return [];
    titles.delete(url);
    return [
      { url, title, snippet: snippet.trim().slice(0, 300), site: new URL(url).hostname.replace(/^www\./, '') }
    ];
  });
  return said.slice(0, 10);
}

const running = new Map<string, Promise<Result[]>>();

export function goDeeper(query: string): Promise<Result[]> {
  const id = key(query);
  const known = knownDeep(query);
  if (known) return Promise.resolve(known);
  const busy = running.get(id);
  if (busy) return busy;
  const work = brain
    .research({
      task: 'search.web',
      lane: 'live',
      system: SYSTEM,
      prompt: `<query>${query.replace(/[<>]/g, ' ')}</query>`,
      maxTokens: 1400,
      maxSearches: 1
    })
    .then((answer) => {
      const results = answer ? readLines(answer.text, answer.sources) : [];
      if (results.length) found.set((s) => void (s.items[id] = { at: clock.now(), results }));
      return results;
    })
    .catch((): Result[] => [])
    .finally(() => running.delete(id));
  running.set(id, work);
  return work;
}
