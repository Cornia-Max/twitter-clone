import { mirror } from '@/mirror';
import { worldDate } from '@/mirror/dates';
import { createSlice } from '@/kernel/slice';
import { HOUR, MINUTE } from '@/kernel/clock';

/**
 * The real GitHub, read through its public API. Without a key it answers only sixty questions an hour, so what is known
 * is kept for hours, shown at once, and still shown when GitHub cannot be reached.
 */
const API = 'https://api.github.com';
const FRESH = 4 * HOUR;
const LARGEST = 900_000;

interface Entry {
  at: number;
  status: number;
  body: string;
}
const cache = createSlice('github_cache', () => ({ byPath: {} as Record<string, Entry> }), {
  compact: (s) => {
    let budget = 6_000_000;
    const kept = Object.entries(s.byPath)
      .sort(([, a], [, b]) => b.at - a.at)
      .filter(([, { body }]) => body.length < LARGEST && (budget -= body.length) > 0);
    return { byPath: Object.fromEntries(kept) };
  }
});

export interface Answer<T> {
  data: T | null;
  /** 0 when GitHub could not be reached and nothing was remembered. */
  status: number;
  /** An earlier answer, because no new one could be had. */
  stale: boolean;
}

const parsed = new Map<string, { at: number; data: unknown }>();
const waiting = new Map<string, Promise<Answer<unknown>>>();
/** Used up the hourly allowance, or offline: no point in asking again before this. */
let pausedUntil = 0;

function known<T>(path: string): (Answer<T> & { fresh: boolean }) | null {
  const entry = cache.get().byPath[path];
  if (!entry) return null;
  let value = parsed.get(path);
  if (value?.at !== entry.at) {
    let data: unknown = null;
    try {
      data = entry.status === 200 ? JSON.parse(entry.body, worldDate) : null;
    } catch {
      data = null;
    }
    parsed.set(path, (value = { at: entry.at, data }));
  }
  const fresh = Date.now() - entry.at < FRESH;
  return { data: value.data as T | null, status: entry.status, stale: false, fresh };
}

/** `path` below api.github.com: '/repos/cli/cli'. */
export async function getApi<T>(path: string, force = false): Promise<Answer<T>> {
  const old = known<T>(path);
  if (old?.fresh && !force) return old;
  if (Date.now() < pausedUntil && !force)
    return old ? { ...old, stale: true } : { data: null, status: 0, stale: true };
  let call = waiting.get(path) as Promise<Answer<T>> | undefined;
  if (!call) {
    call = (async () => {
      const answer = await mirror.raw(API + path).catch(() => null);
      const refused = !answer || [403, 429].includes(answer.status) || answer.status >= 500;
      if (refused || answer.truncated) {
        if (refused) pausedUntil = Date.now() + (answer?.status === 403 ? 10 : 1) * MINUTE;
        return old ? { ...old, stale: true } : { data: null, status: answer?.status ?? 0, stale: true };
      }
      const { status, body } = answer;
      cache.set((s) => void (s.byPath[path] = { at: Date.now(), status, body: status === 200 ? body : '' }));
      return known<T>(path) ?? { data: null, status, stale: false };
    })().finally(() => waiting.delete(path));
    waiting.set(path, call);
  }
  return call;
}

/** A text file of a real repository, or null. */
export async function getRawFile(fullName: string, ref: string, path: string): Promise<string | null> {
  const url = `https://raw.githubusercontent.com/${fullName}/${ref}/${path.split('/').map(encodeURIComponent).join('/')}`;
  const answer = await mirror.raw(url).catch(() => null);
  return answer?.status === 200 && !answer.encoding && !answer.truncated ? answer.body : null;
}
