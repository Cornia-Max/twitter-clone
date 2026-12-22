import { useEffect, useState } from 'react';
import {
  createStore,
  clear as idbClear,
  del as idbDel,
  get as idbGet,
  keys as idbKeys,
  set as idbSet
} from 'idb-keyval';
import { clock } from './clock';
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

let db: UseStore | undefined;
const store = (): UseStore => (db ??= createStore('mirrorworld-fs', 'files'));
const indexes = new Map<string, Promise<Index>>();
const watchers = new Map<string, Set<(paths: string[]) => void>>();
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const pendingIndexWrites = new Map<string, ReturnType<typeof setTimeout>>();
let released = false;

/** Every change goes through here: a tab that gave the world away must not touch the disks of the one running it. */
const writable = (): UseStore => {
  if (released) throw new Error('EROFS: read-only file system, the world runs in another tab');
  return store();
};

const contentKey = (volume: string, path: string): string => `f:${volume}:${path}`;
const indexKey = (volume: string): string => `i:${volume}`;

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
    loaded = idbGet<[string, Meta][]>(indexKey(volume), store()).then((entries) => {
      const map: Index = new Map(entries ?? []);
      map.set('/', map.get('/') ?? { t: 'd', s: 0, m: clock.now() });
      return map;
    });
    indexes.set(volume, loaded);
  }
  return loaded;
}

async function saveIndex(volume: string): Promise<void> {
  clearTimeout(pendingIndexWrites.get(volume));
  pendingIndexWrites.delete(volume);
  if (!released) await idbSet(indexKey(volume), [...(await index(volume))], store());
}

function touched(volume: string, paths: string[]): void {
  if (!pendingIndexWrites.has(volume))
    pendingIndexWrites.set(
      volume,
      setTimeout(() => void saveIndex(volume), 150)
    );
  for (const watcher of [...(watchers.get(volume) ?? [])]) watcher(paths);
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
    const data = await idbGet<string | Uint8Array>(contentKey(volume, full), store());
    return typeof data === 'string' ? encoder.encode(data) : (data ?? new Uint8Array());
  },
  async readText(volume: string, path: string): Promise<string> {
    const full = normalizePath(path);
    const meta = (await index(volume)).get(full);
    if (!meta) throw enoent(full);
    if (meta.t === 'd') throw new Error(`EISDIR: illegal operation on a directory, read '${full}'`);
    const data = await idbGet<string | Uint8Array>(contentKey(volume, full), store());
    return typeof data === 'string' ? data : decoder.decode(data);
  },
  async write(volume: string, path: string, data: string | Uint8Array): Promise<void> {
    const full = normalizePath(path);
    const map = await index(volume);
    if (map.get(full)?.t === 'd') throw new Error(`EISDIR: illegal operation on a directory, open '${full}'`);
    await idbSet(contentKey(volume, full), data, writable());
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
    const data = await idbGet<string | Uint8Array>(contentKey(volume, full), store());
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
  },
  /** Names of every disk in the world. */
  async volumes(): Promise<string[]> {
    const stored = (await idbKeys<string>(store())).filter((key) => key.startsWith('i:'));
    return [...new Set([...stored.map((key) => key.slice(2)), ...pendingIndexWrites.keys()])].sort();
  },
  watch(volume: string, listener: (paths: string[]) => void): Unsubscribe {
    const set = watchers.get(volume) ?? new Set();
    watchers.set(volume, set);
    set.add(listener);
    return () => void set.delete(listener);
  },
  flush: async (): Promise<void> => void (await Promise.all([...pendingIndexWrites.keys()].map(saveIndex))),
  /** Another tab runs the world now: nothing in this one may write any more. */
  release(): void {
    released = true;
  },
  eraseAll: async (): Promise<void> => {
    for (const timer of pendingIndexWrites.values()) clearTimeout(timer);
    pendingIndexWrites.clear();
    indexes.clear();
    await idbClear(store());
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
