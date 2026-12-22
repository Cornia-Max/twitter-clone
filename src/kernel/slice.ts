import { useRef, useSyncExternalStore } from 'react';
import { createStore, get as idbGet, set as idbSet, clear as idbClear } from 'idb-keyval';
import { produce, setAutoFreeze } from 'immer';
import type { UseStore } from 'idb-keyval';
import type { Unsubscribe } from '@/contracts/common';

setAutoFreeze(false);

export interface SliceOptions<T> {
  /** Bump when the shape changes incompatibly, and supply `migrate`. New top-level keys need neither. */
  version?: number;
  migrate?: (old: unknown, fromVersion: number) => T;
  /** False keeps it in memory only. */
  persist?: boolean;
  /** Trim before saving (cap logs, drop caches). */
  compact?: (state: T) => T;
  /** Never included in world exports (API keys). */
  secret?: boolean;
}

/** A persistent, reactive piece of world state. */
export interface Slice<T> {
  name: string;
  get(): T;
  /** Mutate the draft (Immer) or return a replacement. */
  set(recipe: (draft: T) => T | void): void;
  /** React hook. Selected value is compared shallowly, so selecting fresh arrays/objects is fine. */
  use(): T;
  use<U>(selector: (state: T) => U): U;
  subscribe(listener: (state: T, previous: T) => void): Unsubscribe;
  ready: Promise<void>;
  reset(): void;
}

interface Registered {
  name: string;
  secret: boolean;
  hydrate: () => Promise<void>;
  flush: () => Promise<void>;
  dump: () => unknown;
  load: (data: unknown) => void;
}

let db: UseStore | undefined;
const store = (): UseStore => (db ??= createStore('mirrorworld', 'slices'));
const registry = new Map<string, Registered>();
let writesEnabled = true;

export function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every((key) =>
    Object.is((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key])
  );
}

export function createSlice<T extends object>(
  name: string,
  initial: () => T,
  options: SliceOptions<T> = {}
): Slice<T> {
  const { version = 1, migrate, persist = true, compact, secret = false } = options;
  let state = initial();
  const listeners = new Set<(state: T, previous: T) => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;

  const flush = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (!dirty || !persist || !writesEnabled) return;
    dirty = false;
    try {
      await idbSet(name, { version, state: compact ? compact(state) : state }, store());
    } catch (error) {
      console.error(`[slice] could not save "${name}"`, error);
    }
  };

  const replace = (next: T): void => {
    if (next === state) return;
    const previous = state;
    state = next;
    if (persist) {
      dirty = true;
      timer ??= setTimeout(() => void flush(), 700);
    }
    for (const listener of [...listeners]) listener(state, previous);
  };

  let hydrated: Promise<void> | undefined;
  const hydrate = (): Promise<void> =>
    (hydrated ??= (async () => {
      if (!persist || typeof indexedDB === 'undefined') return;
      const saved = await idbGet<{ version: number; state: T }>(name, store()).catch(() => undefined);
      if (!saved) return;
      const loaded = saved.version === version ? saved.state : migrate?.(saved.state, saved.version);
      // Spread over the initial state so keys added in later releases always exist.
      if (loaded) state = { ...initial(), ...loaded };
      for (const listener of [...listeners]) listener(state, state);
    })());

  const slice: Slice<T> = {
    name,
    get: () => state,
    set: (recipe) => replace(produce(state, recipe as (draft: T) => T | void)),
    use<U>(selector?: (state: T) => U) {
      const cache = useRef<{ value: unknown } | undefined>(undefined);
      const read = (): unknown => {
        const value = selector ? selector(state) : state;
        if (cache.current && shallowEqual(cache.current.value, value)) return cache.current.value;
        cache.current = { value };
        return value;
      };
      return useSyncExternalStore(slice.subscribe, read, read) as T & U;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get ready() {
      return hydrate();
    },
    reset: () => replace(initial())
  };

  registry.set(name, {
    name,
    secret,
    hydrate,
    flush,
    dump: () => (compact ? compact(state) : state),
    load: (data) => replace({ ...initial(), ...(data as T) })
  });

  return slice;
}

export const slices = {
  hydrateAll: async (): Promise<void> =>
    void (await Promise.all([...registry.values()].map((s) => s.hydrate()))),
  flushAll: async (): Promise<void> => void (await Promise.all([...registry.values()].map((s) => s.flush()))),
  /** Everything except secrets, for backups. */
  exportAll: (): Record<string, unknown> =>
    Object.fromEntries([...registry.values()].filter((s) => !s.secret).map((s) => [s.name, s.dump()])),
  importAll(data: Record<string, unknown>): void {
    for (const [name, value] of Object.entries(data)) registry.get(name)?.load(value);
  },
  /** Another tab runs the world now: nothing in this one may write any more. */
  release(): void {
    writesEnabled = false;
  },
  /** Wipes persisted state. Reload the page afterwards. */
  async eraseAll(): Promise<void> {
    writesEnabled = false;
    await idbClear(store());
  }
};
