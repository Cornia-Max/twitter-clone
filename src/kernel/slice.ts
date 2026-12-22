import { useRef, useSyncExternalStore } from 'react';
import { clear as idbClear, entries as idbEntries, keys as idbKeys } from 'idb-keyval';
import { produce, setAutoFreeze } from 'immer';
import { clock, SECOND } from './clock';
import { DISKS_KEY, stateStore } from './db';
import { whileSeen } from './rest';
import { playerOf, readSpare } from './spare';
import type { SavedPart, SpareState } from './spare';
import type { Ms, Unsubscribe } from '@/contracts/common';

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

/** What is on disk for a slice. */
type Saved = SavedPart;

interface Registered {
  name: string;
  secret: boolean;
  persist: boolean;
  adopt: (disk: Map<string, Saved>) => void;
  flush: () => Promise<void>;
  dump: () => unknown;
  /** The way it is written to disk, right now. */
  saved: () => Saved;
  /** It has to be written again, changed or not. */
  mark: () => void;
  load: (data: unknown) => void;
  /** `data` the way it is written to disk; without it, the state a new world starts with. */
  record: (data?: unknown) => Saved;
}

const registry = new Map<string, Registered>();

/** Committed at once: a page that is being closed does not live to see its transactions through. */
const put = (name: string, saved: Saved): Promise<void> => putAll([[name, saved]]);
const putAll = (entries: Iterable<[string, Saved | string]>, { only = false } = {}): Promise<void> =>
  stateStore(
    'readwrite',
    (table) =>
      new Promise<void>((resolve, reject) => {
        const { transaction } = table;
        transaction.oncomplete = () => resolve();
        transaction.onabort = transaction.onerror = () => reject(transaction.error);
        try {
          if (only) table.clear();
          for (const [name, saved] of entries) table.put(saved, name);
          // Safari learned it late; there the browser commits by itself.
          transaction.commit?.();
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      })
  );

/* ----------------------------------------------------- reading ---------------------------------------------------- */

let reading: Promise<Map<string, Saved>> | undefined;
/** What was on disk at boot and no slice has taken yet: slices of screens that are loaded later find it here. */
let waiting: Map<string, Saved> | undefined;
/** Off from the first look at the disk until it was read: what could not be read must not be replaced by less. */
let known = true;
let released = false;
const writable = (): boolean => known && !released;

const READ_AGAIN: Ms[] = [0.2 * SECOND, SECOND, 2.5 * SECOND];

/** The world as this page found it, for the copy from before an update. */
let found: SpareState | undefined;
/** The database was empty and the world came back from the copy beside it. */
let rescued = false;

const entriesOf = ({ parts, disks }: SpareState): [string, Saved | string][] => [
  ...parts,
  ...(disks ? [[DISKS_KEY, disks] as [string, string]] : [])
];

async function readDisk(): Promise<Map<string, Saved>> {
  if (typeof indexedDB === 'undefined') return new Map();
  for (let attempt = 0; ; attempt++)
    try {
      const all = await idbEntries<string, Saved | string>(stateStore);
      const parts = new Map(all.filter((entry): entry is [string, Saved] => entry[0] !== DISKS_KEY));
      const disks = String(all.find(([name]) => name === DISKS_KEY)?.[1] ?? '');
      found = { parts, disks };
      // A phone nobody has set up, and beside it the copy of one that somebody lived with: the browser has deleted the
      // database. Whoever erases a world on purpose erases the copy too.
      if (playerOf(parts) === null) {
        const spare = await readSpare('now');
        if (spare && playerOf(spare.parts) !== null) {
          await putAll(entriesOf(spare));
          found = spare;
          rescued = true;
        }
      }
      return new Map(found.parts);
    } catch (error) {
      if (attempt >= READ_AGAIN.length) throw error;
      await new Promise((resolve) => setTimeout(resolve, READ_AGAIN[attempt]));
    }
}

/** Gives every slice what was saved. Rejects when the disk cannot be read; nothing is written from then on. */
async function hydrateAll(): Promise<void> {
  if (!reading) {
    known = false;
    reading = readDisk();
    reading.catch(() => (reading = undefined));
  }
  const disk = await reading;
  for (const slice of registry.values()) slice.adopt(disk);
  waiting = disk;
  known = true;
}

/* ----------------------------------------------------- saving ----------------------------------------------------- */

const SAVE_AGAIN: Ms = 5 * SECOND;
/** How often anything that is saved has changed since the page was loaded. */
let changes = 0;
const unsaved = new Set<string>();

/** Something could not be written. Whoever reports it keeps trying and says when it worked. */
export function saveFailed(what: string, error: unknown): void {
  if (!unsaved.has(what)) console.error(`[storage] could not save ${what}`, error);
  unsaved.add(what);
  const full = (error as Error | null)?.name === 'QuotaExceededError';
  saving.set((s) => void (s.problem = { since: s.problem?.since ?? clock.now(), full }));
}
export function saveWorked(what: string): void {
  if (unsaved.delete(what) && !unsaved.size) saving.set((s) => void (s.problem = null));
}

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
  let writing: Promise<unknown> = Promise.resolve();

  const dump = (): T => (compact ? compact(state) : state);
  const asSaved = (data: unknown): Saved => ({ version, state: data, ...(secret && { secret }) });

  const save = async (): Promise<void> => {
    try {
      await put(name, asSaved(dump()));
      saveWorked(name);
    } catch (error) {
      if (released) return;
      dirty = true;
      timer ??= setTimeout(() => void flush(), SAVE_AGAIN);
      saveFailed(name, error);
    }
  };
  const flush = async (): Promise<void> => {
    clearTimeout(timer);
    timer = undefined;
    if (dirty && persist && writable()) {
      dirty = false;
      writing = Promise.all([writing, save()]);
    }
    await writing;
  };

  const replace = (next: T): void => {
    if (next === state) return;
    const previous = state;
    state = next;
    if (persist) {
      changes++;
      dirty = true;
      timer ??= setTimeout(() => void flush(), 700);
    }
    for (const listener of [...listeners]) listener(state, previous);
  };

  let adopted = false;
  const adopt = (disk: Map<string, Saved>): void => {
    if (adopted || !persist) return;
    const saved = disk.get(name);
    if (saved) {
      const loaded = saved.version === version ? (saved.state as T) : migrate?.(saved.state, saved.version);
      // Spread over the initial state so keys added in later releases always exist.
      if (loaded) state = { ...initial(), ...loaded };
      disk.delete(name);
      for (const listener of [...listeners]) listener(state, state);
    }
    adopted = true;
  };

  const watch = (redraw: () => void): Unsubscribe => whileSeen(name, slice.subscribe, redraw);
  const slice: Slice<T> = {
    name,
    get: () => state,
    set: (recipe) => replace(produce(state, recipe as (draft: T) => T | void)),
    use<U>(selector?: (state: T) => U) {
      const cache = useRef<{ of: T; by: unknown; value: unknown } | undefined>(undefined);
      const read = (): unknown => {
        const last = cache.current;
        // React asks again right after drawing. The answer has to be the very same one, also when the selector builds
        // new things inside what it returns: otherwise the screen would be drawn over and over until React gives up.
        if (last && last.of === state && last.by === selector) return last.value;
        const value = selector ? selector(state) : state;
        const same = last && shallowEqual(last.value, value);
        cache.current = { of: state, by: selector, value: same ? last.value : value };
        return cache.current.value;
      };
      return useSyncExternalStore(watch, read, read) as T & U;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    get ready() {
      return persist && !adopted ? hydrateAll() : Promise.resolve();
    },
    reset: () => replace(initial())
  };

  registry.set(name, {
    name,
    secret,
    persist,
    adopt,
    flush,
    dump,
    saved: () => asSaved(dump()),
    mark: () => void (dirty = true),
    load: (data) => replace({ ...initial(), ...(data as T) }),
    record: (data) => asSaved({ ...initial(), ...(data as T) })
  });
  if (waiting) adopt(waiting);

  return slice;
}

/** Whether what happens is being saved. `full`: the browser has no room left. */
export const saving = createSlice(
  'saving',
  () => ({ problem: null as { since: Ms; full: boolean } | null }),
  { persist: false }
);

export const slices = {
  hydrateAll,
  /** What was on disk when the page was loaded. Once: it is as large as the world itself. */
  takeFound(): SpareState | undefined {
    const taken = found;
    found = undefined;
    return taken;
  },
  /** Did the world have to be brought back from its copy? */
  wasRescued: (): boolean => rescued,
  changes: (): number => changes,
  mayWrite: writable,
  /** Everything the way it would be written now, keys included: for the copy in the same browser, never for a file. */
  snapshot: (): Map<string, SavedPart> =>
    new Map([
      ...(waiting ?? []),
      ...[...registry.values()].filter((s) => s.persist).map((s) => [s.name, s.saved()] as const)
    ]),
  isSecret: (name: string): boolean => registry.get(name)?.secret ?? false,
  flushAll: async (): Promise<void> => void (await Promise.all([...registry.values()].map((s) => s.flush()))),
  /** Everything except secrets, for backups. */
  exportAll: (): Record<string, unknown> => ({
    ...Object.fromEntries(
      [...(waiting ?? [])].filter(([, s]) => !s.secret).map(([name, s]) => [name, s.state])
    ),
    ...Object.fromEntries(
      [...registry.values()].filter((s) => s.persist && !s.secret).map((s) => [s.name, s.dump()])
    )
  }),
  importAll(data: Record<string, unknown>): void {
    for (const slice of registry.values())
      if (slice.name in data && !slice.secret) slice.load(data[slice.name]);
  },
  /**
   * Replaces the whole saved world, and which `disks` belong to it, in one transaction: if it fails, nothing changed.
   * What `data` does not mention starts over. Secrets stay as they are.
   */
  async replaceAll(data: Record<string, unknown>, disks: string): Promise<void> {
    const mine = [...registry.values()].filter((s) => s.persist && !s.secret);
    const secrets = [...registry.values(), ...[...(waiting ?? [])].map(([name, s]) => ({ ...s, name }))];
    const kept = new Set(secrets.filter((s) => s.secret).map((s) => s.name));
    const next = new Map<string, unknown>([[DISKS_KEY, disks]]);
    for (const [name, state] of Object.entries(data))
      if (!registry.has(name) && !kept.has(name)) next.set(name, { version: 1, state } satisfies Saved);
    for (const slice of mine) next.set(slice.name, slice.record(data[slice.name]));
    const old = (await idbKeys<string>(stateStore)).filter((name) => !kept.has(name) && !next.has(name));
    await stateStore(
      'readwrite',
      (table) =>
        new Promise<void>((resolve, reject) => {
          const { transaction } = table;
          transaction.oncomplete = () => resolve();
          transaction.onabort = () => reject(transaction.error ?? new Error('The world could not be saved.'));
          try {
            for (const name of old) table.delete(name);
            for (const [name, value] of next) table.put(value, name);
          } catch (error) {
            transaction.abort();
            reject(error);
          }
        })
    );
    for (const name of waiting?.keys() ?? []) if (!kept.has(name)) waiting?.delete(name);
    for (const slice of mine) slice.load(data[slice.name]);
  },
  /**
   * A browser may delete the database under a page that is open. What changes afterwards is saved into an empty one, and
   * the rest of the world would be missing at the next start: so it is written once more. True when that was necessary.
   */
  async heal(): Promise<boolean> {
    if (!writable() || playerOf(this.snapshot()) === null) return false;
    await this.flushAll();
    if ((await idbKeys<string>(stateStore)).includes('player')) return false;
    for (const slice of registry.values()) if (slice.persist) slice.mark();
    await this.flushAll();
    return true;
  },
  /** Puts a copy in the place of everything that is saved. Reload the page afterwards. */
  async goBackTo(copy: SpareState): Promise<void> {
    released = true;
    try {
      await putAll(entriesOf(copy), { only: true });
    } catch (error) {
      released = false;
      throw error;
    }
  },
  /** Another tab runs the world now: nothing in this one may write any more. */
  release(): void {
    released = true;
  },
  /** Wipes persisted state. Reload the page afterwards. */
  async eraseAll(): Promise<void> {
    released = true;
    await idbClear(stateStore);
  }
};
