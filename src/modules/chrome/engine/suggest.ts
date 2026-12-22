import { allApps, allSites } from '@/os/api';
import { hostOf, parseInput, queryOf, searchUrl } from './address';
import type { Bookmark, Visit } from './browser';

export interface Suggestion {
  kind: 'open' | 'search' | 'history' | 'bookmark' | 'site' | 'calc';
  title: string;
  /** Shown behind or below the title. */
  detail?: string;
  url: string;
  icon?: string;
}

const inside = (text: string, words: string[]): boolean => {
  const low = text.toLowerCase();
  return words.every((word) => low.includes(word));
};

/** What the address bar offers for what has been typed so far, best first. */
export function suggest(input: {
  text: string;
  history: Visit[];
  bookmarks: Bookmark[];
  /** Completions from Google. */
  completions: string[];
  answer?: { text: string };
  now: number;
}): Suggestion[] {
  const typed = input.text.trim();
  if (!typed) return [];
  const words = typed.toLowerCase().split(/\s+/);
  const intent = parseInput(typed);
  const list: Suggestion[] = [];
  const seen = new Set<string>();
  const add = (item: Suggestion): void => {
    const key = item.url.replace(/\/$/, '').replace('://www.', '://');
    if (seen.has(key)) return;
    seen.add(key);
    list.push(item);
  };

  if (intent?.kind === 'url') add({ kind: 'open', title: typed, url: intent.url });
  else add({ kind: 'search', title: typed, detail: 'Google Search', url: searchUrl(typed) });
  if (input.answer)
    list.push({ kind: 'calc', title: input.answer.text, detail: typed, url: searchUrl(typed) });

  for (const { site } of allSites()) {
    const [host] = site.hosts;
    if (
      host &&
      !/\s/.test(typed) &&
      (host.startsWith(words[0]) || site.title.toLowerCase().startsWith(words[0]))
    )
      add({ kind: 'site', title: site.title, detail: host, url: `https://${host}/` });
    if (list.length > 4) break;
  }
  for (const mark of input.bookmarks)
    if (inside(`${mark.title} ${mark.url}`, words)) {
      add({ kind: 'bookmark', title: mark.title, detail: hostOf(mark.url), url: mark.url });
      if (list.length > 5) break;
    }

  const visits = new Map<string, { visit: Visit; score: number }>();
  for (const visit of input.history.slice(0, 1200)) {
    if (!inside(`${visit.title} ${visit.url.replace(/^https?:\/\/(www\.)?/, '')}`, words)) continue;
    const score =
      0.5 ** ((input.now - visit.at) / (7 * 86_400_000)) + (hostOf(visit.url).startsWith(words[0]) ? 1.5 : 0);
    const known = visits.get(visit.url);
    if (known) known.score += score;
    else visits.set(visit.url, { visit, score });
  }
  const past = [...visits.values()].sort((a, b) => b.score - a.score).slice(0, 4);
  const completions = input.completions.filter(
    (c) => c.toLowerCase() !== typed.toLowerCase() && !c.startsWith('=')
  );
  const searches = (many: number): void => {
    for (const text of completions.splice(0, many))
      add({ kind: 'search', title: text, url: searchUrl(text) });
  };
  searches(past.length ? 3 : 6);
  for (const { visit } of past) {
    const query = queryOf(visit.url);
    add({
      kind: 'history',
      title: query ?? visit.title,
      detail: query ? 'Google Search' : hostOf(visit.url),
      url: visit.url,
      icon: visit.icon
    });
  }
  searches(4);
  return list.slice(0, 9);
}

/** The rest of an address that the bar fills in by itself: 'hug' → 'huggingface.co'. */
export function inlineCompletion(typed: string, history: Visit[]): string | null {
  const text = typed.toLowerCase();
  if (text.length < 2 || /\s/.test(text)) return null;
  const hosts = new Map<string, number>();
  for (const { url } of history.slice(0, 600)) {
    const host = hostOf(url);
    if (host) hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  for (const {
    site: { hosts: own }
  } of allSites())
    if (own[0] && !hosts.has(own[0])) hosts.set(own[0], 0.5);
  const [best] = [...hosts].filter(([host]) => host.startsWith(text)).sort((a, b) => b[1] - a[1]);
  return best && best[0] !== text ? typed + best[0].slice(text.length) : null;
}

/** The installed app that shows the same as this address. */
export function appFor(url: string): { id: string; name: string } | undefined {
  const host = hostOf(url);
  const site = allSites().find((entry) =>
    entry.site.hosts.some((h) => h.replace(/^www\./, '') === host)
  )?.site;
  const app = site?.appId ? allApps().find(({ id }) => id === site.appId) : undefined;
  return app && { id: app.id, name: app.name };
}
