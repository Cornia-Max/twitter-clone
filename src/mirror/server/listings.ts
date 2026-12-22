import { MirrorError } from './guard';
import { getJson, requestPage } from './http';
import { permit } from './raw';
import type { MirrorPlayApp, MirrorChannel, MirrorVideo } from '@/contracts/mirror';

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
  return {
    id,
    title,
    developer: string(dig(app, 68, 0)) ?? '',
    downloads: string(dig(app, 13, 3)),
    rating: number(dig(app, 51, 0, 1)),
    ratings: number(dig(app, 51, 2, 1)),
    ...(stars.some(Boolean) && { stars })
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
      publishedAt: agoFrom(parts.join(' '), now)
    });
  };
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || found.size >= 30) return;
    for (const [key, inner] of Object.entries(node)) {
      if (key === 'lockupViewModel') add(inner as Lockup);
      else walk(inner);
    }
  };
  try {
    walk(JSON.parse(/var ytInitialData = (\{[^]*?\});<\/script>/.exec(html)?.[1] ?? 'null'));
  } catch {
    // The numbers of the channel are still worth having.
  }
  return [...found.values()];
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
