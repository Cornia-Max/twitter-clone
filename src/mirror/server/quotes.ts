import { MirrorError } from './guard';
import { getJson, requestOk } from './http';
import { Lru } from './limits';
import { clip, plain } from './text';
import type {
  ListedCompany,
  MarketBar,
  MarketHistory,
  MarketQuote,
  QuoteRange,
  TickerItem
} from '@/contracts/mirror';

/* Prices from the public chart service of Yahoo Finance, the list of what is traded from the Nasdaq symbol directory,
   and who the companies are from Wikipedia. Lists of prices are fetched in one request, and requests are spaced out. */

const YAHOO = 'https://query1.finance.yahoo.com';
const HOUR = 3_600_000;
const GAP = 700;
/** More people waiting than this, and the last one has gone before the answer comes. */
const LONGEST_QUEUE = 25;

let turn: Promise<unknown> = Promise.resolve();
let waiting = 0;
/** One at a time with a pause in between: the service turns away callers that come in bursts. */
export async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (waiting >= LONGEST_QUEUE) throw new MirrorError('busy', 'Too many price requests at once', 429);
  waiting++;
  const mine = turn.then(() => {
    waiting--;
    return work();
  });
  turn = mine.catch(() => undefined).then(() => new Promise((done) => setTimeout(done, GAP)));
  return mine;
}

/** An answer of the chart service. Turned away once, it is asked again after a moment. */
async function fromYahoo<T>(path: string): Promise<T> {
  const ask = (): Promise<T> => getJson<T>(YAHOO + path);
  return inTurn(() =>
    ask().catch(async (error: unknown) => {
      if (!(error instanceof MirrorError) || error.status !== 429) throw error;
      await new Promise((done) => setTimeout(done, 3500));
      return ask();
    })
  );
}

interface Meta {
  symbol?: string;
  currency?: string;
  longName?: string;
  shortName?: string;
  fullExchangeName?: string;
  instrumentType?: string;
  regularMarketTime?: number;
  regularMarketPrice?: number;
  fulldayPrice?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  regularMarketDayHigh?: number;
  regularMarketDayLow?: number;
  regularMarketVolume?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
}
interface Chart {
  meta: Meta;
  timestamp?: number[];
  indicators?: { quote?: Partial<Record<'open' | 'high' | 'low' | 'close' | 'volume', (number | null)[]>>[] };
  events?: {
    dividends?: Record<string, { amount: number; date: number }>;
    splits?: Record<string, { date: number; numerator: number; denominator: number }>;
  };
}

const EXCHANGES: Record<string, string> = { NasdaqGS: 'NASDAQ', NasdaqGM: 'NASDAQ', NasdaqCM: 'NASDAQ' };
const kindOf = (type: string | undefined): MarketQuote['kind'] =>
  type === 'EQUITY' ? 'stock' : type === 'ETF' ? 'etf' : 'other';

export function barsFrom(chart: Chart): MarketBar[] {
  const quote = chart.indicators?.quote?.[0];
  return (chart.timestamp ?? []).flatMap((second, i) => {
    const price = quote?.close?.[i];
    if (!price) return [];
    const bar: MarketBar = { at: second * 1000, price };
    for (const field of ['open', 'high', 'low', 'volume'] as const) {
      const value = quote?.[field]?.[i];
      if (value) bar[field] = value;
    }
    return [bar];
  });
}

/** Late reports put single prices far off into the thin hours; one that both neighbours contradict is left out. */
export function withoutStrays<T extends { price: number }>(bars: T[]): T[] {
  return bars.filter(({ price }, i) => {
    const before = bars[i - 1]?.price;
    const after = bars[i + 1]?.price;
    if (!before || !after) return true;
    const agreed = Math.abs(before / after - 1);
    return Math.abs(price / before - 1) < Math.max(0.012, agreed * 4);
  });
}

export function quoteFrom(chart: Chart): MarketQuote | null {
  const { meta } = chart;
  if (!meta.symbol || !meta.regularMarketPrice || !meta.regularMarketTime) return null;
  const day = withoutStrays(barsFrom(chart)).map(({ at, price }) => ({ at, price }));
  return {
    symbol: meta.symbol,
    name: meta.longName ?? meta.shortName ?? meta.symbol,
    exchange: EXCHANGES[meta.fullExchangeName ?? ''] ?? meta.fullExchangeName ?? '',
    currency: meta.currency ?? 'USD',
    kind: kindOf(meta.instrumentType),
    price: meta.fulldayPrice ?? day.at(-1)?.price ?? meta.regularMarketPrice,
    regular: meta.regularMarketPrice,
    at: meta.regularMarketTime * 1000,
    previousClose: meta.previousClose ?? meta.chartPreviousClose ?? meta.regularMarketPrice,
    dayHigh: meta.regularMarketDayHigh,
    dayLow: meta.regularMarketDayLow,
    volume: meta.regularMarketVolume,
    yearHigh: meta.fiftyTwoWeekHigh,
    yearLow: meta.fiftyTwoWeekLow,
    day
  };
}

/** The last answer about every symbol, for the minutes in which the service turns us away. */
const latest = new Lru<MarketQuote>(1500);

export async function quotes(symbols: string[]): Promise<MarketQuote[]> {
  try {
    const answer = await fromYahoo<{ spark?: { result?: { response?: Chart[] }[] | null } }>(
      `/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(',')}&range=1d&interval=5m&includePrePost=true`
    );
    return (answer.spark?.result ?? []).flatMap(({ response }) => {
      const quote = response?.[0] && quoteFrom(response[0]);
      if (!quote) return [];
      latest.set(quote.symbol, quote, 24 * HOUR);
      return [quote];
    });
  } catch (error) {
    const known = symbols.flatMap((symbol) => latest.get(symbol) ?? []);
    if (known.length < symbols.length) throw error;
    return known;
  }
}

/** What the chart service is asked for, and for how long the answer is good. */
const RANGES: Record<QuoteRange, { range: string; interval: string; early: boolean; keep: number }> = {
  '1D': { range: '1d', interval: '1m', early: true, keep: 50_000 },
  '1W': { range: '5d', interval: '5m', early: true, keep: 4 * 60_000 },
  '1M': { range: '1mo', interval: '30m', early: false, keep: 20 * 60_000 },
  '3M': { range: '3mo', interval: '1h', early: false, keep: HOUR },
  YTD: { range: 'ytd', interval: '1d', early: false, keep: 3 * HOUR },
  '1Y': { range: '1y', interval: '1d', early: false, keep: 3 * HOUR },
  '5Y': { range: '5y', interval: '1wk', early: false, keep: 12 * HOUR },
  ALL: { range: 'max', interval: '1mo', early: false, keep: 24 * HOUR }
};
const histories = new Lru<MarketHistory>(400);

export function historyFrom(symbol: string, range: QuoteRange, chart: Chart): MarketHistory {
  return {
    symbol,
    range,
    bars: range === '1D' || range === '1W' ? withoutStrays(barsFrom(chart)) : barsFrom(chart),
    previousClose: chart.meta.chartPreviousClose,
    dividends: Object.values(chart.events?.dividends ?? {})
      .map(({ amount, date }) => ({ at: date * 1000, amount }))
      .sort((a, b) => a.at - b.at),
    splits: Object.values(chart.events?.splits ?? {})
      .map(({ date, numerator, denominator }) => ({ at: date * 1000, ratio: numerator / denominator }))
      .sort((a, b) => a.at - b.at)
  };
}

const keep = (symbol: string, range: QuoteRange, chart: Chart): MarketHistory => {
  const history = historyFrom(symbol, range, chart);
  histories.set(`${symbol}:${range}`, history, RANGES[range].keep);
  return history;
};

async function oneHistory(symbol: string, range: QuoteRange): Promise<MarketHistory | null> {
  const { range: span, interval, early } = RANGES[range];
  const answer = await fromYahoo<{ chart?: { result?: Chart[] | null } }>(
    `/v8/finance/chart/${encodeURIComponent(symbol)}?range=${span}&interval=${interval}&includePrePost=${early}&events=div%2Csplits`
  );
  const chart = answer.chart?.result?.[0];
  return chart ? keep(symbol, range, chart) : null;
}

/** Closing prices of up to twenty symbols with a single request. */
async function manyHistories(symbols: string[], range: QuoteRange): Promise<Map<string, MarketHistory>> {
  const { range: span, interval, early } = RANGES[range];
  const answer = await fromYahoo<{ spark?: { result?: { symbol: string; response?: Chart[] }[] | null } }>(
    `/v7/finance/spark?symbols=${symbols.map(encodeURIComponent).join(',')}&range=${span}&interval=${interval}&includePrePost=${early}`
  );
  return new Map(
    (answer.spark?.result ?? []).flatMap(({ symbol, response }) =>
      response?.[0] ? [[symbol, keep(symbol, range, response[0])] as const] : []
    )
  );
}

const asked = new Map<QuoteRange, { symbols: Set<string>; answer: Promise<Map<string, MarketHistory>> }>();

/** A page with ten shares asks for ten charts in one moment: they travel together. */
function together(symbol: string, range: QuoteRange): Promise<Map<string, MarketHistory>> {
  const open = asked.get(range);
  if (open && open.symbols.size < 20) {
    open.symbols.add(symbol);
    return open.answer;
  }
  const symbols = new Set([symbol]);
  const answer = new Promise((go) => setTimeout(go, 60)).then(async () => {
    if (asked.get(range)?.symbols === symbols) asked.delete(range);
    if (symbols.size > 1) return manyHistories([...symbols], range);
    const single = await oneHistory(symbol, range);
    return new Map(single ? [[symbol, single]] : []);
  });
  asked.set(range, { symbols, answer });
  return answer;
}

/** The year is always asked for alone: only that answer has the dividends and splits. */
export async function priceHistory(symbol: string, range: QuoteRange): Promise<MarketHistory | null> {
  const known = histories.get(`${symbol}:${range}`);
  if (known) return known;
  if (range === '1Y') return oneHistory(symbol, range);
  return (await together(symbol, range)).get(symbol) ?? null;
}

/* ---------------------------------------------------- directory --------------------------------------------------- */

const NOT_A_SHARE = /\b(warrants?|units?|rights?|preferred|depositary shares? each|notes due|debentures?)\b/i;
/** From here on the name of a security describes its depositary receipts, no longer the company. */
const RECEIPT =
  /[\s,-]*\b((sponsored )?AD[RS]s?|(sponsored )?american deposit[ao]ry (shares?|receipts?))\b.*$/i;
const tidy = (name: string): string =>
  name
    .replace(/\s+-\s+.*$/, '')
    .replace(RECEIPT, '')
    .replace(/\s*(class [a-c]\s+)?(common|ordinary|capital) (stock|shares?).*$/i, '')
    .trim();

/** Rows of nasdaqlisted.txt and otherlisted.txt, which differ in the order of their columns. */
export function parseDirectory(text: string): TickerItem[] {
  const [head, ...rows] = text.split(/\r?\n/);
  const columns = head.split('|');
  const at = (name: string): number => columns.indexOf(name);
  const symbolAt = Math.max(at('Symbol'), at('ACT Symbol'));
  const venue: Record<string, string> = {
    N: 'NYSE',
    P: 'NYSE Arca',
    A: 'NYSE American',
    Z: 'Cboe',
    V: 'IEX'
  };
  return rows.flatMap((row) => {
    const cells = row.split('|');
    const name = cells[at('Security Name')] ?? '';
    const symbol = cells[symbolAt] ?? '';
    const etf = cells[at('ETF')] === 'Y';
    if (cells[at('Test Issue')] !== 'N' || !/^[A-Z.]{1,6}$/.test(symbol)) return [];
    if (!etf && NOT_A_SHARE.test(name.replace(RECEIPT, ''))) return [];
    const exchange = at('Exchange') < 0 ? 'NASDAQ' : (venue[cells[at('Exchange')]] ?? 'NYSE');
    return [{ symbol: symbol.replace('.', '-'), name: tidy(name), exchange, etf }];
  });
}

interface Directory {
  items: TickerItem[];
  /** What each symbol stands for, in the words of the exchange. */
  securities: Map<string, string>;
}
let directory: { at: number; content: Promise<Directory> } | undefined;
function listed(): Promise<Directory> {
  if (directory && Date.now() - directory.at < 24 * HOUR) return directory.content;
  const content = Promise.all(
    ['nasdaqlisted', 'otherlisted'].map((file) =>
      requestOk(`https://www.nasdaqtrader.com/dynamic/SymDir/${file}.txt`, { timeoutMs: 15_000 })
    )
  ).then((files) => {
    const texts = files.map((file) => file.text());
    const rows = texts.flatMap((text) => text.split(/\r?\n/).map((row) => row.split('|')));
    return {
      items: texts.flatMap(parseDirectory),
      securities: new Map(rows.map(([symbol, name = '']) => [symbol.replace('.', '-'), name]))
    };
  });
  directory = { at: Date.now(), content };
  content.catch(() => (directory = undefined));
  return content;
}

/** Exact symbols first, then names and symbols that begin with it, companies before funds. */
export function findTickers(all: TickerItem[], query: string, limit = 12): TickerItem[] {
  const wanted = query.trim().toLowerCase().replace('.', '-');
  if (!wanted) return [];
  const score = ({ symbol, name, etf }: TickerItem): number => {
    const s = symbol.toLowerCase();
    const n = name.toLowerCase();
    const fund = etf ? 3 : 0;
    if (s === wanted) return 100;
    // Two or three letters are more likely the start of a symbol than of a name.
    if (s.startsWith(wanted)) return (wanted.length < 4 ? 80 : 60) - fund - s.length;
    if (n === wanted || n.startsWith(`${wanted} `) || n.startsWith(`${wanted},`))
      return 90 - fund - n.length / 40;
    if (n.startsWith(wanted)) return 70 - fund - n.length / 40;

    return wanted.length > 2 && n.includes(` ${wanted}`) ? 40 - fund - n.length / 40 : 0;
  };
  return all
    .map((item) => ({ item, points: score(item) }))
    .filter(({ points }) => points > 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map(({ item }) => item);
}

export const tickers = async (query: string): Promise<TickerItem[]> =>
  findTickers((await listed()).items, query);

/* ----------------------------------------------------- company ---------------------------------------------------- */

interface Series {
  timeseries?: {
    result?: ({ meta: { type: string[] } } & Record<
      string,
      ({ asOfDate: string; currencyCode?: string; reportedValue?: { raw: number } } | null)[] | undefined
    >)[];
  };
}

const NUMBERS =
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(
    ' '
  );
/** The same for well-known receipts of which the exchange does not say it, from the terms of their depositary banks. */
const PER_RECEIPT: Record<string, number> = {
  ARM: 1,
  BABA: 8,
  BIDU: 8,
  BP: 6,
  DEO: 4,
  GSK: 2,
  HSBC: 5,
  JD: 2,
  NTES: 5,
  NVO: 1,
  PDD: 4,
  SAP: 1,
  SHEL: 2,
  SONY: 1,
  TSM: 5
};

/** How many ordinary shares one depositary receipt stands for, if the exchange says so in its name. */
export function ordinaryPerReceipt(security: string): number | undefined {
  if (/preferred|\bunits?\b|\bevery\b|\beach two\b/i.test(security)) return undefined;
  const [, words = ''] = /\brepresent(?:s|ing)\s+(?:the right to receive\s+)?(.*)/i.exec(security) ?? [];
  const [, above, below = '1'] =
    /^[a-z\s-]{3,40}\(([\d,]+)\)/i.exec(words) ?? /^([\d.,]+)(?:\/(\d+))?/.exec(words) ?? [];
  if (above) return Number(above.replace(/,/g, '')) / Number(below) || undefined;
  const word = /^([a-z]+)\s+(?!hundred|thousand)/i.exec(words)?.[1].toLowerCase();
  return NUMBERS.indexOf(word ?? '') + 1 || undefined;
}

/**
 * How many of the shares that are traded there are. Accounts count ordinary shares, while a foreign company is often
 * traded as receipts for several of them. Without knowing how many, the number is left out: a wrong one makes the
 * company several times too expensive.
 */
function tradedShares(
  ordinary: number,
  currency: string,
  security: string,
  symbol: string
): number | undefined {
  if (PER_RECEIPT[symbol]) return ordinary / PER_RECEIPT[symbol];
  if (RECEIPT.test(security)) {
    const each = ordinaryPerReceipt(security);
    return each && ordinary / each;
  }
  // Canadian companies list their own shares. Others that report in their own currency may trade as receipts even where
  // the exchange calls them common stock.
  const direct =
    ['USD', 'CAD'].includes(currency) || /\b(ordinary|registry|registered|common) shares?\b/i.test(security);
  return direct ? ordinary : undefined;
}

/** `security` is the full name in the directory. All of it is listed in the United States and quoted in dollars. */
export function accountsFrom(answer: Series, security = '', symbol = ''): Partial<ListedCompany> {
  const series = (type: string): { asOfDate: string; currency: string; value: number }[] =>
    (answer.timeseries?.result ?? [])
      .flatMap((r) => (r.meta.type[0] === type ? (r[type] ?? []) : []))
      .flatMap((v) =>
        v?.reportedValue
          ? [{ asOfDate: v.asOfDate, currency: v.currencyCode ?? 'USD', value: v.reportedValue.raw }]
          : []
      );
  const year = (type: string): number | undefined => {
    const quarters = series(type).slice(-4);
    return quarters.length === 4 && quarters.every(({ currency }) => currency === 'USD')
      ? quarters.reduce((sum, { value }) => sum + value, 0)
      : undefined;
  };
  const ordinary = series('quarterlyOrdinarySharesNumber').at(-1);
  return {
    sharesOutstanding: ordinary && tradedShares(ordinary.value, ordinary.currency, security, symbol),
    netIncome: year('quarterlyNetIncome'),
    revenue: year('quarterlyOperatingRevenue'),
    asOf: series('quarterlyNetIncome').at(-1)?.asOfDate
  };
}

/** The value of one infobox line as plain text. */
function field(wikitext: string, name: string): string | undefined {
  const found = new RegExp(
    `\\n\\s*\\|\\s*${name}\\s*=([\\s\\S]*?)(?=\\n\\s*\\|\\s*[\\w ]+=|\\n}})`,
    'i'
  ).exec(wikitext)?.[1];
  if (!found) return undefined;
  const text = plain(
    found
      .replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/gi, '')
      .replace(/\{\{(?:start date(?: and age)?|start-date)\|([\d|]+)[^{}]*\}\}/gi, '$1')
      .replace(/\{\{(?:increase|decrease|steady|profit|loss)\}\}/gi, '')
      .replace(/\{\{(?:unbulleted list|ubl|plainlist|flatlist|nowrap|hlist)\|?/gi, '')
      .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
      .replace(/\{\{[^{}]*\}\}/g, '')
      .replace(/[{}]|'''?/g, '')
  );
  return text || undefined;
}

export function infoboxFrom(wikitext: string): Partial<ListedCompany> {
  const people = field(wikitext, 'key_people') ?? '';
  const ceo = /([\p{Lu}][\p{L}.'’-]+(?: [\p{L}.'’-]+){1,3}) \([^()]*\bCEO\b/u.exec(people)?.[1];
  const staff = field(wikitext, 'num_employees')?.match(/[\d,]{2,}/)?.[0];
  const city = [field(wikitext, 'hq_location_city'), field(wikitext, 'hq_location_country')]
    .filter(Boolean)
    .join(', ');
  return {
    ceo,
    employees: staff,
    headquarters:
      clip(field(wikitext, 'hq_location') ?? field(wikitext, 'headquarters') ?? city, 60) || undefined,
    founded: (field(wikitext, 'founded') ?? field(wikitext, 'foundation'))?.match(
      /\b1[5-9]\d\d|20\d\d\b/
    )?.[0]
  };
}

interface Page {
  title: string;
  extract?: string;
  revisions?: { slots: { main: { '*': string } } }[];
}

/** "NVIDIA Corporation" is called "Nvidia" there: the ways in which a page of the company may be named. */
export function titlesFor(name: string): string[] {
  const short = name.replace(
    /,? (inc|corp|corporation|incorporated|company|co|ltd|limited|plc|holdings?)\.?$/i,
    ''
  );
  const calm = (text: string): string =>
    text.replace(/\b[A-Z]{5,}\b/g, (word) => word[0] + word.slice(1).toLowerCase());
  return [...new Set([name, short, calm(name), calm(short)])];
}

async function encyclopedia(symbol: string, name: string): Promise<Partial<ListedCompany>> {
  if (!name) return {};
  const answer = await getJson<{
    query?: {
      pages?: Record<string, Page>;
    };
  }>(
    `https://en.wikipedia.org/w/api.php?action=query&prop=revisions%7Cextracts&exintro=1&explaintext=1&rvprop=content&rvsection=0&rvslots=main&redirects=1&format=json&titles=${encodeURIComponent(titlesFor(name).join('|'))}`
  );
  // A page with the same title that never mentions the share is about something else.
  const share = new RegExp(`\\b${symbol.replace('-', '[.-]')}\\b`);
  const textOf = (page: Page): string => page.revisions?.[0]?.slots.main['*'] ?? '';
  const page = Object.values(answer.query?.pages ?? {}).find((p) => p.extract && share.test(textOf(p)));
  if (!page?.extract) return {};
  const text = textOf(page);
  return {
    about: clip(page.extract.replace(/\s+/g, ' ').trim(), 900),
    aboutUrl: `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /g, '_'))}`,
    ...infoboxFrom(text)
  };
}

/** Not `complete` when the accounts did not come, and only who they are is known. */
export async function listedCompany(
  symbol: string,
  name: string
): Promise<{ company: ListedCompany; complete: boolean }> {
  const now = Math.floor(Date.now() / 1000);
  const types = ['quarterlyOrdinarySharesNumber', 'quarterlyNetIncome', 'quarterlyOperatingRevenue'].join(
    ','
  );
  const [accounts, wiki, directory] = await Promise.allSettled([
    fromYahoo<Series>(
      `/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(symbol)}?symbol=${encodeURIComponent(symbol)}&type=${types}&period1=${now - 2 * 365 * 86_400}&period2=${now}`
    ),
    encyclopedia(symbol, name),
    listed()
  ]);
  const about = wiki.status === 'fulfilled' ? wiki.value : {};
  if (accounts.status === 'rejected' && !about.about) throw accounts.reason;
  const security = directory.status === 'fulfilled' ? directory.value.securities.get(symbol) : undefined;
  return {
    company: {
      symbol,
      ...(accounts.status === 'fulfilled' && accountsFrom(accounts.value, security, symbol)),
      ...about
    },
    complete: accounts.status === 'fulfilled' && wiki.status === 'fulfilled'
  };
}
