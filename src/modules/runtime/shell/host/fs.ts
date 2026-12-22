import { clock } from '@/kernel/clock';
import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { attrsOf, dropAttrs, setAttr } from './state';
import { FsError } from './errors';
import { readFifo, writeFifo } from './fifo';
import { concat, Endless, Reader, toBytes, toText } from './streams';
import type { Ms } from '@/contracts/common';
import type { FileAttr } from './state';
import type { Chunk, Writer } from './streams';

export { basename, dirname, normalizePath };

export interface Stat {
  path: string;
  name: string;
  type: 'file' | 'dir' | 'link' | 'char' | 'block' | 'fifo';
  size: number;
  /** Bytes really stored; differs from `size` for model weights. */
  stored: number;
  mtime: Ms;
  mode: number;
  owner: string;
  group: string;
  link?: string;
  /** 'major, minor' of a device. */
  device?: string;
}

export interface Mount {
  at: string;
  volume: string;
  /** Directory of the volume that shows here (mount --bind). */
  root?: string;
  readOnly?: boolean;
}

/** Files the system makes up on the fly: /proc, /dev, /usr/bin. */
export interface SyntheticFile {
  type: 'file' | 'dir' | 'char' | 'block' | 'link';
  mode?: number;
  content?: () => Chunk;
  /** Shown by ls when the content is only a stand-in (binaries). */
  size?: number;
  link?: string;
  device?: string;
  /** Devices swallow writes. */
  sink?: boolean;
  /** Settings of the kernel under /proc/sys and /sys. Throws an FsError for a value it does not take. */
  write?: (text: string) => void;
}

/** One machine's directory tree: volumes mounted into a container disk, plus synthetic system files. */
export class Fs {
  constructor(
    mounts: Mount[],
    private readonly synthetic: { get(path: string): SyntheticFile | undefined; list(dir: string): string[] },
    private readonly options: {
      /** Whom a path belongs to when nobody changed that. */
      owner: (path: string) => string;
      bootedAt: () => Ms;
      /** Size a file claims to have (weights recorded by the ML engine). */
      nominal?: (volume: string, path: string) => number | undefined;
      /** Bytes left on the disk that holds a path. */
      free?: (path: string) => Promise<number>;
    }
  ) {
    this.fixed = mounts;
    this.setMounts([]);
  }
  /** Pipes that have a name for a while: /dev/fd/63 of <(...) */
  readonly streams = new Map<string, Reader | Writer>();
  private readonly fixed: Mount[];
  mounts: Mount[] = [];
  /** Volumes mounted while the machine runs, on top of its own. The last one at a place hides the earlier ones. */
  setMounts(extra: Mount[]): void {
    const all = [...this.fixed, ...extra].filter(
      (m, i, list) => !list.slice(i + 1).some((o) => o.at === m.at)
    );
    this.mounts = all.sort((a, b) => b.at.length - a.at.length);
  }

  /** Which volume holds a path (no symlink resolution). */
  locate(path: string): { volume: string; path: string; mount: Mount } {
    for (const mount of this.mounts)
      if (mount.at === '/' || path === mount.at || path.startsWith(`${mount.at}/`)) {
        const inner = mount.at === '/' ? path : path.slice(mount.at.length) || '/';
        return {
          volume: mount.volume,
          path: mount.root ? `${mount.root}${inner === '/' ? '' : inner}` : inner,
          mount
        };
      }
    throw new FsError('ENOENT', path);
  }

  private linkAt(path: string): string | undefined {
    const { volume, path: inner } = this.locate(path);
    return attrsOf(volume)[inner]?.link ?? this.synthetic.get(path)?.link;
  }

  /** Follows symbolic links in every component; `last` decides whether the final one is followed too. */
  real(path: string, last = true): string {
    let hops = 0;
    const walk = (full: string, followLast: boolean): string => {
      const parts = normalizePath(full).split('/').filter(Boolean);
      let at = '';
      for (const [i, part] of parts.entries()) {
        const next = `${at}/${part}`;
        const link = i < parts.length - 1 || followLast ? this.linkAt(next) : undefined;
        if (link === undefined) at = next;
        else {
          if (++hops > 20) throw new FsError('ELOOP', path);
          at = walk(normalizePath(link, at || '/'), true);
        }
      }
      return at || '/';
    };
    return walk(path, last);
  }

  private isMountPoint(path: string): boolean {
    return this.mounts.some(
      (m) => m.at === path || (m.at !== '/' && m.at.startsWith(path === '/' ? '/' : `${path}/`))
    );
  }

  async stat(path: string, options: { follow?: boolean } = {}): Promise<Stat | null> {
    if (this.streams.has(path))
      return {
        path,
        name: basename(path),
        type: 'char',
        size: 0,
        stored: 0,
        mtime: clock.now(),
        mode: 0o600,
        owner: 'root',
        group: 'root'
      };
    const real = this.real(path, options.follow ?? true);
    const { volume, path: inner } = this.locate(real);
    const attr = attrsOf(volume)[inner];
    const found = await vfs.stat(volume, inner);
    if (found && !(inner === '/' && real !== '/')) {
      const { type, size, mtime } = found;
      const owner = attr?.owner ?? this.ownerNear(volume, inner) ?? this.options.owner(real);
      return {
        path: real,
        name: basename(real),
        type: attr?.link !== undefined ? 'link' : (attr?.node ?? type),
        size: type === 'dir' ? 4096 : (attr?.size ?? this.options.nominal?.(volume, inner) ?? size),
        stored: size,
        mtime: attr?.time?.base === mtime ? attr.time.at : mtime,
        mode: attr?.link !== undefined ? 0o777 : (attr?.mode ?? defaultMode(real, type)),
        owner,
        group: attr?.group ?? owner,
        link: attr?.link,
        device: attr?.device
      };
    }
    const made = this.synthetic.get(real);
    if (!made && !this.isMountPoint(real)) return null;
    const type = made?.type ?? 'dir';
    // Files of /proc and /sys say they are empty, as on Linux.
    const text =
      type === 'file' && made?.size === undefined && !/^\/(proc|sys)\//.test(real)
        ? made?.content?.()
        : undefined;
    const owner = attr?.owner ?? (made ? 'root' : this.options.owner(real));
    const length = typeof text === 'string' ? new TextEncoder().encode(text).length : (text?.length ?? 0);
    return {
      path: real,
      name: basename(real),
      type,
      size: type === 'dir' ? 4096 : (made?.size ?? made?.link?.length ?? length),
      stored: 0,
      mtime: found?.mtime ?? this.options.bootedAt(),
      mode: attr?.mode ?? made?.mode ?? (type === 'link' ? 0o777 : 0o755),
      owner,
      group: attr?.group ?? owner,
      link: made?.link,
      device: made?.device
    };
  }

  /**
   * Whom somebody gave the directory it is in to. Python, uploads and git write without saying who they are, and what they
   * leave in a directory of the player's has to be the player's.
   */
  private ownerNear(volume: string, inner: string): string | undefined {
    const attrs = attrsOf(volume);
    for (let dir = dirname(inner); ; dir = dirname(dir)) {
      if (attrs[dir]?.owner) return attrs[dir].owner;
      if (dir === '/') return undefined;
    }
  }

  async exists(path: string): Promise<boolean> {
    return (await this.stat(path)) !== null;
  }
  async isDir(path: string): Promise<boolean> {
    return (await this.stat(path))?.type === 'dir';
  }

  /** Children sorted by name, links not followed. */
  async list(path: string): Promise<Stat[]> {
    const real = this.real(path);
    const self = await this.stat(real);
    if (!self) throw new FsError('ENOENT', path);
    if (self.type !== 'dir') throw new FsError('ENOTDIR', path);
    const { volume, path: inner } = this.locate(real);
    const prefix = real === '/' ? '/' : `${real}/`;
    const names = new Set(this.synthetic.list(real));
    if (await vfs.exists(volume, inner))
      for (const { name } of await vfs.list(volume, inner)) names.add(name);
    for (const { at } of this.mounts)
      if (at !== '/' && at.startsWith(prefix)) names.add(at.slice(prefix.length).split('/')[0]);
    const entries = await Promise.all([...names].map((name) => this.stat(prefix + name, { follow: false })));
    return entries.filter((e) => e !== null).sort((a, b) => compareNames(a.name, b.name));
  }

  /** Depth-first walk below a directory. */
  async *walk(path: string, maxDepth = Infinity, depth = 1): AsyncGenerator<{ stat: Stat; depth: number }> {
    if (depth > maxDepth) return;
    for (const stat of await this.list(path)) {
      yield { stat, depth };
      if (stat.type === 'dir') yield* this.walk(stat.path, maxDepth, depth + 1);
    }
  }

  async read(path: string): Promise<Uint8Array> {
    const stream = this.streams.get(path);
    if (stream instanceof Reader) return stream.bytes();
    const real = this.real(path);
    const stat = await this.stat(real);
    if (!stat) throw new FsError('ENOENT', path);
    if (stat.type === 'dir') throw new FsError('EISDIR', path);
    if (stat.type === 'fifo') return readFifo(this.base, real).bytes();
    const { volume, path: inner } = this.locate(real);
    if (await vfs.exists(volume, inner)) return vfs.read(volume, inner);
    return toBytes(this.synthetic.get(real)?.content?.() ?? '');
  }
  async readText(path: string): Promise<string> {
    return new TextDecoder().decode(await this.read(path));
  }

  /** The place a new file would go; checks the parent directory like open(2). */
  private async target(path: string): Promise<{ volume: string; path: string; real: string }> {
    if (path.endsWith('/') && !(await this.isDir(path))) throw new FsError('EISDIR', path);
    const real = this.real(path);
    const existing = await this.stat(real);
    if (existing?.type === 'dir') throw new FsError('EISDIR', path);
    const parent = await this.stat(dirname(real));
    if (!parent) throw new FsError('ENOENT', path);
    if (parent.type !== 'dir') throw new FsError('ENOTDIR', path);
    if (/^\/(proc|sys)(\/|$)/.test(real)) throw new FsError(existing ? 'EACCES' : 'ENOENT', path);
    const place = this.locate(real);
    if (place.mount.readOnly) throw new FsError('EROFS', path);
    return { ...place, real };
  }

  /** What was free per mount when it was last counted, less what was written since. */
  private readonly room = new Map<string, { bytes: number; until: number }>();

  /** Takes room for `bytes` more in the file at a real path, or fails like a full disk. */
  private async claim(path: string, bytes: number): Promise<void> {
    if (!this.options.free || bytes <= 0) return;
    const { at } = this.locate(path).mount;
    let room = this.room.get(at);
    if (!room || room.until < performance.now() || bytes > room.bytes) {
      room = { bytes: await this.options.free(path), until: performance.now() + 20_000 };
      this.room.set(at, room);
    }
    if (bytes > room.bytes) throw new FsError('ENOSPC', path);
    room.bytes -= bytes;
  }

  /** Reads a device that has no end. */
  endless(path: string): Endless | null {
    const real = this.real(path);
    const make = this.synthetic.get(real)?.content;
    return make && /^\/dev\/(zero|u?random)$/.test(real) ? new Endless(() => toBytes(make())) : null;
  }
  isSink(path: string): boolean {
    return !!this.synthetic.get(this.real(path))?.sink;
  }

  /** Hands a value to the kernel when the path is one of its settings. */
  private setting(path: string, data: Chunk): boolean {
    const made = this.synthetic.get(this.real(path));
    if (!made?.write) return false;
    const text = toText(data);
    if (text) made.write(text);
    return true;
  }

  /** Hands data to a pipe that has a name. */
  private async pour(path: string, data: Chunk): Promise<boolean> {
    const stream = this.streams.get(path);
    if (!stream || !('write' in stream)) return false;
    stream.write(data);
    await stream.drain();
    return true;
  }
  /** The same for one that mkfifo made. */
  private async pipeThrough(path: string, data: Chunk): Promise<boolean> {
    const { volume, path: inner } = this.locate(this.real(path));
    if (attrsOf(volume)[inner]?.node !== 'fifo') return false;
    const pipe = writeFifo(this.base, this.real(path));
    pipe.write(data);
    await pipe.drain();
    await pipe.close();
    return true;
  }
  /** These files without the limits of the user who looks at them (see access.ts). */
  readonly base: Fs = this;
  /** Whether the user may read, write or enter it. Root may, if it is there. */
  may(path: string, want: 'r' | 'w' | 'x'): Promise<boolean> {
    return this.stat(path).then(
      (stat) => !!stat && (want !== 'x' || stat.type === 'dir' || !!(stat.mode & 0o111)),
      () => false
    );
  }

  /** Changes to one file wait for each other: to append is to read and then to write, and many jobs share a log. */
  private inTurn<T>(path: string, change: () => Promise<T>): Promise<T> {
    const { volume, path: inner } = this.locate(this.real(path));
    const key = `${volume}:${inner}`;
    const done = (changing.get(key) ?? Promise.resolve()).then(change);
    const settled = done.then(
      () => undefined,
      () => undefined
    );
    changing.set(key, settled);
    void settled.then(() => changing.get(key) === settled && changing.delete(key));
    return done;
  }

  async write(path: string, data: Chunk): Promise<void> {
    if (this.streams.size && (await this.pour(path, data))) return;
    if (await this.pipeThrough(path, data)) return;
    return this.inTurn(path, () => this.replace(path, data));
  }
  /** What `>> file` does first: a file that is there stays as it is, whoever made it a moment ago. */
  async create(path: string): Promise<void> {
    return this.inTurn(path, async () => {
      if (!(await this.exists(path))) await this.replace(path, '');
    });
  }
  private async replace(path: string, data: Chunk): Promise<void> {
    if (this.isSink(path) || this.setting(path, data)) return;
    const { volume, path: inner, real } = await this.target(path);
    const attr = attrsOf(volume)[inner];
    await this.claim(real, toBytes(data).length - (attr?.size ?? (await vfs.stat(volume, inner))?.size ?? 0));
    if (attr?.size !== undefined) setAttr(volume, inner, { size: undefined });
    await vfs.write(volume, inner, data);
  }

  /** Writes a file of a program's own, creating the directories it goes in. */
  async save(path: string, data: Chunk): Promise<void> {
    await this.mkdir(dirname(path), { parents: true });
    await this.write(path, data);
  }

  async append(path: string, data: Chunk): Promise<void> {
    if (this.streams.size && (await this.pour(path, data))) return;
    if (await this.pipeThrough(path, data)) return;
    return this.inTurn(path, () => this.extend(path, data));
  }
  private async extend(path: string, data: Chunk): Promise<void> {
    if (this.isSink(path) || this.setting(path, data)) return;
    const { volume, path: inner, real } = await this.target(path);
    await this.claim(real, toBytes(data).length);
    if (!(await vfs.exists(volume, inner))) return vfs.write(volume, inner, data);
    const before = await vfs.raw(volume, inner);
    await vfs.write(
      volume,
      inner,
      typeof before === 'string' && typeof data === 'string'
        ? before + data
        : concat([toBytes(before), toBytes(data)])
    );
  }

  async mkdir(path: string, options: { parents?: boolean } = {}): Promise<void> {
    const real = this.real(path);
    const existing = await this.stat(real);
    if (existing) {
      if (options.parents && existing.type === 'dir') return;
      throw new FsError('EEXIST', path);
    }
    const parent = await this.stat(dirname(real));
    if (!parent) {
      if (!options.parents) throw new FsError('ENOENT', path);
      await this.mkdir(dirname(real), options);
    } else if (parent.type !== 'dir') throw new FsError('ENOTDIR', path);
    const { volume, path: inner } = this.locate(real);
    if (/^\/(proc|sys)(\/|$)/.test(real)) throw new FsError('ENOENT', path);
    await vfs.mkdir(volume, inner);
  }

  /** Removes a file, link or whole directory. */
  async rm(path: string): Promise<void> {
    const real = this.real(path, false);
    const stat = await this.stat(real, { follow: false });
    if (!stat) throw new FsError('ENOENT', path);
    if (this.mounts.some((m) => m.at === real)) throw new FsError('EBUSY', path);
    const { volume, path: inner } = this.locate(real);
    if (!(await vfs.exists(volume, inner)))
      throw new FsError(/^\/(proc|sys)/.test(real) ? 'EPERM' : 'EBUSY', path);
    // What still waits to be written to it must not bring it back.
    await changing.get(`${volume}:${inner}`);
    await vfs.rm(volume, inner);
    dropAttrs(volume, inner);
  }

  async copyFile(from: string, to: string, options: { preserve?: boolean } = {}): Promise<void> {
    const source = await this.stat(from);
    if (!source) throw new FsError('ENOENT', from);
    const src = this.locate(source.path);
    const data = (await vfs.exists(src.volume, src.path))
      ? await vfs.raw(src.volume, src.path)
      : await this.read(from);
    await this.write(to, data);
    await this.carry(source, to, options.preserve);
  }

  /** Mode, nominal size and optionally the time follow a file to its copy. */
  private async carry(source: Stat, to: string, preserve = false): Promise<void> {
    const real = this.real(to);
    const { volume, path } = this.locate(real);
    const made = await vfs.stat(volume, path);
    if (!made) return;
    if (source.mode !== defaultMode(real, 'file')) setAttr(volume, path, { mode: source.mode });
    if (source.size !== source.stored) setAttr(volume, path, { size: source.size });
    if (preserve) setAttr(volume, path, { time: { at: source.mtime, base: made.mtime } });
    if (preserve && source.owner !== this.options.owner(real))
      setAttr(volume, path, { owner: source.owner, group: source.group });
  }

  async rename(from: string, to: string): Promise<void> {
    const realFrom = this.real(from, false);
    const source = await this.stat(realFrom, { follow: false });
    if (!source) throw new FsError('ENOENT', from);
    const realTo = this.real(to, false);
    if (realFrom === realTo) return;
    if (this.mounts.some((m) => m.at === realFrom)) throw new FsError('EBUSY', from);
    const moveOne = async (stat: Stat, target: string): Promise<void> => {
      if (stat.type === 'link') return this.symlink(stat.link ?? '', target);
      if (stat.type === 'dir') return this.mkdir(target, { parents: true });
      await this.copyFile(stat.path, target, { preserve: true });
    };
    await moveOne(source, realTo);
    if (source.type === 'dir')
      for await (const { stat } of this.walk(realFrom))
        await moveOne(stat, realTo + stat.path.slice(realFrom.length));
    await this.rm(realFrom);
  }

  async chmod(path: string, mode: number): Promise<void> {
    const real = this.real(path);
    const { volume, path: inner } = this.locate(real);
    if (!(await vfs.exists(volume, inner)))
      throw new FsError((await this.exists(real)) ? 'EPERM' : 'ENOENT', path);
    setAttr(volume, inner, { mode });
  }

  /** What chown, setfacl and chattr note down about a file. False when there is no such file on a disk. */
  async note(path: string, patch: Partial<FileAttr>, follow = true): Promise<boolean> {
    const { volume, path: inner } = this.locate(this.real(path, follow));
    if (!(await vfs.exists(volume, inner))) return false;
    setAttr(volume, inner, patch);
    return true;
  }
  noted(path: string): FileAttr {
    const { volume, path: inner } = this.locate(this.real(path));
    return attrsOf(volume)[inner] ?? {};
  }

  async utimes(path: string, at: Ms): Promise<void> {
    const { volume, path: inner } = this.locate(this.real(path));
    const stat = await vfs.stat(volume, inner);
    if (stat) setAttr(volume, inner, { time: { at, base: stat.mtime } });
  }

  async setNominalSize(path: string, size: number): Promise<void> {
    const real = this.real(path);
    const { volume, path: inner } = this.locate(real);
    await this.claim(real, size - ((await this.stat(real))?.size ?? 0));
    setAttr(volume, inner, { size });
  }

  async symlink(target: string, path: string): Promise<void> {
    const real = this.real(path, false);
    if (await this.stat(real, { follow: false })) throw new FsError('EEXIST', path);
    if (!(await this.isDir(dirname(real)))) throw new FsError('ENOENT', path);
    const { volume, path: inner } = this.locate(real);
    await vfs.write(volume, inner, target);
    setAttr(volume, inner, { link: target });
  }

  /** Nominal bytes used below a path. */
  async usage(path: string): Promise<number> {
    const stat = await this.stat(path, { follow: false });
    if (!stat) return 0;
    if (stat.type !== 'dir') return stat.size;
    let total = 0;
    for await (const { stat: entry } of this.walk(path)) if (entry.type === 'file') total += entry.size;
    return total;
  }

  watch(path: string, listener: () => void): () => void {
    const { volume, path: inner } = this.locate(this.real(path));
    return vfs.watch(volume, (paths) => paths.includes(inner) && listener());
  }

  /** Changes to files of the main disk whose path matches. */
  watchTree(pattern: RegExp, listener: () => void): () => void {
    const { volume } = this.fixed.find((m) => m.at === '/') as Mount;
    return vfs.watch(volume, (paths) => paths.some((path) => pattern.test(path)) && listener());
  }

  now = (): Ms => clock.now();
}

/** The last change on its way to each file. */
const changing = new Map<string, Promise<unknown>>();

function defaultMode(path: string, type: 'file' | 'dir'): number {
  if (path === '/tmp' || path === '/var/tmp') return 0o1777;
  if (/\/\.ssh(\/(?!.*\.pub$|known_hosts).*)?$/.test(path)) return type === 'dir' ? 0o700 : 0o600;
  if (path === '/root') return 0o700;
  return type === 'dir' ? 0o755 : 0o644;
}

/** Like ls in en_US.UTF-8: case and leading punctuation hardly matter. */
export function compareNames(a: string, b: string): number {
  const key = (s: string): string => s.replace(/^[._]+/, '').toLowerCase();
  const [x, y] = [key(a), key(b)];
  return x < y ? -1 : x > y ? 1 : a < b ? -1 : 1;
}
