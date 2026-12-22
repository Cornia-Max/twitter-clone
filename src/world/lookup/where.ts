import { mirror } from '@/mirror';
import { SECOND } from '@/kernel/clock';
import { hostOf } from '../employers';
import { inHomeTime } from '../brief';
import { oneLine } from '@/brain/quote';
import { fold, joined, names, share, stem, telling, wordsIn } from './words';
import type { Ms } from '@/contracts/common';
import type { PlaceId } from './words';

export interface Found {
  /** `nothing`: it was looked for and there is no trace. `unreachable`: nobody could look. */
  state: 'found' | 'nothing' | 'unreachable';
  /** Each with where it stands and from when. Text of strangers, already on one line. */
  lines: string[];
}

const NOBODY: Found = { state: 'unreachable', lines: [] };
const NOTHING: Found = { state: 'nothing', lines: [] };
const LATE = Symbol('late');

/** The value, or LATE. A page that hangs must not hold up a conversation. */
const within = <T>(work: Promise<T>, ms: Ms): Promise<T | typeof LATE> =>
  Promise.race([
    work.catch((): typeof LATE => LATE),
    new Promise<typeof LATE>((resolve) => setTimeout(resolve, ms, LATE))
  ]);
const got = <T>(value: T[] | typeof LATE): T[] => (value === LATE ? [] : value);

const day = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric', year: 'numeric' });
const cut = (text: string, room: number): string => {
  const line = oneLine(text)
    .replace(/^(?:[A-Z][a-z]{2} \d{1,2}, \d{4}|\d+ (?:days?|hours?) ago)\s*[·.—-]+\s*/, '')
    .replace(/\s+/g, ' ');
  return line.length > room ? `${line.slice(0, line.lastIndexOf(' ', room))}…` : line;
};

interface Hit {
  title: string;
  text: string;
  url: string;
  site: string;
  at?: Ms;
  score: number;
}

/** What a list of links for programmers says about a story: nothing about the matter itself. */
const VOTES = /^\d+ (?:points and|answers) /;
const RECENT =
  /\b(latest|newest|new|news|today|yesterday|last|result|score|won|announce\w*|release\w*|now|update|20\d\d)\b/i;

/** Sentences of a page that say something about the query, best first. */
export function passages(text: string, query: string, most = 2): string[] {
  const wanted = telling(query);
  return text
    .split(/\n+|(?<=[.!?])\s+(?=[\p{Lu}\d"“])/u)
    .map((one) => one.trim())
    .filter((one) => one.length > 40 && one.length < 500)
    .map((one, i) => ({ one, i, score: share(wanted, one) + (/\d/.test(one) ? 0.15 : 0) - i * 0.002 }))
    .filter(({ score }) => score >= 0.45)
    .toSorted((a, b) => b.score - a.score)
    .slice(0, most)
    .toSorted((a, b) => a.i - b.i)
    .map(({ one }) => one);
}

/** Asked with nearly everything, so they say nothing about whether a page is about the matter. */
const WEAK = new Set(
  telling(
    'price cost costs release date launch latest newest new news today now current year month week result results score review reviews official announcement announced update changes status info information details'
  )
);

/** `quick`: somebody is waiting for the answer, so nothing is opened, only what the search shows. */
async function web(query: string, patience: Ms, country?: string, quick?: boolean): Promise<Found> {
  const wanted = telling(query);
  const musts = names(query);
  const matter = wanted.filter(
    (word) => !musts.includes(word) && !WEAK.has(word) && !/^(19|20)\d\d$/.test(word)
  );
  const began = Date.now();
  // A year in the question often finds only what calls itself 'the best of'. Asked both ways it finds more.
  const timeless =
    query
      .replace(/\b20\d\d\b/g, '')
      .replace(/\s+/g, ' ')
      .trim() || query;
  const search = async (
    words: string
  ): Promise<{ title: string; url: string; snippet: string; site: string }[]> =>
    got(await within(mirror.webSearch(words), patience));
  const [pages, others, news] = await Promise.all([
    search(timeless),
    timeless === query ? [] : search(query),
    within(mirror.news({ query: timeless, limit: 10, countryCode: country }), patience).then(got)
  ]);
  if (!pages.length && !others.length && !news.length) return NOBODY;
  const fresh = RECENT.test(query);
  const hits: (Hit & { exact: boolean })[] = [
    ...[...pages, ...others].map(({ title, url, snippet, site }) => ({
      title,
      url,
      site: site || hostOf(url),
      text: VOTES.test(snippet) ? '' : snippet,
      at: undefined
    })),
    ...news.map(({ title, url, snippet, source, sourceDomain, publishedAt }) => ({
      title,
      url,
      site: source || sourceDomain || '',
      text: snippet ?? '',
      at: publishedAt
    }))
  ].flatMap((hit, i) => {
    const said = `${hit.title} ${hit.text}`;
    // 'radiojamaica.com' need not say in every line that it is about Jamaica.
    const named = share(musts, `${said} ${hit.url} ${hit.site}`);
    const about = share(matter, said);
    if (about < 0.5 || (musts.length && named < 0.5)) return [];
    const exact = named === 1;
    return [
      {
        ...hit,
        exact,
        score:
          about +
          named +
          (exact ? 0.3 : 0) +
          0.3 * share(wanted, said) +
          (hit.at ? (fresh ? 0.12 : -0.1) : 0) +
          (/\d/.test(hit.text) ? 0.08 : 0) -
          (hit.text ? 0 : 0.4) -
          (i % 10) * 0.02
      }
    ];
  });
  if (!hits.some(({ exact }) => exact)) {
    // Too much at once finds nothing: the name of the act says more than the name with all that is asked about it.
    const short = timeless
      .split(' ')
      .filter((word) => /^\p{Lu}|\d/u.test(word))
      .join(' ');
    const rest = patience - (Date.now() - began);
    // Only for what consists of words everybody knows. A product nobody has heard of is not looked for under half its name.
    if (matter.length && musts.length > 1 && telling(short).length < wanted.length && rest > 3 * SECOND)
      return web(short, rest, country, quick);
    if (!hits.length) return NOTHING;
  }
  const seen = new Set<string>();
  const best = hits
    .toSorted((a, b) => b.score - a.score)
    .filter(({ title, site }) => {
      const key = joined(title).slice(0, 40);
      if (seen.has(key) || seen.has(`${site}:2`)) return false;
      seen.add(key);
      seen.add(seen.has(`${site}:1`) ? `${site}:2` : `${site}:1`);
      return true;
    })
    .slice(0, 4);
  // The page itself says more than the grey text below its name, and when it was written.
  const left = Math.min(patience - (Date.now() - began), 6 * SECOND);
  const pagesOf = new Map(
    quick || left < 2 * SECOND
      ? []
      : await Promise.all(
          best
            .filter(({ url, exact }) => exact && !/news\.google\.com|youtube\.com|\.pdf$/.test(url))
            .slice(0, 2)
            .map(async ({ url }) => [url, await within(mirror.article(url), left)] as const)
        )
  );
  const lines = best.map((hit) => {
    const page = pagesOf.get(hit.url);
    const opened = page && page !== LATE ? page : null;
    const extra = opened ? passages(opened.text.slice(0, 12_000), query) : [];
    const date = hit.at ?? opened?.publishedAt;
    const body = [
      cut(hit.title, 130),
      cut(hit.text, extra.length ? 160 : 230),
      ...extra.map((one) => cut(one, 260))
    ]
      .filter(Boolean)
      .join(' | ');
    return `${body} (${[hit.site, date && day(date)].filter(Boolean).join(', ')}; ${hit.url.length < 140 ? hit.url : hostOf(hit.url)})`;
  });
  const exact = hits.some((hit) => hit.exact);
  // Pages about its neighbours are worth something, as long as nobody takes them for the thing itself.
  if (musts.length && !exact) return { state: 'nothing', lines: lines.slice(0, 3) };
  return { state: 'found', lines };
}

async function onX(query: string, patience: Ms): Promise<Found> {
  const handle = /@?(\w{2,15})/.exec(query)?.[1];
  const profile = handle ? await within(mirror.xProfile(handle), patience) : null;
  if (profile === LATE || !profile) return NOBODY;
  const posts = profile.latest.filter(
    ({ repostOfId, replyToId, text }) => !repostOfId && !replyToId && text.length > 15
  );
  if (!posts.length) return NOTHING;
  return {
    state: 'found',
    lines: posts
      .slice(0, 5)
      .map(
        ({ text, createdAt }) =>
          `@${profile.handle} posted: ${cut(text, 260)} (X, ${day(createdAt)}; https://x.com/${profile.handle})`
      )
  };
}

const SKY: [number, string][] = [
  [0, 'clear'],
  [3, 'partly cloudy'],
  [48, 'fog'],
  [67, 'rain'],
  [77, 'snow'],
  [82, 'showers'],
  [99, 'thunderstorms']
];
const sky = (code: number): string => SKY.find(([most]) => code <= most)?.[1] ?? '';

async function weather(query: string, patience: Ms): Promise<Found> {
  const place = query
    .replace(
      /\b(weather|forecast|temperature|rain|today|tomorrow|tonight|this|week|weekend|in|now|storm|hurricane|20\d\d)\b/gi,
      ' '
    )
    .trim();
  if (!place) return NOTHING;
  const spots = await within(mirror.searchPlace(place), patience);
  if (spots === LATE || !spots.length) return NOBODY;
  const { lat, lon } = spots[0];
  const [now, hazards] = await Promise.all([
    within(mirror.weather(lat, lon), patience),
    within(mirror.hazards(lat, lon), patience)
  ]);
  if (now === LATE || !now) return NOBODY;
  return {
    state: 'found',
    lines: [
      `${cut(place, 60)} right now: ${Math.round(now.tempC)} °C, ${sky(now.code)}, wind ${Math.round(now.windKph)} km/h`,
      `The next days: ${now.daily
        .slice(0, 4)
        .map(
          (d) =>
            `${inHomeTime(d.at, { weekday: 'long' })} ${Math.round(d.minC)} to ${Math.round(d.maxC)} °C, ${sky(d.code)}, rain ${d.precipProb}%`
        )
        .join('; ')}`,
      ...got(hazards)
        .slice(0, 2)
        .map(({ title, detail }) => `Warning: ${cut(title, 100)}. ${cut(detail, 160)}`)
    ]
  };
}

async function stock(query: string, patience: Ms): Promise<Found> {
  const name = query
    .replace(/\b(stock|share|shares|price|quote|today|now|ticker|market|cap)\b/gi, ' ')
    .trim();
  const found = name ? await within(mirror.tickers(name), patience) : [];
  if (found === LATE) return NOBODY;
  const symbol = found[0]?.symbol;
  if (!symbol) return NOTHING;
  const quotes = await within(mirror.quotes([symbol]), patience);
  const quote = got(quotes)[0];
  if (!quote) return NOBODY;
  const change = ((quote.price - quote.previousClose) / quote.previousClose) * 100;
  return {
    state: 'found',
    lines: [
      `${quote.name} (${quote.symbol}, ${quote.exchange}): ${quote.price} ${quote.currency}, ${change >= 0 ? 'up' : 'down'} ${Math.abs(change).toFixed(1)}% since the last close (${day(quote.at)})`
    ]
  };
}

async function repository(query: string, patience: Ms): Promise<Found> {
  const name = /[\w.-]+\/[\w.-]+/.exec(query)?.[0];
  if (!name) return web(`${query} github`, patience);
  const repo = await within(mirror.githubRepo(name), patience);
  if (repo === LATE || !repo) return NOBODY;
  const { fullName, description, stars, language } = repo;
  return {
    state: 'found',
    lines: [
      `${fullName}: ${cut(description, 200)} (${language}, ${stars.toLocaleString('en-US')} stars; https://github.com/${fullName})`
    ]
  };
}

async function hub(query: string, patience: Ms): Promise<Found> {
  const name = /[\w.-]+\/[\w.-]+/.exec(query)?.[0];
  const list = name
    ? [await within(mirror.hfRepo('models', name), patience)]
    : await within(mirror.hfList('models', { search: query, limit: '5' }), patience);
  if (list === LATE || list[0] === LATE) return NOBODY;
  const models = list.filter((one) => one && one !== LATE) as {
    id: string;
    likes: number;
    downloads: number;
    updatedAt: Ms;
    pipeline?: string;
  }[];
  if (!models.length) return name ? NOBODY : NOTHING;
  return {
    state: 'found',
    lines: models
      .slice(0, 5)
      .map(
        (m) =>
          `${m.id}: ${m.pipeline ?? 'model'}, ${m.downloads.toLocaleString('en-US')} downloads last month, ${m.likes} likes, updated ${day(m.updatedAt)} (https://huggingface.co/${m.id})`
      )
  };
}

/** Never throws. */
export async function lookAt(
  where: PlaceId,
  query: string,
  patience: Ms,
  country?: string,
  quick?: boolean
): Promise<Found> {
  try {
    if (where === 'x') return await onX(query, patience);
    if (where === 'weather') return await weather(query, patience);
    if (where === 'stock') return await stock(query, patience);
    if (where === 'github') return await repository(query, patience);
    if (where === 'huggingface') return await hub(query, patience);
    return await web(query, patience, country, quick);
  } catch (error) {
    console.error('[lookup]', error);
    return NOBODY;
  }
}

/** The same question with a word more or less: 'Galaxy S26 Ultra price Jamaica' and that with 'Samsung' before it. */
export function alike(a: string, b: string): boolean {
  if (a === b) return true;
  const [place, one] = [a.slice(0, a.indexOf(':')), new Set(a.slice(a.indexOf(':') + 1).split(' '))];
  if (!b.startsWith(`${place}:`)) return false;
  const two = new Set(b.slice(place.length + 1).split(' '));
  const both = [...one].filter((word) => two.has(word)).length;
  const numbers = (words: Set<string>): string => [...words].filter((word) => /\d/.test(word)).join(' ');
  return numbers(one) === numbers(two) && both / (one.size + two.size - both) >= 0.8;
}

/** The same question in another order is the same question. */
export const keyOf = (where: PlaceId, query: string): string =>
  `${where}:${[...new Set(wordsIn(fold(query)).map(stem))].filter(Boolean).toSorted().join(' ')}`;
