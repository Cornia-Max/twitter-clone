import { dirname, normalizePath, vfs } from '@/kernel/vfs';
import { DRIVE } from './store';
import type { Unsubscribe } from '@/contracts/common';

/**
 * Drive inside a runtime. A machine has one disk here, so the folder is kept equal to Drive in both directions: what a
 * program writes appears in Drive right away, and what changes in Drive appears in the folder.
 */
export interface Mount {
  volume: string;
  /** On that volume, '/drive/MyDrive'. */
  root: string;
  /** Resolves when everything that happened so far is on both sides. */
  settled: () => Promise<void>;
  stop: Unsubscribe;
}

interface Side {
  volume: string;
  toOther: (path: string) => string | null;
}

export async function mountDrive(volume: string, at: string): Promise<Mount> {
  const root = normalizePath(`${at}/MyDrive`);
  const drive: Side = { volume: DRIVE, toOther: (path) => (path === '/' ? root : `${root}${path}`) };
  const local: Side = {
    volume,
    toOther: (path) => (path === root ? '/' : path.startsWith(`${root}/`) ? path.slice(root.length) : null)
  };
  const other = (side: Side): Side => (side === drive ? local : drive);

  // Changes made here report back while they happen; they are not news.
  const mine = new Set<string>();
  const quietly = async (side: Side, path: string, change: () => Promise<void>): Promise<void> => {
    const keys = [path];
    for (let dir = dirname(path); dir !== '/'; dir = dirname(dir)) keys.push(dir);
    const names = keys.map((key) => `${side.volume}:${key}`);
    for (const name of names) mine.add(name);
    try {
      await change();
    } finally {
      for (const name of names) mine.delete(name);
    }
  };

  const bring = async (from: Side, path: string): Promise<void> => {
    const target = from.toOther(path);
    if (!target) return;
    const to = other(from);
    const [source, existing] = await Promise.all([vfs.stat(from.volume, path), vfs.stat(to.volume, target)]);
    if (!source) {
      if (existing && target !== '/' && target !== root)
        await quietly(to, target, () => vfs.rm(to.volume, target));
      return;
    }
    if (source.type === 'dir') {
      if (!existing) await quietly(to, target, () => vfs.mkdir(to.volume, target));
      return;
    }
    const data = await vfs.raw(from.volume, path);
    if (existing?.type === 'file' && existing.size === source.size) {
      const old = await vfs.raw(to.volume, target);
      if (old === data || (await sameBytes(from.volume, path, to.volume, target))) return;
    }
    await quietly(to, target, () => vfs.write(to.volume, target, data));
  };

  let queue: Promise<void> = Promise.resolve();
  const enqueue = (from: Side, paths: string[]): void => {
    const news = paths.filter((path) => !mine.has(`${from.volume}:${path}`) && from.toOther(path) !== null);
    if (!news.length) return;
    queue = queue.then(async () => {
      for (const path of news)
        await bring(from, path).catch((error) => console.warn('[colab] Drive sync', path, error));
    });
  };

  await quietly(local, root, () => vfs.mkdir(volume, root));
  const stops = [
    vfs.watch(DRIVE, (paths) => enqueue(drive, paths)),
    vfs.watch(volume, (paths) => enqueue(local, paths))
  ];
  enqueue(
    drive,
    (await vfs.tree(DRIVE, '/')).map(({ path }) => path)
  );
  await queue;
  return {
    volume,
    root,
    settled: async () => {
      let last;
      while (last !== queue) await (last = queue);
    },
    stop: () => stops.forEach((stop) => stop())
  };
}

async function sameBytes(volumeA: string, a: string, volumeB: string, b: string): Promise<boolean> {
  const [one, two] = await Promise.all([vfs.read(volumeA, a), vfs.read(volumeB, b)]);
  return one.length === two.length && one.every((byte, i) => byte === two[i]);
}
