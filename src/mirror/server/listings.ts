import { MirrorError } from './guard';
import { getJson, requestPage } from './http';
import { permit } from './raw';
import type { MirrorPlayApp, MirrorChannel, MirrorShort, MirrorVideo } from '@/contracts/mirror';

/* What Google writes on its public pages: an app in the Play Store, a video, a channel. Their numbers and nothing more. */

async function page(url: string): Promise<string | null> {
  const answer = await requestPage(url, { maxBytes: 4_000_000, timeoutMs: 12_000, permit });
  if (answer.status === 404) return null;
  if (answer.status !== 200) throw new MirrorError('status', `The page answered ${answer.status}`);
  return answer.text();
}

const text = (json: string | undefined): string | undefined => {
  if (json === undefined) return undefined;
  try {
    return JSON.parse(`"${json}"`) as string;
  } catch {
    return undefined;
  }
};
const SHORT = String.raw`\d[\d.,]*(?: ?[KMB]| (?:thousand|million|billion))?`;
/** '4.57 million', '4.57M' and '1,204' are '4.57M', '4.57M' and '1,204'. */
const short = (value: string | undefined): string | undefined =>
  value?.replace(/ ?(thousand|million|billion)/, (_, word: string) =>
    word[0].toUpperCase().replace('T', 'K')
  );

type Cell = unknown;
const dig = (from: Cell, ...path: number[]): Cell =>
  path.reduce<Cell>((at, i) => (Array.isArray(at) ? (at as Cell[])[i] : undefined), from);
const number = (value: Cell): number | undefined => (typeof value === 'number' ? value : undefined);
const string = (value: Cell): string | undefined => (typeof value === 'string' ? value : undefined);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
/** What a page writes with <br> and entities, as plain text. */
const plain = (html: string | undefined): string | undefined =>
  html
    ?.replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|(\w+));/g, (all, code: string, name: string) =>
      code ? String.fromCodePoint(Number(code)) : (ENTITIES[name] ?? all)
    )
    .trim();
/** Only pictures from where Google keeps them. */
const picture = (value: Cell): string | undefined =>
  string(value)?.startsWith('https://play-lh.googleusercontent.com/') ? (value as string) : undefined;

export function playFrom(html: string, id: string): MirrorPlayApp | null {
  const data = /AF_initDataCallback\(\{key: 'ds:5'[^]*?data:([^]*?), sideChannel/.exec(html)?.[1];
  let app: Cell;
  try {
    app = dig(JSON.parse(data ?? 'null'), 1, 2);
  } catch {
    app = undefined;
  }
  const title = string(dig(app, 0, 0));
  if (!title) return null;
  const stars = [5, 4, 3, 2, 1].map((n) => number(dig(app, 51, 1, n, 1)) ?? 0);
  const shots = dig(app, 78, 0);
  const updated = number(dig(app, 145, 0, 1, 0));
  const more: Partial<MirrorPlayApp> = {
    icon: picture(dig(app, 95, 0, 3, 2)),
    screenshots: (Array.isArray(shots) ? (shots as Cell[]) : [])
      .flatMap((shot) => picture(dig(shot, 3, 2)) ?? [])
      .slice(0, 8),
    summary: plain(string(dig(app, 73, 0, 1))),
    description: plain(string(dig(app, 72, 0, 1)))?.slice(0, 5000),
    category: string(dig(app, 79, 0, 0, 0)),
    contentRating: string(dig(app, 9, 0)),
    updatedAt: updated && updated * 1000,
    whatsNew: plain(string(dig(app, 144, 1, 1)))?.slice(0, 1200),
    website: string(dig(app, 69, 0, 5, 2))
  };
  return {
    id,
    title,
    developer: string(dig(app, 68, 0)) ?? '',
    downloads: string(dig(app, 13, 3)),
    rating: number(dig(app, 51, 0, 1)),
    ratings: number(dig(app, 51, 2, 1)),
    ...(stars.some(Boolean) && { stars }),
    ...Object.fromEntries(
      Object.entries(more).filter(([, value]) => (Array.isArray(value) ? value.length : value))
    )
  };
}

/** '3 weeks ago', 'Streamed 2 days ago': as exact as the page is. */
function agoFrom(words: string, now: number): number | undefined {
  const [, n, unit] = /(\d+) (minute|hour|day|week|month|year)s? ago/.exec(words) ?? [];
  const ms = { minute: 6e4, hour: 36e5, day: 864e5, week: 6048e5, month: 2.63e9, year: 3.156e10 }[unit ?? ''];
  return ms && now - Number(n) * ms;
}

type Node = Record<string, unknown>;
interface Lockup {
  contentId?: string;
  contentType?: string;
  contentImage?: Node;
  metadata?: {
    lockupMetadataViewModel?: {
      title?: { content?: string };
      metadata?: {
        contentMetadataViewModel?: {
          metadataRows?: { metadataParts?: { text?: { content?: string }; accessibilityLabel?: string }[] }[];
        };
      };
    };
  };
}

/** The length printed on the picture of a card: '1:02:25'. */
function secondsIn(image: Node | undefined): number | undefined {
  const [, clock] =
    /"thumbnailBadgeViewModel":\{"text":"((?:\d+:)?\d{1,2}:\d{2})"/.exec(JSON.stringify(image ?? null)) ?? [];
  return clock?.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

function initialData(html: string): unknown {
  try {
    return JSON.parse(/var ytInitialData = (\{[^]*?\});<\/script>/.exec(html)?.[1] ?? 'null');
  } catch {
    return null;
  }
}

interface ShortLockup {
  entityId?: string;
  accessibilityText?: string;
}
/** The Shorts on that tab of a channel: 'Name of it, 109 thousand views - play Short'. */
export function shortsFrom(html: string): MirrorShort[] {
  const found = new Map<string, MirrorShort>();
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || found.size >= 20) return;
    for (const [key, inner] of Object.entries(node)) {
      if (key !== 'shortsLockupViewModel') {
        walk(inner);
        continue;
      }
      const { entityId = '', accessibilityText = '' } = inner as ShortLockup;
      const id = /([\w-]{11})$/.exec(entityId)?.[1];
      const [, title, count, unit] =
        /^([^]*), ([\d.,]+)(?: (thousand|million|billion))? views? - play Short$/.exec(accessibilityText) ??
        [];
      if (id && title)
        found.set(id, {
          id,
          title,
          views: `${count}${{ thousand: 'K', million: 'M', billion: 'B' }[unit ?? ''] ?? ''}`
        });
    }
  };
  walk(initialData(html));
  return [...found.values()];
}

/** The cards of a channel page, each video once. */
function cardsIn(html: string, now: number): NonNullable<MirrorChannel['latest']> {
  const found = new Map<string, NonNullable<MirrorChannel['latest']>[number]>();
  const add = (card: Lockup): void => {
    const facts = card.metadata?.lockupMetadataViewModel;
    const id = card.contentId ?? '';
    const title = facts?.title?.content;
    if (!title || !/^[\w-]{11}$/.test(id) || found.has(id)) return;
    const parts = (facts.metadata?.contentMetadataViewModel?.metadataRows ?? [])
      .flatMap((row) => row.metadataParts ?? [])
      .map((part) => `${part.text?.content ?? ''} ${part.accessibilityLabel ?? ''}`);
    const views = parts.find((part) => / views?\b/.test(part));
    found.set(id, {
      id,
      title,
      views: short(views && new RegExp(SHORT).exec(views)?.[0]),
      publishedAt: agoFrom(parts.join(' '), now),
      seconds: secondsIn(card.contentImage)
    });
  };
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || found.size >= 30) return;
    for (const [key, inner] of Object.entries(node)) {
      if (key === 'lockupViewModel') add(inner as Lockup);
      else walk(inner);
    }
  };
  walk(initialData(html));
  return [...found.values()];
}

export async function shorts(path: string): Promise<MirrorShort[]> {
  const html = await page(`https://www.youtube.com${path}/shorts?hl=en&gl=US`);
  return html === null ? [] : shortsFrom(html);
}

export function channelFrom(html: string, now = Date.now()): MirrorChannel | null {
  const meta = (name: string): string | undefined =>
    new RegExp(`<meta property="og:${name}" content="([^"]*)"`).exec(html)?.[1];
  const title =
    text(/"channelMetadataRenderer":\{"title":"((?:[^"\\]|\\.)*)"/.exec(html)?.[1]) ?? meta('title');
  if (!title) return null;
  const own = new RegExp(`"(${SHORT}) subscribers?(?:, (${SHORT}) videos?)?"`).exec(html);
  return {
    name: title,
    picture: meta('image'),
    about: text(
      /"channelMetadataRenderer":\{"title":"(?:[^"\\]|\\.)*","description":"((?:[^"\\]|\\.)*)"/.exec(
        html
      )?.[1]
    )?.slice(0, 1000),
    subscribers: short(own?.[1]),
    videos: short(own?.[2]) ?? short(new RegExp(`"(${SHORT}) videos?"`).exec(html)?.[1]),
    latest: cardsIn(html, now)
  };
}

export async function playApp(id: string): Promise<MirrorPlayApp | null> {
  const html = await page(`https://play.google.com/store/apps/details?id=${id}&hl=en&gl=US`);
  if (html === null) return null;
  const app = playFrom(html, id);
  if (!app) throw new MirrorError('status', 'The store page has another form');
  return app;
}
/** Google closes its store search to programs, but Wikidata knows the package names of most apps people ask for. */
export async function playFind(query: string): Promise<string[]> {
  const api = 'https://www.wikidata.org/w/api.php?format=json&';
  const words = query.replace(/[^\p{L}\p{N} .+-]/gu, ' ').trim();
  if (!words) return [];
  const { query: found } = await getJson<{ query?: { search?: { title: string }[] } }>(
    `${api}action=query&list=search&srnamespace=0&srlimit=8&srsearch=${encodeURIComponent(`${words} haswbstatement:P3418`)}`
  );
  const ids = (found?.search ?? []).map(({ title }) => title);
  if (!ids.length) return [];
  type Claim = { rank: string; mainsnak: { datavalue?: { value?: string } } };
  const { entities = {} } = await getJson<{
    entities?: Record<string, { claims?: { P3418?: Claim[] } }>;
  }>(`${api}action=wbgetentities&props=claims&ids=${ids.join('|')}`, { maxBytes: 12_000_000 });
  return [
    ...new Set(
      ids.flatMap((id) => {
        const all = entities[id]?.claims?.P3418 ?? [];
        const best =
          all.find(({ rank }) => rank === 'preferred') ?? all.find(({ rank }) => rank !== 'deprecated');
        return best?.mainsnak.datavalue?.value ?? [];
      })
    )
  ];
}
/**
 * YouTube does not want programs on its video pages. An open service that browsers of viewers report to keeps the views
 * and likes of most videos.
 */
export async function video(id: string): Promise<MirrorVideo | null> {
  const { viewCount, likes } = await getJson<{ viewCount?: number; likes?: number }>(
    `https://returnyoutubedislikeapi.com/votes?videoId=${id}`
  );
  // It answers with zeros about what it has never seen.
  return viewCount ? { id, views: viewCount, ...(likes && { likes }) } : null;
}
export async function channel(path: string): Promise<MirrorChannel | null> {
  const html = await page(`https://www.youtube.com${path}/videos?hl=en&gl=US`);
  return html === null ? null : channelFrom(html);
}
