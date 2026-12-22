import { useEffect, useState } from 'react';
import {
  clear as idbClear,
  del as idbDel,
  delMany as idbDelMany,
  get as idbGet,
  keys as idbKeys,
  set as idbSet
} from 'idb-keyval';
import { clock, SECOND } from './clock';
import { DISKS_KEY, fileStore, stateStore } from './db';
import { newId } from './ids';
import { saveFailed, saveWorked } from './slice';
import type { UseStore } from 'idb-keyval';
import type { Ms, Unsubscribe } from '@/contracts/common';

/**
 * Real files, stored in the browser. A volume is a disk: 'phone', 'pod_x', 'site_y', 'repo_z'. Paths are absolute.
 * Terminals, notebooks, the code editor, deployments, Hub repos and uploads all share this one filesystem.
 */
export interface VStat {
  path: string;
  name: string;
  type: 'file' | 'dir';
  size: number;
  mtime: Ms;
}

type Meta = { t: 'f' | 'd'; s: number; m: Ms };
type Index = Map<string, Meta>;

const indexes = new Map<string, Promise<Index>>();
const watchers = new Map<string, Set<(paths: string[]) => void>>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const pendingIndexWrites = new Map<string, ReturnType<typeof setTimeout>>();
let released = false;

/** Every change goes through here: a tab that gave the world away must not touch the disks of the one running it. */
const writable = (): UseStore => {
  if (released) throw new Error('EROFS: read-only file system, the world runs in another tab');
  return fileStore;
};

/** Which set of disks is in use, as the start of its keys. An import fills another set and then switches to it. */
let disks = '';
let located: Promise<void> | undefined;
const setOf = (id: string): string => (id ? `${id}/` : '');
function locate(): Promise<void> {
  if (!located) {
    located = idbGet<string>(DISKS_KEY, stateStore).then((id) => void (disks = setOf(id ?? '')));
    located.catch(() => (located = undefined));
  }
  return located;
}

const contentKey = (volume: string, path: string, set = disks): string => `${set}f:${volume}:${path}`;
const indexKey = (volume: string, set = disks): string => `${set}i:${volume}`;

export function normalizePath(path: string, cwd = '/'): string {
  const parts: string[] = [];
  for (const part of (path.startsWith('/') ? path : `${cwd}/${path}`).split('/'))
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  return `/${parts.join('/')}`;
}
export const dirname = (path: string): string => normalizePath(`${path}/..`);
export const basename = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function index(volume: string): Promise<Index> {
  let loaded = indexes.get(volume);
  if (!loaded) {
    loaded = locate()
      .then(() => idbGet<[string, Meta][]>(indexKey(volume), fileStore))
      .then((entries) => {
        const map: Index = new Map(entries ?? []);
        map.set('/', map.get('/') ?? { t: 'd', s: 0, m: clock.now() });
        return map;
      });
    indexes.set(volume, loaded);
    loaded.catch(() => indexes.delete(volume));
  }
  return loaded;
}

async function saveIndex(volume: string): Promise<void> {
  clearTimeout(pendingIndexWrites.get(volume));
  pendingIndexWrites.delete(volume);
  const entries = [...(await index(volume))];
  if (released) return;
  try {
    await idbSet(indexKey(volume), entries, fileStore);
    saveWorked(`disk "${volume}"`);
  } catch (error) {
    if (!pendingIndexWrites.has(volume))
      pendingIndexWrites.set(
        volume,
        setTimeout(() => void saveIndex(volume), 5 * SECOND)
      );
    saveFailed(`disk "${volume}"`, error);
  }
}

/** How often a file has changed since the page was loaded. */
let changes = 0;

function touched(volume: string, paths: string[]): void {
  changes++;
  if (!pendingIndexWrites.has(volume))
    pendingIndexWrites.set(
      volume,
      setTimeout(() => void saveIndex(volume), 150)
    );
  for (const watcher of [...(watchers.get(volume) ?? [])]) watcher(paths);
}

/** A single value of more than about 100 MB does not get into the database. A Blob does, whatever its size. */
const LARGE = 64e6;
const pack = (data: string | Uint8Array): string | Uint8Array | Blob =>
  data.length > LARGE ? new Blob([data as BlobPart], { type: typeof data === 'string' ? 'text' : '' }) : data;
async function load(key: string): Promise<string | Uint8Array | undefined> {
  const data = await idbGet<string | Uint8Array | Blob>(key, fileStore);
  if (!(data instanceof Blob)) return data;
  return data.type === 'text' ? data.text() : new Uint8Array(await data.arrayBuffer());
}

const enoent = (path: string): Error => new Error(`ENOENT: no such file or directory, '${path}'`);

function ensureDirs(map: Index, path: string): void {
  let dir = dirname(path);
  while (dir !== '/' && !map.has(dir)) {
    map.set(dir, { t: 'd', s: 0, m: clock.now() });
    dir = dirname(dir);
  }
}

const inside = (dir: string, path: string): boolean =>
  dir === '/' || path === dir || path.startsWith(`${dir}/`);

export const vfs = {
  async read(volume: string, path: string): Promise<Uint8Array> {
    const full = normalizePath(path);
    const meta = (await index(volume)).get(full);
    if (!meta) throw enoent(full);
    if (meta.t === 'd') throw new Error(`EISDIR: illegal operation on a directory, read '${full}'`);
    const data = await load(contentKey(volume, full));
    return typeof data === 'string' ? encoder.encode(data) : (data ?? new Uint8Array());
  },
  async readText(volume: string, path: string): Promise<string> {
    const full = normalizePath(path);
    const meta = (await index(volume)).get(full);
    if (!meta) throw enoent(full);
    if (meta.t === 'd') throw new Error(`EISDIR: illegal operation on a directory, read '${full}'`);
    const data = await load(contentKey(volume, full));
    return typeof data === 'string' ? data : decoder.decode(data);
  },
  async write(volume: string, path: string, data: string | Uint8Array): Promise<void> {
    const full = normalizePath(path);
    const map = await index(volume);
    if (map.get(full)?.t === 'd') throw new Error(`EISDIR: illegal operation on a directory, open '${full}'`);
    await idbSet(contentKey(volume, full), pack(data), writable());
    ensureDirs(map, full);
    map.set(full, {
      t: 'f',
      s: typeof data === 'string' ? encoder.encode(data).length : data.length,
      m: clock.now()
    });
    touched(volume, [full]);
  },
  async append(volume: string, path: string, text: string): Promise<void> {
    const before = (await vfs.exists(volume, path)) ? await vfs.readText(volume, path) : '';
    await vfs.write(volume, path, before + text);
  },
  async exists(volume: string, path: string): Promise<boolean> {
    return (await index(volume)).has(normalizePath(path));
  },
  async stat(volume: string, path: string): Promise<VStat | null> {
    const full = normalizePath(path);
    const meta = (await index(volume)).get(full);
    return meta
      ? {
          path: full,
          name: basename(full),
          type: meta.t === 'f' ? 'file' : 'dir',
          size: meta.s,
          mtime: meta.m
        }
      : null;
  },
  /** Direct children, directories first. */
  async list(volume: string, dir = '/'): Promise<VStat[]> {
    const full = normalizePath(dir);
    const map = await index(volume);
    if (!map.has(full)) throw enoent(full);
    const out: VStat[] = [];
    for (const [path, meta] of map)
      if (path !== '/' && path !== full && dirname(path) === full)
        out.push({
          path,
          name: basename(path),
          type: meta.t === 'f' ? 'file' : 'dir',
          size: meta.s,
          mtime: meta.m
        });
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
  },
  /** Everything below a directory, recursively, files and dirs. */
  async tree(volume: string, dir = '/'): Promise<VStat[]> {
    const full = normalizePath(dir);
    return [...(await index(volume))]
      .filter(([path]) => path !== '/' && path !== full && inside(full, path))
      .map(([path, meta]) => ({
        path,
        name: basename(path),
        type: meta.t === 'f' ? ('file' as const) : ('dir' as const),
        size: meta.s,
        mtime: meta.m
      }))
      .sort((a, b) => a.path.localeCompare(b.path));
  },
  async mkdir(volume: string, path: string): Promise<void> {
    const full = normalizePath(path);
    const map = await index(volume);
    if (map.get(full)?.t === 'f') throw new Error(`EEXIST: file already exists, mkdir '${full}'`);
    ensureDirs(map, full);
    map.set(full, { t: 'd', s: 0, m: clock.now() });
    touched(volume, [full]);
  },
  async rm(volume: string, path: string): Promise<void> {
    const full = normalizePath(path);
    const map = await index(volume);
    if (!map.has(full)) throw enoent(full);
    const doomed = [...map.keys()].filter((p) => p !== '/' && inside(full, p));
    for (const p of doomed) {
      if (map.get(p)?.t === 'f') await idbDel(contentKey(volume, p), writable());
      map.delete(p);
    }
    touched(volume, doomed);
  },
  async copy(fromVolume: string, from: string, toVolume: string, to: string): Promise<void> {
    const source = await vfs.stat(fromVolume, from);
    if (!source) throw enoent(normalizePath(from));
    if (source.type === 'file') return vfs.write(toVolume, to, await vfs.raw(fromVolume, from));
    await vfs.mkdir(toVolume, to);
    for (const entry of await vfs.tree(fromVolume, from)) {
      const target = normalizePath(
        `${to}/${entry.path.slice(source.path === '/' ? 1 : source.path.length + 1)}`
      );
      if (entry.type === 'dir') await vfs.mkdir(toVolume, target);
      else await vfs.write(toVolume, target, await vfs.raw(fromVolume, entry.path));
    }
  },
  async move(volume: string, from: string, to: string): Promise<void> {
    await vfs.copy(volume, from, volume, to);
    await vfs.rm(volume, from);
  },
  /** Stored representation (string or bytes), without transcoding. */
  async raw(volume: string, path: string): Promise<string | Uint8Array> {
    const full = normalizePath(path);
    await locate();
    const data = await load(contentKey(volume, full));
    if (data === undefined) throw enoent(full);
    return data;
  },
  async usage(volume: string): Promise<number> {
    let total = 0;
    for (const meta of (await index(volume)).values()) total += meta.s;
    return total;
  },
  async removeVolume(volume: string): Promise<void> {
    const map = await index(volume);
    for (const [path, meta] of map) if (meta.t === 'f') await idbDel(contentKey(volume, path), writable());
    clearTimeout(pendingIndexWrites.get(volume));
    pendingIndexWrites.delete(volume);
    await idbDel(indexKey(volume), writable());
    indexes.delete(volume);
    saveWorked(`disk "${volume}"`);
  },
  /** Names of every disk in the world. */
  async volumes(): Promise<string[]> {
    await locate();
    const start = indexKey('');
    const stored = (await idbKeys<string>(fileStore)).filter((key) => key.startsWith(start));
    return [
      ...new Set([...stored.map((key) => key.slice(start.length)), ...pendingIndexWrites.keys()])
    ].sort();
  },
  watch(volume: string, listener: (paths: string[]) => void): Unsubscribe {
    const set = watchers.get(volume) ?? new Set();
    watchers.set(volume, set);
    set.add(listener);
    return () => void set.delete(listener);
  },
  flush: async (): Promise<void> => void (await Promise.all([...pendingIndexWrites.keys()].map(saveIndex))),
  changes: (): number => changes,
  /** The set of disks in use, see `prepare`. */
  async inUse(): Promise<string> {
    await locate();
    return disks.replace(/\/$/, '');
  },
  /** Another tab runs the world now: nothing in this one may write any more. */
  release(): void {
    released = true;
  },
  /**
   * Writes a complete second set of disks beside the current one and returns its id. Nothing uses it before
   * `slices.replaceAll(state, id)` has saved whose files they are and `adopt(id)` has switched to them.
   */
  async prepare(
    content: {
      folders: Record<string, string[]>;
      files: { volume: string; path: string; data: Uint8Array }[];
    },
    onProgress?: (done: number) => void
  ): Promise<string> {
    const id = newId('disks');
    const maps = new Map<string, Index>();
    const mapOf = (volume: string): Index => {
      const map = maps.get(volume) ?? new Map([['/', { t: 'd' as const, s: 0, m: clock.now() }]]);
      maps.set(volume, map);
      return map;
    };
    try {
      for (const [volume, paths] of Object.entries(content.folders)) {
        const map = mapOf(volume);
        for (const path of paths.map((p) => normalizePath(p))) {
          ensureDirs(map, path);
          map.set(path, { t: 'd', s: 0, m: clock.now() });
        }
      }
      for (const [i, { volume, path, data }] of content.files.entries()) {
        onProgress?.(i);
        const full = normalizePath(path);
        await idbSet(contentKey(volume, full, setOf(id)), pack(data), writable());
        const map = mapOf(volume);
        ensureDirs(map, full);
        map.set(full, { t: 'f', s: data.length, m: clock.now() });
      }
      for (const [volume, map] of maps) await idbSet(indexKey(volume, setOf(id)), [...map], writable());
    } catch (error) {
      await vfs.sweep().catch(() => undefined);
      throw error;
    }
    return id;
  },
  /** From now on the disks are the ones `prepare` wrote. */
  adopt(id: string): void {
    for (const timer of pendingIndexWrites.values()) clearTimeout(timer);
    pendingIndexWrites.clear();
    indexes.clear();
    disks = setOf(id);
    located = Promise.resolve();
  },
  /** Deletes the disks nobody uses: of the world before an import, or of an import that was cut off. */
  async sweep(): Promise<void> {
    await locate();
    const start = [contentKey('', '').slice(0, -1), indexKey('')];
    const stale = (await idbKeys<string>(fileStore)).filter((key) => !start.some((s) => key.startsWith(s)));
    if (stale.length) await idbDelMany(stale, writable());
  },
  eraseAll: async (): Promise<void> => {
    for (const timer of pendingIndexWrites.values()) clearTimeout(timer);
    pendingIndexWrites.clear();
    indexes.clear();
    await idbClear(fileStore);
  }
};

/** Live directory listing; undefined while loading, null when the directory does not exist. */
export function useDir(volume: string, dir: string): VStat[] | null | undefined {
  const [entries, setEntries] = useState<VStat[] | null>();
  useEffect(() => {
    let alive = true;
    const load = (): void =>
      void vfs.list(volume, dir).then(
        (list) => alive && setEntries(list),
        () => alive && setEntries(null)
      );
    load();
    const stop = vfs.watch(volume, load);
    return () => {
      alive = false;
      stop();
    };
  }, [volume, dir]);
  return entries;
}

/** Live text file; undefined while loading, null when missing. */
export function useTextFile(volume: string, path: string): string | null | undefined {
  const [text, setText] = useState<string | null>();
  useEffect(() => {
    let alive = true;
    const load = (): void =>
      void vfs.readText(volume, path).then(
        (value) => alive && setText(value),
        () => alive && setText(null)
      );
    load();
    const stop = vfs.watch(volume, (paths) => paths.includes(normalizePath(path)) && load());
    return () => {
      alive = false;
      stop();
    };
  }, [volume, path]);
  return text;
}
