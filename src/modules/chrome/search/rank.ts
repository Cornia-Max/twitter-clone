/** One line of a results page, whatever it comes from. */
export interface Result {
  url: string;
  title: string;
  snippet: string;
  /** 'Wikipedia', 'Hugging Face' */
  site: string;
  /** Exists only in this world: the player's own, or an invented newsroom's. */
  world?: 'player' | 'press' | 'other';
  at?: number;
  imageUrl?: string;
}

/** A page of this world that Google knows. */
export interface Indexed extends Result {
  /** All text that can be matched; `title` and the address count more. */
  text: string;
  /** 0 an unknown young site .. 1 a site everybody links to. */
  authority: number;
}

const STOP = new Set(
  'a an and are as at be by for from how i in is it its my of on or that the this to vs was what when where which who why will with you your'.split(
    ' '
  )
);

export const words = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const stem = (word: string): string =>
  word.length > 4 ? word.replace(/(ies)$/, 'y').replace(/(ing|ers|er|ed|es|s)$/, '') : word;

export interface Query {
  text: string;
  words: string[];
  phrases: string[];
  site?: string;
  without: string[];
}

/** 'site:x.com "exact words" -not' */
export function parseQuery(query: string): Query {
  const phrases: string[] = [];
  const without: string[] = [];
  let site: string | undefined;
  const rest = query
    .replace(/"([^"]+)"/g, (_, phrase: string) => {
      phrases.push(phrase.toLowerCase());
      return ` ${phrase} `;
    })
    .replace(/(?:^|\s)site:(\S+)/gi, (_, host: string) => {
      site = host
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/^www\./, '')
        .replace(/\/$/, '');
      return ' ';
    })
    .replace(/(?:^|\s)-([^\s-]\S*)/g, (_, word: string) => {
      without.push(...words(word));
      return ' ';
    });
  return { text: rest.replace(/\s+/g, ' ').trim(), words: words(rest), phrases, site, without };
}

const hostAndPath = (url: string): [host: string, path: string] => {
  try {
    const { hostname, pathname } = new URL(url);
    return [hostname.replace(/^www\./, ''), pathname];
  } catch {
    return ['', ''];
  }
};

/** How well a page answers a search, 0..1. 0 when a word that matters is missing. */
export function relevance(
  query: Query,
  page: Pick<Indexed, 'url' | 'title' | 'text' | 'snippet' | 'site'>
): number {
  const [host, path] = hostAndPath(page.url);
  if (
    query.site &&
    host !== query.site &&
    !host.endsWith(`.${query.site}`) &&
    `${host}${path}`.indexOf(query.site) !== 0
  )
    return 0;
  const body = `${page.title} ${page.snippet} ${page.text}`.toLowerCase();
  const known = words(body);
  if (query.without.some((word) => known.includes(word))) return 0;
  if (query.phrases.some((phrase) => !body.includes(phrase))) return 0;
  const wanted = query.words.filter((word) => !STOP.has(word));
  const list = wanted.length ? wanted : query.words;
  if (!list.length) return query.site ? 0.5 : 0;

  const inBody = new Set(known.map(stem));
  const inTitle = new Set(words(page.title).map(stem));
  const name = host.split('.').slice(0, -1).join('');
  const squeezed = list.join('');
  // Somebody looking for exactly this site: its address or its name.
  if (query.text.toLowerCase() === host || squeezed === name.replace(/[^a-z0-9]/g, '')) return 1;
  let hit = 0;
  for (const word of list) {
    if (inTitle.has(stem(word))) hit += 1;
    else if (name.includes(word) && word.length > 3) hit += 0.9;
    else if (inBody.has(stem(word))) hit += 0.55;
    else hit -= 0.35;
  }
  const share = hit / list.length;
  const together = body.includes(query.text.toLowerCase()) ? 0.12 : 0;
  return share <= 0.3 ? 0 : Math.min(0.97, share * 0.88 + together);
}

/** Two addresses of the same page. */
export const sameKey = (url: string): string => {
  const [host, path] = hostAndPath(url);
  let query = '';
  try {
    query = new URL(url).search;
  } catch {
    query = '';
  }
  return `${host}${path.replace(/\/$/, '')}${query}`;
};

/**
 * Real results keep the order the web gave them. Pages of this world are put between them: at the top when somebody
 * searches for exactly this name, far down for general words, where a young unknown site belongs.
 */
export function merge(real: Result[], world: Indexed[], query: Query): Result[] {
  const taken = real.slice(0, 5).some((r) => relevance(query, { ...r, text: '' }) > 0.9);
  const list = real.map((result, i) => ({ result, score: 1 / (1 + i * 0.22) }));
  const seen = new Set(real.map(({ url }) => sameKey(url)));
  for (const page of world) {
    const key = sameKey(page.url);
    const fit = relevance(query, page);
    // What is neither the player's nor invented has to answer the search like any other page.
    if (!fit || seen.has(key) || (!page.world && fit < 0.45)) continue;
    seen.add(key);
    const exact = fit === 1;
    // A name nobody else uses: the few real results then have nothing to do with it.
    const rare =
      query.words.length <= 3 && !real.slice(0, 5).some((r) => relevance(query, { ...r, text: '' }) > 0.6);
    const score = exact
      ? (taken ? 0.62 : 1.01) + page.authority * 0.6
      : fit * (0.12 + page.authority * 0.75) * (rare && fit > 0.6 ? 2.4 : 1);
    const { text: _text, authority: _authority, ...result } = page;
    list.push({ result, score });
  }
  return list
    .filter(({ score, result }) => score > 0.06 || result.world === undefined)
    .sort((a, b) => b.score - a.score)
    .map(({ result }) => result);
}

/** The part of a text around the words searched for. */
export function snippetOf(text: string, query: Query, length = 158): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= length) return clean;
  const low = clean.toLowerCase();
  const at = query.words
    .filter((word) => !STOP.has(word))
    .map((word) => low.indexOf(word))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  const from = at === undefined || at < 60 ? 0 : clean.lastIndexOf(' ', at - 40) + 1;
  const cut = clean.slice(from, from + length);
  return `${from ? '... ' : ''}${cut.slice(0, Math.max(cut.lastIndexOf(' '), length - 20))} ...`;
}

/** Many texts arrive cut off by length. Google ends them after a whole word, with dots. */
export const ended = (text: string): string =>
  text.length < 120 || /[.!?…)"”’:]\s*$/.test(text) ? text : `${text.replace(/[\s,;–-]*\s\S*$/, '')} ...`;

/** Splits a snippet so that the words searched for can be set in bold. */
export function marked(text: string, query: Query): { text: string; hit: boolean }[] {
  const list = query.words.filter((word) => !STOP.has(word) && word.length > 1);
  if (!list.length) return [{ text, hit: false }];
  const pattern = new RegExp(
    `\\b(${list.map((w) => w.replace(/[^\p{L}\p{N}]/gu, '')).join('|')})(?:s|es)?\\b`,
    'giu'
  );
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index), hit: false });
    parts.push({ text: match[0], hit: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}

/** An address taken apart for the line above a result: 'https://example.com' and ['docs', 'start']. */
export function partsOf(url: string): { origin: string; steps: string[] } {
  const { protocol, host, pathname } = new URL(url);
  const steps = pathname.split('/').filter(Boolean).map(readable);
  return {
    origin: `${protocol}//${host}`,
    steps: steps.length > 3 ? [steps[0], '...', steps[steps.length - 1]] : steps
  };
}

const readable = (step: string): string => {
  try {
    return decodeURIComponent(step).replace(/\.html?$/, '');
  } catch {
    return step;
  }
};

const TWO_PART = /^(co|com|org|net|ac|gov|edu)$/;

/**
 * How a site calls itself. Search results only carry the host, but most page titles end with the name:
 * 'What is a transformer model? - IBM' on ibm.com.
 */
export function siteName(url: string, title: string, given: string): string {
  const host = new URL(url).hostname.replace(/^www\./, '');
  if (given && given.replace(/^www\./, '') !== host) return given;
  if (host.endsWith('wikipedia.org')) return 'Wikipedia';
  const labels = host.split('.');
  const root =
    labels.length > 2 && TWO_PART.test(labels[labels.length - 2])
      ? labels[labels.length - 3]
      : labels[labels.length - 2];
  const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  const parts = title.split(/\s[-|–—:·]\s/);
  const name = [parts[parts.length - 1], parts[0]].find((part) => part && plain(part) === plain(root ?? ''));
  return name?.replace(/[\s.…]+$/, '') ?? host;
}
