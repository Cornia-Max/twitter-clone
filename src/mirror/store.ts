import { createSlice } from '@/kernel/slice';
import { worldDates } from './dates';
import type { MirrorXProfile } from '@/contracts/mirror';

/* The client side of the mirror cache: fresh answers in memory, the last good answer of what the world cannot open
   without in IndexedDB, and one request at a time per question. Real time throughout: a fast-forwarded world clock does
   not make the real world's news any older. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type Kind =
  | 'x.profile'
  | 'x.post'
  | 'x.search'
  | 'trends'
  | 'news'
  | 'hackerNews'
  | 'search'
  | 'article'
  | 'raw'
  | 'wiki'
  | 'images'
  | 'gifs'
  | 'hf.list'
  | 'hf.repo'
  | 'hf.rows'
  | 'aiModels'
  | 'gpuPrices'
  | 'github'
  | 'weather'
  | 'geo'
  | 'domain'
  | 'discord';

/** `keep`: how many answers of this kind survive a reload. */
const POLICY: Record<Kind, { ttl: number; keep?: number }> = {
  'x.profile': { ttl: 5 * MINUTE, keep: 40 },
  'x.post': { ttl: 5 * MINUTE },
  'x.search': { ttl: 2 * MINUTE },
  trends: { ttl: 15 * MINUTE, keep: 2 },
  news: { ttl: 5 * MINUTE, keep: 14 },
  hackerNews: { ttl: 5 * MINUTE, keep: 2 },
  search: { ttl: 30 * MINUTE },
  article: { ttl: DAY },
  raw: { ttl: 0 },
  wiki: { ttl: DAY },
  images: { ttl: DAY },
  gifs: { ttl: HOUR },
  'hf.list': { ttl: 10 * MINUTE, keep: 14 },
  'hf.repo': { ttl: 10 * MINUTE },
  'hf.rows': { ttl: DAY },
  aiModels: { ttl: 6 * HOUR, keep: 3 },
  gpuPrices: { ttl: 6 * HOUR, keep: 1 },
  github: { ttl: HOUR },
  weather: { ttl: 10 * MINUTE, keep: 6 },
  geo: { ttl: 30 * DAY, keep: 10 },
  domain: { ttl: 10 * MINUTE },
  discord: { ttl: DAY }
};
/** Up to this many lifetimes an old answer is handed out at once while a new one is on its way. */
const GRACE = 6;

interface Entry {
  kind: Kind;
  at: number;
  data: unknown;
}

type Entries = Record<string, Entry>;

/** Keeps the newest answers of each kind, and of a profile only what its first screen shows. */
function trim(entries: Entries): Entries {
  const count = new Map<Kind, number>();
  return Object.fromEntries(
    Object.entries(entries)
      .sort(([, a], [, b]) => b.at - a.at)
      .filter(([, { kind }]) => {
        count.set(kind, (count.get(kind) ?? 0) + 1);
        return count.get(kind)! <= (POLICY[kind]?.keep ?? 0);
      })
      .map(([key, entry]) => {
        if (entry.kind !== 'x.profile') return [key, entry];
        const { highlights: _, latest, ...profile } = entry.data as MirrorXProfile;
        return [key, { ...entry, data: { ...profile, latest: latest.slice(0, 15) } }];
      })
  );
}

export const mirrorCache = createSlice('mirrorCache', () => ({ entries: {} as Entries }), {
  compact: (state) => ({ entries: trim(state.entries) }),
  // Nothing secret in it, but a backup of the world has no use for yesterday's news.
  secret: true
});

const memory = new Map<string, Entry>();
const running = new Map<string, Promise<unknown>>();
const MAX_MEMORY = 600;
/** After a failure the same question waits a little before it is asked again. */
const COOL_DOWN = 20_000;
const failedAt = new Map<string, number>();
/** Somebody pressed Retry: this question goes out at once, however short ago it failed. */
export const askAtOnce = (key: string): void => void failedAt.delete(key);

/* What a call made of its answer, for useMirror. */
export type Freshness = 'fresh' | 'stale' | 'failed';
const freshness = new Map<string, Freshness>();
export const freshnessOf = (key: string): Freshness | undefined => freshness.get(key);

const listeners = new Set<(key: string) => void>();
export const onRefreshed = (listener: (key: string) => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

let collecting: { keys: Set<string>; force: boolean } | undefined;
/** Runs `fn` and records which questions it asks before its first await. `force` skips fresh answers. */
export function collect<T>(fn: () => T, force = false): { result: T; keys: Set<string> } {
  const outer = collecting;
  const own = (collecting = { keys: new Set<string>(), force });
  try {
    return { result: fn(), keys: own.keys };
  } finally {
    collecting = outer;
  }
}

function remember(key: string, entry: Entry): void {
  if (!POLICY[entry.kind].ttl) return;
  memory.delete(key);
  memory.set(key, entry);
  if (memory.size > MAX_MEMORY) memory.delete(memory.keys().next().value!);
  // An empty answer is a fact for now, not something worth opening the world with.
  const empty = entry.data === null || (Array.isArray(entry.data) && !entry.data.length);
  if (!POLICY[entry.kind].keep || empty) return;
  const entries = { ...mirrorCache.get().entries, [key]: entry };
  mirrorCache.set(() => ({ entries: Object.keys(entries).length > 160 ? trim(entries) : entries }));
}

async function load(
  kind: Kind,
  key: string,
  url: string,
  headers?: Record<string, string>
): Promise<unknown> {
  try {
    const response = await fetch(url, { headers, signal: AbortSignal.timeout(28_000) });
    if (!response.ok) throw new Error(String(response.status));
    const data = (await response.json()) as unknown;
    // Some of the services the browser asks itself say 200 to everything.
    if (url.startsWith('https:') && data && typeof data === 'object' && 'error' in data)
      throw new Error('refused');
    // The server had to fall back to an old answer itself: use it, but ask again soon.
    const old = response.headers.get('x-mirror-stale') === '1';
    remember(key, { kind, at: old ? Date.now() - POLICY[kind].ttl : Date.now(), data });
    freshness.set(key, old ? 'stale' : 'fresh');
    failedAt.delete(key);
    return data;
  } catch (error) {
    failedAt.set(key, Date.now());
    freshness.set(key, memory.has(key) || mirrorCache.get().entries[key] ? 'stale' : 'failed');
    throw error;
  } finally {
    running.delete(key);
    // Of what is never kept nobody can read the answer again: asking would only send the question once more.
    if (POLICY[kind].ttl) for (const listener of [...listeners]) listener(key);
  }
}

/** Never throws. `fallback` is what the caller gets when there is neither an answer nor a memory of one. */
export async function ask<T>(
  kind: Kind,
  path: string,
  query: Record<string, string | number | undefined>,
  fallback: T,
  headers?: Record<string, string>
): Promise<T> {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(name, String(value));
  const search = params.toString();
  const key = `${path}?${search}`;
  collecting?.keys.add(key);
  const force = collecting?.force ?? false;
  const patient = !!collecting;

  await mirrorCache.ready;
  const { ttl } = POLICY[kind];
  const here = (data: T): T => worldDates(kind, path, data);
  const known = memory.get(key) ?? mirrorCache.get().entries[key];
  const age = known ? Date.now() - known.at : Infinity;
  if (known && age < ttl && !force) {
    freshness.set(key, 'fresh');
    return here(known.data as T);
  }
  const coolingDown = !force && Date.now() - (failedAt.get(key) ?? 0) < COOL_DOWN;
  if (coolingDown) return known ? (here(known.data as T) ?? fallback) : fallback;

  let work = running.get(key);
  if (!work) {
    // A few open services are asked by the browser itself.
    const address = path.startsWith('https:') ? key : `/api/mirror/${key.replace(/\?$/, '')}`;
    work = load(kind, key, address, headers);
    running.set(key, work);
    work.catch(() => undefined);
  }
  // Components show what there is and are told when the new answer arrives; other callers get the old answer only
  // while it is still reasonably current, otherwise they wait for the new one.
  if (known && !force && (patient || age < ttl * GRACE)) {
    freshness.set(key, 'stale');
    return here(known.data as T);
  }
  try {
    return here((await work) as T) ?? fallback;
  } catch {
    return known ? (here(known.data as T) ?? fallback) : fallback;
  }
}

/** Tests only. */
export function forget(): void {
  memory.clear();
  running.clear();
  failedAt.clear();
  freshness.clear();
  mirrorCache.reset();
}
