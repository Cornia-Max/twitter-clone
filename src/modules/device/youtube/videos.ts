import { clock, DAY, HOUR } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { isOnline } from '@/os/api';
import type { Ms } from '@/contracts/common';
import type { MirrorApi, MirrorChannel } from '@/contracts/mirror';

type SearchHit = Awaited<ReturnType<MirrorApi['webSearch']>>[number];

export interface Video {
  id: string;
  title: string;
  channel: string;
  /** '/@name' or '/channel/UC…' on youtube.com. */
  channelPath: string;
  /** Text of the web search, the only thing known about its contents. */
  text: string;
  /** As the web search wrote it, until the real number is read. */
  views?: string;
  counts?: { views: number; likes?: number; at: Ms };
  publishedAt?: Ms;
  /** How long it is, as its channel's page prints it. */
  seconds?: number;
  /** Deleted since: YouTube only has its grey stand-in picture. */
  gone?: boolean;
}

export const youtube = createSlice('device_youtube', () => ({
  videos: {} as Record<string, Video>,
  /** Newest first. */
  history: [] as { id: string; at: Ms }[],
  /** Where the player stopped, and how long it is, in seconds. */
  progress: {} as Record<string, { at: number; of: number }>,
  searches: [] as string[],
  later: [] as string[],
  liked: [] as string[],
  disliked: [] as string[],
  channels: [] as { path: string; name: string; since: Ms }[],
  /** Answers of earlier searches: quick, and there without a connection. */
  found: {} as Record<string, { at: Ms; ids: string[] }>,
  /** 'Not interested'. */
  hidden: [] as string[],
  /** By their path. */
  about: {} as Record<string, Omit<MirrorChannel, 'latest'> & { latest: string[]; at: Ms }>,
  /** When the page behind the bell was last opened. */
  newsAt: 0 as Ms
}));

const ID = /^[\w-]{11}$/;

/** The video a link leads to, whatever the form of the link. */
export function videoIdOf(link: string): string | null {
  let url: URL;
  try {
    url = new URL(link, 'https://www.youtube.com');
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const [, first = '', second = ''] = url.pathname.split('/');
  const id =
    host === 'youtu.be'
      ? first
      : host === 'youtube.com' || host === 'youtube-nocookie.com'
        ? first === 'watch'
          ? url.searchParams.get('v')
          : /^(shorts|embed|live|v)$/.test(first)
            ? second
            : null
        : null;
  return id && ID.test(id) ? id : null;
}

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1);
const EMPTY = new Set(
  'the an and or of to in on for with from by at is are how what why my your this that it be do video videos youtube official'.split(
    ' '
  )
);
/** The words that say what somebody is after; all of them when there are no others. */
const telling = (text: string): string[] => {
  const all = words(text);
  const some = all.filter((word) => !EMPTY.has(word));
  return some.length ? some : all;
};

/** '1.2M views' out of what a search engine quotes. */
export const viewsIn = (text: string): string | undefined =>
  /\b([\d.,]+\s?[KMB]?)\s+views\b/i.exec(text)?.[1].replace(/\s/g, '');

export const cleanTitle = (title: string): string => title.replace(/\s*[-–|·]\s*YouTube\s*$/i, '').trim();

/** Videos among web hits that have to do with the question, best first, each once. */
export function pickVideos(hits: SearchHit[], query: string): { id: string; title: string; text: string }[] {
  const asked = telling(query);
  const out = new Map<string, { id: string; title: string; text: string; score: number }>();
  for (const [i, { url, title, snippet }] of hits.entries()) {
    const id = videoIdOf(url);
    if (!id || out.has(id)) continue;
    const there = new Set(words(`${title} ${snippet}`));
    const share = asked.length ? asked.filter((word) => there.has(word)).length / asked.length : 1;
    if (share < 0.34) continue;
    // Some hits come from link sites, whose words are not about the video.
    const text = /^\d+ points and \d+ comments/.test(snippet) ? '' : snippet;
    out.set(id, { id, title: cleanTitle(title), text, score: share - i / 200 });
  }
  // Loose matches only fill up a short list.
  return [...out.values()]
    .sort((a, b) => b.score - a.score)
    .filter(({ score }, i) => score >= 0.45 || i < 6)
    .map(({ id, title, text }) => ({ id, title, text }));
}

const watchUrl = (id: string): string => `https://www.youtube.com/watch?v=${id}`;

/** Title and channel from YouTube's own oEmbed. Null: not there or not public. Undefined: nobody could be asked. */
async function facts(
  id: string
): Promise<Pick<Video, 'title' | 'channel' | 'channelPath'> | null | undefined> {
  const answer = await mirror
    .raw(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watchUrl(id))}`)
    .catch(() => null);
  if (!answer) return undefined;
  if (answer.status >= 400) return answer.status === 429 || answer.status >= 500 ? undefined : null;
  try {
    const {
      title,
      author_name: channel,
      author_url: link
    } = JSON.parse(answer.body) as Record<string, string>;
    return { title, channel, channelPath: new URL(link).pathname };
  } catch {
    return undefined;
  }
}

function store(videos: Video[]): void {
  youtube.set((s) => {
    for (const video of videos) s.videos[video.id] = { ...s.videos[video.id], ...video };
    const ids = Object.keys(s.videos);
    if (ids.length <= 400) return;
    const keep = new Set([
      ...s.history.slice(0, 200).map(({ id }) => id),
      ...s.later,
      ...s.liked,
      ...Object.values(s.found).flatMap((answer) => answer.ids),
      ...Object.values(s.about ?? {})
        .sort((a, b) => b.at - a.at)
        .slice(0, 5)
        .flatMap(({ latest }) => latest)
    ]);
    for (const id of ids) if (!keep.has(id)) delete s.videos[id];
  });
}

export async function loadVideo(id: string): Promise<Video | null> {
  const known = youtube.get().videos[id];
  if (known?.channel) return known;
  const now = await facts(id);
  if (!now)
    return known ?? (now === undefined ? { id, title: '', channel: '', channelPath: '', text: '' } : null);
  const video = { id, text: known?.text ?? '', ...now };
  store([video]);
  return video;
}

const asked = new Map<string, number>();
/** Once an hour at most, whatever came of it. */
const mayAsk = (key: string, at: Ms | undefined, age: Ms): boolean => {
  if (!isOnline() || clock.now() - (at ?? 0) < age || Date.now() - (asked.get(key) ?? 0) < HOUR) return false;
  asked.set(key, Date.now());
  return true;
};

/** Views and likes of a video somebody opened, and what its channel says about itself. */
export async function countVideo(id: string): Promise<void> {
  const path = youtube.get().videos[id]?.channelPath;
  if (path) void countChannel(path);
  if (!mayAsk(id, youtube.get().videos[id]?.counts?.at, 3 * HOUR)) return;
  const real = await mirror.youtubeVideo(id).catch(() => null);
  if (!real?.views) return;
  const { views, likes } = real;
  youtube.set((s) => {
    const video = s.videos[id];
    if (!video) return;
    video.counts = { views, likes, at: clock.now() };
    video.views = short(views);
  });
}

/** Subscribers, picture and newest videos of a channel. */
export async function countChannel(path: string): Promise<void> {
  if (!mayAsk(path, youtube.get().about[path]?.at, 12 * HOUR)) return;
  const real = await mirror.youtubeChannel(path).catch(() => null);
  if (!real) return;
  const { latest = [], ...about } = real;
  store(
    latest.map((card) => {
      const known = youtube.get().videos[card.id] as Video | undefined;
      return { text: '', ...known, ...card, channel: about.name, channelPath: path };
    })
  );
  youtube.set((s) => {
    s.about[path] = { ...about, latest: latest.map(({ id }) => id), at: clock.now() };
    for (const [old] of Object.entries(s.about)
      .sort(([, a], [, b]) => b.at - a.at)
      .slice(150))
      delete s.about[old];
  });
}

/** What the channels one follows put online, newest first: the page behind the bell. */
export function newsOf(s: ReturnType<typeof youtube.get>): (Video & { publishedAt: Ms })[] {
  return s.channels
    .flatMap(({ path }) => (s.about[path]?.latest ?? []).slice(0, 6))
    .flatMap((id) => s.videos[id] ?? [])
    .filter((video): video is Video & { publishedAt: Ms } => !!video.publishedAt && !video.gone)
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, 40);
}

/** Channels that may be meant by some words: '/@raspberrypi' for 'raspberry pi'. */
function handlesFor(query: string): string[] {
  const asked = telling(query).filter((word) => /^[a-z\d]+$/.test(word));
  if (!asked.length || asked.length > 4) return [];
  const names = [asked.join(''), asked.join('-'), ...asked.filter((word) => word.length > 4)];
  return [...new Set(names)].flatMap((name) => (/^[\w-]{3,30}$/.test(name) ? `/@${name}` : [])).slice(0, 3);
}
/** Names are taken by anybody: only a channel many people follow is what somebody looks for. */
const wellKnown = (subscribers = ''): boolean => /^(\d{2,3}(\.\d+)?K|[\d.]+[MB])$/.test(subscribers);

/**
 * Real views, age and length for the first results of a search, and the channel somebody may have meant: the web search
 * finds only a handful of videos.
 */
export async function fillResults(query: string, found: Video[]): Promise<void> {
  for (const path of handlesFor(query)) await countChannel(path);
  for (const { id } of found.slice(0, 8)) await countVideo(id);
}
/** The channel with the name that was typed, as YouTube puts it above the videos. */
export function channelMeant(s: ReturnType<typeof youtube.get>, query: string): string | undefined {
  const asked = new Set(telling(query));
  return handlesFor(query).find((path) => {
    const about = s.about[path];
    return about && wellKnown(about.subscribers) && words(about.name).some((word) => asked.has(word));
  });
}
/** What the channels among the results have besides that fits the words. */
export function alsoFits(s: ReturnType<typeof youtube.get>, query: string, found: Video[]): Video[] {
  const asked = telling(query);
  const meant = channelMeant(s, query);
  const there = new Set(found.map(({ id }) => id));
  const fits = (video: Video): boolean => {
    if (video.channelPath === meant) return true;
    const title = new Set(words(`${video.title} ${video.channel}`));
    return asked.length > 0 && asked.every((word) => title.has(word));
  };
  return [...new Set([...(meant ? [meant] : []), ...found.map(({ channelPath }) => channelPath)])]
    .flatMap((path) => s.about[path]?.latest ?? [])
    .flatMap((id) => s.videos[id] ?? [])
    .filter((video) => !there.has(video.id) && !video.gone && fits(video))
    .slice(0, 15);
}

/** 1.2M, 45K, 812: rounded down like YouTube does. */
export const short = (n: number): string =>
  new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: n < 1000 || n >= 10 ** (3 * Math.floor(Math.log10(n) / 3) + 1) ? 0 : 1,
    roundingMode: 'trunc'
  } as Intl.NumberFormatOptions).format(n);

const running = new Map<string, Promise<Video[] | null>>();
const FRESH = 6 * HOUR;

/**
 * Real videos for some words, through the public web search. Null when it could not be asked. `quick` asks less of it:
 * for shelves that nobody waits for.
 */
export function searchVideos(query: string, quick = false): Promise<Video[] | null> {
  const plain = words(query).join(' ');
  if (!plain) return Promise.resolve([]);
  const { found } = youtube.get();
  const key = quick && !found[plain] ? `${plain} ~` : plain;
  const before = found[key];
  const again = (): Video[] => (before?.ids ?? []).flatMap((id) => youtube.get().videos[id] ?? []);
  if (before && clock.now() - before.at < FRESH && before.ids.length) return Promise.resolve(again());
  if (!isOnline()) return Promise.resolve(before ? again() : null);
  const busy = running.get(key);
  if (busy) return busy;
  const work = (async (): Promise<Video[] | null> => {
    // Every shape of the question finds a few others.
    const asked = await Promise.all(
      [
        `site:youtube.com/watch ${query}`,
        `${query} video youtube.com/watch`,
        ...(quick
          ? []
          : [
              `${query} video tutorial youtube.com/watch`,
              `site:youtube.com ${query}`,
              `${query} youtube video`
            ])
      ].map((q) => mirror.webSearch(q).catch(() => null))
    );
    if (asked.every((answer) => !answer)) return before ? again() : null;
    const picked = pickVideos(
      asked.flatMap((answer) => answer ?? []),
      query
    ).slice(0, 18);
    const videos = (
      await Promise.all(
        picked.map(async ({ id, title, text }): Promise<Video | null> => {
          const known = youtube.get().videos[id];
          if (known?.channel) return known;
          const now = await facts(id);
          if (now === null) return null;
          return { id, title, channel: '', channelPath: '', text, views: viewsIn(text), ...now };
        })
      )
    ).filter((video) => video !== null);
    store(videos);
    youtube.set((s) => {
      s.found[key] = { at: clock.now(), ids: videos.map(({ id }) => id) };
      for (const [old] of Object.entries(s.found)
        .sort(([, a], [, b]) => b.at - a.at)
        .slice(30))
        delete s.found[old];
    });
    return videos;
  })().finally(() => running.delete(key));
  running.set(key, work);
  return work;
}

/** What the home feed is built from: what the player looked for, watches and follows. Nothing: an empty home. */
export function topicsOf(s: ReturnType<typeof youtube.get>): string[] {
  const watched = s.history.slice(0, 12).flatMap(({ id }) => s.videos[id]?.channel || []);
  const all = [
    ...s.searches.slice(0, 4),
    ...s.channels.slice(0, 3).map(({ name }) => name),
    ...new Set(watched)
  ];
  const seen = new Set<string>();
  return all.filter((topic) => !seen.has(topic.toLowerCase()) && !!seen.add(topic.toLowerCase())).slice(0, 6);
}

/** One of each list in turn, every video once. */
export function interleave(lists: Video[][], without: Set<string>): Video[] {
  const out = new Map<string, Video>();
  for (let i = 0; lists.some((list) => i < list.length); i++)
    for (const list of lists) {
      const video = list[i];
      if (video && !without.has(video.id)) out.set(video.id, video);
    }
  return [...out.values()];
}

export const noteSearch = (query: string): void =>
  youtube.set(
    (s) =>
      void (s.searches = [
        query,
        ...s.searches.filter((other) => other.toLowerCase() !== query.toLowerCase())
      ].slice(0, 25))
  );
export function noteWatched(id: string): void {
  youtube.set(
    (s) =>
      void (s.history = [{ id, at: clock.now() }, ...s.history.filter((item) => item.id !== id)].slice(
        0,
        300
      ))
  );
}
export function toggleIn(list: 'later' | 'liked' | 'disliked', id: string): boolean {
  const on = !youtube.get()[list].includes(id);
  youtube.set((s) => {
    s[list] = on ? [id, ...s[list]] : s[list].filter((other) => other !== id);
    if (on && list === 'liked') s.disliked = s.disliked.filter((other) => other !== id);
    if (on && list === 'disliked') s.liked = s.liked.filter((other) => other !== id);
  });
  return on;
}
export function toggleChannel(path: string, name: string): boolean {
  const on = !youtube.get().channels.some((channel) => channel.path === path);
  youtube.set(
    (s) =>
      void (s.channels = on
        ? [{ path, name, since: clock.now() }, ...s.channels]
        : s.channels.filter((channel) => channel.path !== path))
  );
  return on;
}

/** 'Today', 'Yesterday', 'Monday', 'Dec 3'. */
export function dayLabel(at: Ms, now: Ms): string {
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start) return 'Today';
  if (at >= start - DAY) return 'Yesterday';
  return new Date(at).toLocaleDateString(
    'en-US',
    at > start - 6 * DAY ? { weekday: 'long' } : { month: 'short', day: 'numeric' }
  );
}

export function clockText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return (parts[0] ? parts : parts.slice(1))
    .map((part, i) => (i ? String(part).padStart(2, '0') : part))
    .join(':');
}
