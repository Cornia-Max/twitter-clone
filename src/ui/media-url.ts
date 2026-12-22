import { useEffect, useState } from 'react';
import { vfs } from '@/kernel/vfs';
import { mimeOf } from './mime';
import type { Unsubscribe } from '@/contracts/common';

interface Entry {
  users: number;
  url: Promise<string | null>;
  drop: Unsubscribe;
  timer?: ReturnType<typeof setTimeout>;
}
const KEEP_MS = 20_000;
const cache = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();

/** 'vfs:phone:/Download/a.png' → its volume and path. */
export function parseVfsUrl(url: string): { volume: string; path: string } | null {
  const match = /^vfs:([^:]+):(\/.*)$/s.exec(url);
  return match && { volume: match[1], path: match[2] };
}
export const vfsUrl = (volume: string, path: string): string => `vfs:${volume}:${path}`;

async function load(volume: string, path: string): Promise<string | null> {
  try {
    const data = await vfs.read(volume, path);
    return URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeOf(path) }));
  } catch {
    return null;
  }
}

function open(key: string, volume: string, path: string): Entry {
  const entry: Entry = {
    users: 0,
    url: load(volume, path),
    drop: vfs.watch(volume, (paths) => {
      if (!paths.includes(path) || cache.get(key) !== entry) return;
      // The file changed: whoever shows it reloads, the old bytes stay alive until they have switched.
      close(key, entry, 2000);
      for (const notify of listeners.get(key) ?? []) notify();
    })
  };
  cache.set(key, entry);
  return entry;
}

function close(key: string, entry: Entry, afterMs = 0): void {
  entry.drop();
  if (cache.get(key) === entry) cache.delete(key);
  void entry.url.then((url) => url && setTimeout(() => URL.revokeObjectURL(url), afterMs));
}

function acquire(
  key: string,
  volume: string,
  path: string
): { url: Promise<string | null>; release: () => void } {
  const entry = cache.get(key) ?? open(key, volume, path);
  clearTimeout(entry.timer);
  entry.users++;
  return {
    url: entry.url,
    release: () => {
      entry.users--;
      if (!entry.users && cache.get(key) === entry)
        entry.timer = setTimeout(() => close(key, entry), KEEP_MS);
    }
  };
}

/**
 * Something an <img>/<video> can load. `vfs:` files become blob: URLs, shared between users and freed when nobody
 * shows them any more. Undefined while loading, null when the file does not exist.
 */
export function useMediaUrl(url: string | undefined): string | null | undefined {
  const file = url ? parseVfsUrl(url) : null;
  const [version, setVersion] = useState(0);
  const [resolved, setResolved] = useState<{ for: string; url: string | null }>();
  const key = file ? url : undefined;

  useEffect(() => {
    const target = key ? parseVfsUrl(key) : null;
    if (!key || !target) return;
    let alive = true;
    const { url: pending, release } = acquire(key, target.volume, target.path);
    void pending.then((value) => alive && setResolved({ for: key, url: value }));
    const reload = (): void => setVersion((v) => v + 1);
    const set = listeners.get(key) ?? new Set();
    listeners.set(key, set.add(reload));
    return () => {
      alive = false;
      set.delete(reload);
      if (!set.size) listeners.delete(key);
      release();
    };
  }, [key, version]);

  if (!url) return null;
  if (!file) return url.startsWith('vfs:') ? null : url;
  return resolved?.for === url ? resolved.url : undefined;
}
