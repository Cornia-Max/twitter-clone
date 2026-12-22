/** Byte streams between programs. Chunks stay strings while they can; binary data travels as bytes. */
export type Chunk = string | Uint8Array;

const encoder = new TextEncoder();
export const toBytes = (chunk: Chunk): Uint8Array =>
  typeof chunk === 'string' ? encoder.encode(chunk) : chunk;
export const toText = (chunk: Chunk): string =>
  typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);

export function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** The reader went away (`yes | head`): the writer dies with 141 like it would from SIGPIPE. */
export class BrokenPipe extends Error {}

export interface Writer {
  write(data: Chunk): void;
  /** Resolves when the other side has caught up. Await it in long loops. */
  drain(): Promise<void>;
  close(): void | Promise<void>;
  isTty: boolean;
  /** The file it goes to. */
  readonly file?: string;
}

export abstract class Reader {
  isTty = false;
  private left = '';
  private decoder = new TextDecoder();

  /** Next chunk, or null at the end. */
  protected abstract pull(): Promise<Chunk | null>;
  /** Programs that stop early (`head`) let the writer know. */
  cancel(): void {}

  async read(): Promise<Chunk | null> {
    if (this.left) {
      const chunk = this.left;
      this.left = '';
      return chunk;
    }
    return this.pull();
  }

  async bytes(): Promise<Uint8Array> {
    const chunks: Uint8Array[] = [];
    for (let chunk = await this.read(); chunk !== null; chunk = await this.read())
      chunks.push(toBytes(chunk));
    return concat(chunks);
  }

  async text(): Promise<string> {
    let out = '';
    for (let chunk = await this.read(); chunk !== null; chunk = await this.read())
      out += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true });
    return out;
  }

  /** One line without its newline; the rest stays for whoever reads next. null at the end. */
  async readLine(): Promise<string | null> {
    let line = '';
    for (;;) {
      const chunk = await this.read();
      if (chunk === null) return line || null;
      const text = typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true });
      const end = text.indexOf('\n');
      if (end >= 0) {
        this.left = text.slice(end + 1);
        return line + text.slice(0, end);
      }
      line += text;
    }
  }

  async *lines(): AsyncGenerator<string> {
    let buffer = '';
    for (;;) {
      const chunk = await this.read();
      if (chunk === null) break;
      buffer += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk, { stream: true });
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      yield* parts;
    }
    if (buffer) yield buffer;
  }
}

export class TextReader extends Reader {
  private chunk: Chunk | null;
  constructor(content: Chunk) {
    super();
    this.chunk = content.length ? content : null;
  }
  protected pull(): Promise<Chunk | null> {
    const chunk = this.chunk;
    this.chunk = null;
    return Promise.resolve(chunk);
  }
}

const HIGH_WATER = 64 * 1024;

/** An anonymous pipe. */
export class Pipe extends Reader implements Writer {
  private queue: Chunk[] = [];
  private size = 0;
  private ended = false;
  private broken = false;
  private wakeReader?: () => void;
  private wakeWriters: (() => void)[] = [];

  write(data: Chunk): void {
    if (this.broken) throw new BrokenPipe();
    if (!data.length) return;
    this.queue.push(data);
    this.size += data.length;
    this.wakeReader?.();
  }
  async drain(): Promise<void> {
    if (this.broken) throw new BrokenPipe();
    while (this.size > HIGH_WATER && !this.broken) await new Promise<void>((r) => this.wakeWriters.push(r));
    if (this.broken) throw new BrokenPipe();
  }
  close(): void {
    this.ended = true;
    this.wakeReader?.();
  }
  cancel(): void {
    this.broken = true;
    this.queue = [];
    this.size = 0;
    this.release();
    this.wakeReader?.();
  }
  private release(): void {
    for (const wake of this.wakeWriters.splice(0)) wake();
  }
  protected async pull(): Promise<Chunk | null> {
    while (!this.queue.length) {
      if (this.ended || this.broken) return null;
      await new Promise<void>((resolve) => (this.wakeReader = resolve));
    }
    const chunk = this.queue.shift() as Chunk;
    this.size -= chunk.length;
    if (this.size <= HIGH_WATER) this.release();
    return chunk;
  }
}

/** Collects output: command substitution, tests. */
export class Capture implements Writer {
  isTty = false;
  private chunks: Chunk[] = [];
  write(data: Chunk): void {
    this.chunks.push(data);
  }
  drain = (): Promise<void> => Promise.resolve();
  close(): void {}
  get text(): string {
    return this.chunks.every((c) => typeof c === 'string') ? this.chunks.join('') : toText(this.bytes);
  }
  get bytes(): Uint8Array {
    return concat(this.chunks.map(toBytes));
  }
}

export class CallbackWriter implements Writer {
  private decoder = new TextDecoder();
  constructor(
    private readonly sink: (text: string) => void,
    readonly isTty = false
  ) {}
  write(data: Chunk): void {
    this.sink(typeof data === 'string' ? data : this.decoder.decode(data, { stream: true }));
  }
  drain = (): Promise<void> => Promise.resolve();
  close(): void {}
}

export const devNull: Writer = {
  isTty: false,
  write: () => undefined,
  drain: () => Promise.resolve(),
  close: () => undefined
};
