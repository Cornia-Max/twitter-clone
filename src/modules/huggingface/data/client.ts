import { useEffect, useReducer } from 'react';
import { mirror } from '@/mirror';
import { worldDate } from '@/mirror/dates';
import { createSlice } from '@/kernel/slice';
import { MINUTE } from '@/kernel/clock';

/**
 * The real Hub, read through its public JSON API. An answer is shown at once when it was seen before and refreshed in
 * the background, so the site keeps working (with what it knew) when the real one cannot be reached.
 */
const HF = 'https://huggingface.co';
const FRESH = 5 * MINUTE;

interface Entry {
  at: number;
  status: number;
  body: string;
}
const cache = createSlice('huggingface_cache', () => ({ byPath: {} as Record<string, Entry> }), {
  compact: (s) => {
    let budget = 4_000_000;
    const kept = Object.entries(s.byPath)
      .sort(([, a], [, b]) => b.at - a.at)
      .filter(([, { body }]) => body.length < 700_000 && (budget -= body.length) > 0);
    return { byPath: Object.fromEntries(kept) };
  }
});

const parsed = new Map<string, { at: number; data: unknown }>();
const waiting = new Map<string, Promise<Answer<unknown>>>();

export interface Answer<T> {
  data: T | null;
  /** 0 when the real Hub could not be reached and nothing was remembered. */
  status: number;
  stale: boolean;
}

function read<T>(path: string): Answer<T> | null {
  const entry = cache.get().byPath[path];
  if (!entry) return null;
  let known = parsed.get(path);
  if (known?.at !== entry.at) {
    let data: unknown = null;
    try {
      data = entry.status === 200 ? JSON.parse(entry.body, worldDate) : null;
    } catch {
      data = null;
    }
    parsed.set(path, (known = { at: entry.at, data }));
  }
  return { data: known.data as T | null, status: entry.status, stale: Date.now() - entry.at > FRESH };
}

export const absolute = (path: string): string => (/^https?:/.test(path) ? path : HF + path);

/** `path` below huggingface.co ('/api/models/Qwen/Qwen3-8B'), or a full address of one of its services. */
export async function getHub<T>(path: string, force = false): Promise<Answer<T>> {
  const known = read<T>(path);
  if (known && !known.stale && !force) return known;
  let call = waiting.get(path) as Promise<Answer<T>> | undefined;
  if (!call) {
    call = (async () => {
      const answer = await mirror.raw(absolute(path)).catch(() => null);
      if (!answer || answer.status === 429 || answer.status >= 500 || answer.truncated)
        return known ? { ...known, stale: true } : { data: null, status: answer?.status ?? 0, stale: true };
      cache.set((s) => {
        s.byPath[path] = {
          at: Date.now(),
          status: answer.status,
          body: answer.status === 200 ? answer.body : ''
        };
      });
      return read<T>(path) ?? { data: null, status: answer.status, stale: false };
    })().finally(() => waiting.delete(path));
    waiting.set(path, call);
  }
  return call;
}

/** Text files of real repos. */
export async function getHubText(
  path: string
): Promise<{ text: string | null; status: number; truncated?: boolean }> {
  const answer = await mirror.raw(absolute(path)).catch(() => null);
  if (!answer) return { text: null, status: 0 };
  return {
    text: answer.status === 200 && !answer.encoding ? answer.body : null,
    status: answer.status,
    truncated: answer.truncated
  };
}

export interface HubState<T> extends Answer<T> {
  loading: boolean;
  /** Could not be reached, as opposed to "does not exist". */
  failed: boolean;
  reload: () => void;
}

const settled = new Map<string, Answer<unknown>>();

/** Null asks for nothing. */
export function useHub<T>(path: string | null): HubState<T> {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const entry = cache.use((s) => ({ entry: path ? s.byPath[path] : undefined })).entry;

  useEffect(() => {
    if (!path) return;
    let alive = true;
    void getHub<T>(path).then((answer) => {
      settled.set(path, answer);
      if (alive) redraw();
    });
    return () => {
      alive = false;
      settled.delete(path);
    };
  }, [path]);

  const reload = (): void => {
    if (!path) return;
    settled.delete(path);
    redraw();
    void getHub<T>(path, true).then((answer) => {
      settled.set(path, answer);
      redraw();
    });
  };
  if (!path) return { data: null, status: 0, stale: false, loading: false, failed: false, reload };
  const known = entry ? read<T>(path) : null;
  const last = settled.get(path) as Answer<T> | undefined;
  const answer = known ?? last;
  if (!answer) return { data: null, status: 0, stale: false, loading: true, failed: false, reload };
  return {
    ...answer,
    stale: !!last?.stale && answer.stale,
    loading: false,
    failed: !answer.data && (answer.status === 0 || answer.status === 429 || answer.status >= 500),
    reload
  };
}
