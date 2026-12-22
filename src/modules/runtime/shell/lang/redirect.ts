import { normalizePath } from '@/kernel/vfs';
import { FsError, reason } from '../host/errors';
import { readFifo, writeFifo } from '../host/fifo';
import { concat, devNull, Pipe, Reader, TextReader, toBytes } from '../host/streams';
import type { Fs } from '../host/fs';
import type { Host } from '../host/host';
import type { Chunk, Writer } from '../host/streams';

/** Writes to a file as output arrives, in small batches so `tail -f` can follow. */
export class FileWriter implements Writer {
  isTty = false;
  /** Why the last lines are not in the file. */
  failure?: string;
  private ended = false;
  private holders = 0;
  private pending: Chunk[] = [];
  private size = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private last: Promise<void> = Promise.resolve();
  constructor(
    private readonly host: Host,
    readonly file: string
  ) {
    let mine = open.get(host);
    if (!mine) open.set(host, (mine = new Set()));
    mine.add(this);
  }
  write(data: Chunk): void {
    if (!data.length) return;
    this.pending.push(data);
    this.size += data.length;
    waiting.add(this);
    this.timer ??= setTimeout(() => void this.flush(), 120);
  }
  async drain(): Promise<void> {
    if (this.size > 4e6 || this.pending.length > 20_000) await this.flush();
  }
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    const chunks = this.pending.splice(0);
    this.size = 0;
    if (!chunks.length) return this.last;
    const text = chunks.every((c) => typeof c === 'string') ? chunks.join('') : null;
    const data = text !== null && !/[\udc80-\udcff]/.test(text) ? text : concat(chunks.map(toBytes));
    const done = this.last
      .then(() => this.host.fs.append(this.file, data))
      .catch((error: unknown) => void (this.failure ??= reason(error)));
    this.last = done;
    void done.then(() => {
      if (this.last === done && !this.pending.length) waiting.delete(this);
    });
    return done;
  }
  close(): Promise<void> {
    this.ended = true;
    return this.flush();
  }
  /** Somebody in the background has it open, too. */
  hold(): () => void {
    this.holders++;
    return () => void this.holders--;
  }
  /** Locks taken through this descriptor (flock) end when nobody has it open any more. */
  get closed(): boolean {
    return this.ended && this.holders <= 0;
  }
}

/** A file opened for reading. It can be locked like any other. */
export class FileReader extends TextReader {
  private ended = false;
  private holders = 0;
  constructor(
    content: Chunk,
    readonly file: string
  ) {
    super(content);
  }
  close(): void {
    this.ended = true;
  }
  hold(): () => void {
    this.holders++;
    return () => void this.holders--;
  }
  get closed(): boolean {
    return this.ended && this.holders <= 0;
  }
}
export const isFile = (fd: unknown): fd is FileWriter | FileReader =>
  fd instanceof FileWriter || fd instanceof FileReader;

/** Files that programs of a machine write to right now. */
const open = new WeakMap<Host, Set<FileWriter>>();
export function openFiles(host: Host): string[] {
  const mine = open.get(host) ?? new Set();
  for (const file of mine) if (file.closed) mine.delete(file);
  return [...new Set([...mine].map(({ file }) => file))].sort();
}

/** Files with lines that are still on their way to the disk. */
const waiting = new Set<FileWriter>();
/** Whoever looks at files next sees everything that was written before. */
export async function settleFiles(): Promise<void> {
  if (waiting.size) await Promise.all([...waiting].map((file) => file.flush()));
}

/** A descriptor that was closed with >&- : using it fails, and not using it is fine. */
export class ClosedFd extends Reader implements Writer {
  readonly closed = true;
  write(): void {
    throw new BadDescriptor();
  }
  drain = (): Promise<void> => Promise.resolve();
  close(): void {}
  protected pull(): Promise<null> {
    return Promise.reject(new BadDescriptor());
  }
}
export class BadDescriptor extends Error {
  constructor() {
    super('Bad file descriptor');
  }
}

/** <> on a file: reads what is there, writes at its end. */
class ReadWriteFile extends TextReader implements Writer {
  private readonly out: FileWriter;
  constructor(
    host: Host,
    readonly file: string,
    content: Chunk
  ) {
    super(content);
    this.out = new FileWriter(host, file);
  }
  write(data: Chunk): void {
    this.out.write(data);
  }
  drain(): Promise<void> {
    return this.out.drain();
  }
  close(): Promise<void> {
    return this.out.close();
  }
}

export type Fd = Reader | Writer;
export const isWriter = (fd: Fd | undefined): fd is Writer => !!fd && 'write' in fd;
export const isReader = (fd: Fd | undefined): fd is Reader => fd instanceof Reader;

/** Opens a file for reading, as `<` does. */
export async function openInput(fs: Fs, name: string, cwd: string): Promise<Reader> {
  const path = normalizePath(name, cwd);
  await settleFiles();
  const stat = await fs.stat(path);
  if (stat?.type === 'dir') throw new FsError('EISDIR', name);
  if (stat?.type === 'fifo') return readFifo(fs.base, stat.path);
  return fs.endless(path) ?? new FileReader(await fs.read(path), path);
}

export async function openOutput(
  host: Host,
  name: string,
  cwd: string,
  options: { append?: boolean; exclusive?: boolean } = {},
  fs: Fs = host.fs
): Promise<Writer> {
  if (!name) throw new FsError('ENOENT', name);
  const path = normalizePath(name, cwd);
  if (fs.isSink(path)) return devNull;
  const existing = await fs.stat(path);
  if (existing?.type === 'dir') throw new FsError('EISDIR', name);
  if (existing?.type === 'fifo') return writeFifo(fs.base, existing.path);
  if (existing && !(await fs.may(path, 'w'))) throw new FsError('EACCES', name);
  if (options.exclusive && existing) throw new Error(`${name}: cannot overwrite existing file`);
  await settleFiles();
  if (!options.append) await fs.write(name.endsWith('/') ? `${path}/` : path, '');
  else if (!existing) await fs.create(name.endsWith('/') ? `${path}/` : path);
  return new FileWriter(host, path);
}

export async function openBoth(host: Host, name: string, cwd: string, fs: Fs = host.fs): Promise<Fd> {
  const path = normalizePath(name, cwd);
  await settleFiles();
  const stat = await fs.stat(path);
  if (stat?.type === 'fifo')
    return Object.assign(readFifo(fs.base, stat.path), writeFifo(fs.base, stat.path));
  if (!stat) await fs.write(path, '');
  else if (!(await fs.may(path, 'w'))) throw new FsError('EACCES', name);
  return new ReadWriteFile(host, path, await fs.read(path));
}

export { Pipe };
