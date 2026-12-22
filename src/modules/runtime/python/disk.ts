import { vfs } from '@/kernel/vfs';
import { attrsOf, dropAttrs, setAttr } from '../shell/host/state';
import type { Host } from '../shell/host/host';
import type { Unsubscribe } from '@/contracts/common';
import type { FileEntry } from './protocol';

/** Sent with the first message; bigger files are handed over as blobs, which are read when a program opens them. */
const INLINE_BYTES = 256e3;
/** Files beyond this are fetched from storage only when a program opens them. */
const LARGE_BYTES = 24e6;
const PREFETCH_BYTES = 300e6;
/** Many small files nobody imports from Python. */
const SELDOM = /\/(\.git\/objects|node_modules|\.next)\//;

/** Keeps the files of one machine and the file system of one interpreter the same. */
export class Disk {
  private readonly own = new Set<string>();
  private changed = new Map<string, { at: string; volume: string; path: string }>();
  private timer?: ReturnType<typeof setTimeout>;
  private work: Promise<void> = Promise.resolve();
  private readonly stops: Unsubscribe[];

  constructor(
    private readonly host: Host,
    private readonly send: (entries: FileEntry[]) => void
  ) {
    this.stops = this.mounts().map(({ at, volume }) =>
      vfs.watch(volume, (paths) => {
        for (const path of paths) {
          if (this.own.has(`${volume}:${path}`)) continue;
          const full = join(at, path);
          if (!this.isShadowed(at, full)) this.changed.set(full, { at, volume, path });
        }
        if (this.changed.size) this.timer ??= setTimeout(() => void this.sendChanges(), 40);
      })
    );
  }

  /** A notebook shows one volume at two places; the second becomes a link. */
  private mounts(): { at: string; volume: string }[] {
    const { mounts } = this.host.fs;
    const main = mounts.find((m) => m.at === '/content');
    return main ? mounts.filter((m) => m.at !== '/workspace') : mounts;
  }
  private isShadowed(at: string, full: string): boolean {
    return (
      at === '/' &&
      this.host.fs.mounts.some((m) => m.at !== '/' && (full === m.at || full.startsWith(`${m.at}/`)))
    );
  }

  async snapshot(): Promise<FileEntry[]> {
    const entries: FileEntry[] = [];
    let budget = PREFETCH_BYTES;
    for (const { at, volume } of this.mounts()) {
      if (at !== '/') entries.push({ path: at, type: 'dir' });
      const tree = (await vfs.tree(volume)).filter((s) => !this.isShadowed(at, join(at, s.path)));
      for (let i = 0; i < tree.length; i += 64)
        entries.push(
          ...(await Promise.all(
            tree.slice(i, i + 64).map((stat) => {
              const path = join(at, stat.path);
              const eager = stat.size < LARGE_BYTES && budget > 0 && !SELDOM.test(path);
              if (eager) budget -= stat.size;
              return this.entry(volume, stat.path, path, eager);
            })
          ))
        );
    }
    if (this.host.kind === 'notebook') entries.push({ path: '/workspace', type: 'link', target: '/content' });
    return entries;
  }

  private async entry(volume: string, inner: string, path: string, eager = true): Promise<FileEntry> {
    const stat = await vfs.stat(volume, inner);
    if (!stat) return { path, type: 'gone' };
    if (stat.type === 'dir') return { path, type: 'dir' };
    const link = attrsOf(volume)[inner]?.link;
    if (link !== undefined) return { path, type: 'link', target: link };
    const { size, mtime } = stat;
    if (!eager) return { path, type: 'file', size, mtime };
    const data = await vfs.read(volume, inner).catch(() => null);
    if (!data) return { path, type: 'gone' };
    return size > INLINE_BYTES
      ? { path, type: 'file', size, mtime, blob: new Blob([data as Uint8Array<ArrayBuffer>]) }
      : { path, type: 'file', size, mtime, data };
  }

  /** Something else on the machine wrote: the shell, an editor, an upload, another interpreter. */
  private async sendChanges(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const changes = [...this.changed];
    this.changed = new Map();
    if (!changes.length) return;
    this.send(await Promise.all(changes.map(([full, { volume, path }]) => this.entry(volume, path, full))));
  }

  /** Writes what a program changed. Order is kept; `settled` waits for all of it. */
  store(entries: FileEntry[]): void {
    this.work = this.work.then(async () => {
      for (const entry of entries)
        try {
          await this.storeOne(entry);
        } catch (error) {
          console.warn(`Python: ${entry.path} was not saved`, error);
        }
    });
  }
  private async storeOne({ path: full, type, data, blob, target }: FileEntry): Promise<void> {
    const { volume, path } = this.host.fs.locate(full);
    const key = `${volume}:${path}`;
    this.own.add(key);
    try {
      if (type === 'gone') {
        dropAttrs(volume, path);
        if (path !== '/' && (await vfs.exists(volume, path))) await vfs.rm(volume, path);
      } else if (type === 'dir') {
        if (!(await vfs.exists(volume, path))) await vfs.mkdir(volume, path);
      } else if (type === 'link') {
        await vfs.write(volume, path, target ?? '');
        setAttr(volume, path, { link: target });
      } else {
        const attr = attrsOf(volume)[path];
        if (attr?.size !== undefined || attr?.link !== undefined)
          setAttr(volume, path, { size: undefined, link: undefined });
        await vfs.write(volume, path, data ?? new Uint8Array(await (blob ?? new Blob()).arrayBuffer()));
      }
    } finally {
      this.own.delete(key);
    }
  }

  /** Both sides have everything the other one knew when this was called. */
  async settled(): Promise<void> {
    await this.work;
    await this.sendChanges();
  }

  close(): void {
    clearTimeout(this.timer);
    this.stops.forEach((stop) => stop());
  }
}

const join = (at: string, path: string): string => (at === '/' ? path : path === '/' ? at : at + path);
