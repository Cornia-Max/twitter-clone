import { useEffect, useReducer } from 'react';
import { untouched } from '@/mirror';
import { worldDate } from '@/mirror/dates';
import { createSlice } from '@/kernel/slice';
import { MINUTE } from '@/kernel/clock';
import { vfs } from '@/kernel/vfs';
import { changed, fileOf, lensFor } from '../engine/changes';
import { me, owns } from '../engine/me';
import { threads } from '../engine/state';
import type { Eyes, Lens } from '../engine/changes';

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

/** Whoever is signed in on this phone sees what is private where they may write. */
const player: Eyes = (owner) => owns(owner);
const NOTHING: Answer<never> = { data: null, status: 404, stale: false };

/** What the last look at an answer made of it: pages compare by identity. */
const looks = new Map<string, { of: unknown; state: unknown; talk: unknown; who?: string; seen: unknown }>();
function look<T>(path: string, { see, here }: Lens, data: T): T {
  const state = changed.get();
  const talk = path.includes('/discussions') ? threads.get() : null;
  const who = me()?.id;
  const last = looks.get(path);
  if (last?.of === data && last.state === state && last.talk === talk && last.who === who)
    return last.seen as T;
  const seen = here === undefined ? see(data) : (here as T);
  looks.set(path, { of: data, state, talk, who, seen });
  if (looks.size > 300) looks.delete(looks.keys().next().value!);
  return seen;
}

/**
 * `path` below huggingface.co ('/api/models/Qwen/Qwen3-8B'), or a full address of one of its services. With what was
 * changed at real repositories in this world, as `eyes` may see it.
 */
export async function getHub<T>(path: string, force = false, eyes: Eyes = player): Promise<Answer<T>> {
  const lens = lensFor(path, eyes);
  if (lens.here !== undefined) return { data: lens.here as T, status: 200, stale: false };
  if (lens.ask === null) return NOTHING;
  const answer = await getReal<T>(lens.ask, force);
  return answer.data === null ? answer : { ...answer, data: lens.see(answer.data) };
}

/** What is remembered of the real Hub, at once. */
export const peekReal = <T>(path: string): T | null => read<T>(path)?.data ?? null;

/** The real Hub, whatever happened to it in this world. */
export async function getReal<T>(path: string, force = false): Promise<Answer<T>> {
  const known = read<T>(path);
  if (known && !known.stale && !force) return known;
  let call = waiting.get(path) as Promise<Answer<T>> | undefined;
  if (!call) {
    call = (async () => {
      const answer = await untouched.raw(absolute(path)).catch(() => null);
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
  const own = fileOf(path);
  const lens = lensFor(path, player);
  if (lens.ask === null || own?.file === null) return { text: null, status: 404 };
  if (own) {
    const text = await vfs.readText(own.change.volume, `/${own.file.path}`).catch(() => null);
    return { text, status: text === null ? 404 : 200 };
  }
  const answer = await untouched.raw(absolute(lens.ask)).catch(() => null);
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
const isBusy = ({ data, status }: Answer<unknown>): boolean => !data && (status === 429 || status >= 502);

export function useHub<T>(address: string | null): HubState<T> {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  changed.use();
  const lens = address ? lensFor(address, player) : null;
  const path = lens && lens.here === undefined ? lens.ask : null;
  const entry = cache.use((s) => ({ entry: path ? s.byPath[path] : undefined })).entry;

  useEffect(() => {
    if (!path) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const ask = (pause: number): void =>
      void getReal<T>(path).then((answer) => {
        if (!alive) return;
        // Too many questions at once is over in a moment: a page with nothing to show asks again before it gives up.
        if (isBusy(answer) && pause <= 8000) {
          timer = setTimeout(() => ask(pause * 2), pause);
          return;
        }
        settled.set(path, answer);
        redraw();
      });
    ask(2000);
    return () => {
      alive = false;
      clearTimeout(timer);
      settled.delete(path);
    };
  }, [path]);

  const reload = (): void => {
    if (!path) return;
    settled.delete(path);
    redraw();
    void getReal<T>(path, true).then((answer) => {
      settled.set(path, answer);
      redraw();
    });
  };
  const quiet = { stale: false, loading: false, failed: false, reload };
  if (address && lens?.here !== undefined)
    return { ...quiet, data: look(address, lens, null) as T, status: 200 };
  if (!address || !lens || !path) return { ...quiet, data: null, status: address ? 404 : 0 };
  const known = entry ? read<T>(path) : null;
  const last = settled.get(path) as Answer<T> | undefined;
  const answer = known ?? last;
  if (!answer) return { data: null, status: 0, stale: false, loading: true, failed: false, reload };
  return {
    ...answer,
    data: answer.data === null ? null : look(address, lens, answer.data),
    stale: !!last?.stale && answer.stale,
    loading: false,
    failed: !answer.data && (answer.status === 0 || answer.status === 429 || answer.status >= 500),
    reload
  };
}
