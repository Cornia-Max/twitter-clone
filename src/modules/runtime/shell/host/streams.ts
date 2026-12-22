/** Byte streams between programs. Chunks stay strings while they can; binary data travels as bytes. */
export type Chunk = string | Uint8Array;

const encoder = new TextEncoder();
const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
/** A byte that is no text travels in a string as a lone surrogate U+DC80 to U+DCFF, as Python does it. */
const LONE = /(?<![\ud800-\udbff])[\udc80-\udcff]/;
export const toBytes = (chunk: Chunk): Uint8Array => {
  if (typeof chunk !== 'string') return chunk;
  if (!LONE.test(chunk)) return encoder.encode(chunk);
  const out = new Uint8Array(chunk.length * 3);
  let at = 0;
  for (let i = 0; i < chunk.length; i++) {
    const code = chunk.charCodeAt(i);
    if (code < 0x80) out[at++] = code;
    else if (code >= 0xdc80 && code <= 0xdcff) out[at++] = code & 0xff;
    else {
      const pair = code >= 0xd800 && code < 0xdc00 && (chunk.charCodeAt(i + 1) & 0xfc00) === 0xdc00;
      at += encoder.encodeInto(pair ? chunk.slice(i, ++i + 1) : chunk[i], out.subarray(at)).written;
    }
  }
  return out.slice(0, at);
};
/** Length of the UTF-8 character that starts here, 0 when there is none. */
function characterAt(bytes: Uint8Array, at: number): number {
  const first = bytes[at];
  const size =
    first < 0x80 ? 1 : first < 0xc2 ? 0 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : first < 0xf5 ? 4 : 0;
  for (let i = 1; i < size; i++) if ((bytes[at + i] & 0xc0) !== 0x80) return 0;
  if (first === 0xe0 && bytes[at + 1] < 0xa0) return 0;
  if (first === 0xed && bytes[at + 1] > 0x9f) return 0;
  if (first === 0xf0 && bytes[at + 1] < 0x90) return 0;
  if (first === 0xf4 && bytes[at + 1] > 0x8f) return 0;
  return size;
}
/** Bytes as text from which `toBytes` makes the same bytes again, whatever they are. */
export const toText = (chunk: Chunk): string => {
  if (typeof chunk === 'string') return chunk;
  try {
    return strict.decode(chunk);
  } catch {
    const units = new Uint16Array(chunk.length);
    let size = 0;
    for (let i = 0; i < chunk.length;) {
      const length = characterAt(chunk, i);
      if (length < 2) units[size++] = length ? chunk[i] : 0xdc00 | chunk[i];
      else if (length === 2) units[size++] = ((chunk[i] & 0x1f) << 6) | (chunk[i + 1] & 0x3f);
      else if (length === 3)
        units[size++] = ((chunk[i] & 0x0f) << 12) | ((chunk[i + 1] & 0x3f) << 6) | (chunk[i + 2] & 0x3f);
      else {
        const point =
          (((chunk[i] & 0x07) << 18) |
            ((chunk[i + 1] & 0x3f) << 12) |
            ((chunk[i + 2] & 0x3f) << 6) |
            (chunk[i + 3] & 0x3f)) -
          0x10000;
        units[size++] = 0xd800 | (point >> 10);
        units[size++] = 0xdc00 | (point & 0x3ff);
      }
      i += length || 1;
    }
    let out = '';
    for (let i = 0; i < size; i += 8192)
      out += String.fromCharCode.apply(
        null,
        units.subarray(i, Math.min(size, i + 8192)) as unknown as number[]
      );
    return out;
  }
};
/** For people to look at: what is no text becomes the sign for it. */
export const visible = (text: string): string =>
  LONE.test(text) ? text.replace(new RegExp(LONE.source, 'g'), '\ufffd') : text;

/** Decodes piece after piece; a character cut in two by the pieces waits for its other half. */
class Decoder {
  private rest = new Uint8Array();
  decode(chunk: Uint8Array): string {
    const bytes = this.rest.length ? concat([this.rest, chunk]) : chunk;
    let end = bytes.length;
    for (let back = 1; back <= Math.min(3, bytes.length); back++) {
      const byte = bytes[bytes.length - back];
      if ((byte & 0xc0) === 0x80) continue;
      if (
        (byte >= 0xc2 && byte < 0xe0
          ? 2
          : byte >= 0xe0 && byte < 0xf0
            ? 3
            : byte >= 0xf0 && byte < 0xf5
              ? 4
              : 1) > back
      )
        end -= back;
      break;
    }
    this.rest = bytes.slice(end);
    return toText(end === bytes.length ? bytes : bytes.subarray(0, end));
  }
  /** What still waited when nothing more comes. */
  flush(): string {
    const { rest } = this;
    this.rest = new Uint8Array();
    return toText(rest);
  }
}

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
  private decoder = new Decoder();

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
      out += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk);
    return out + this.decoder.flush();
  }

  /** One line without its newline; the rest stays for whoever reads next. null at the end. */
  async readLine(): Promise<string | null> {
    let line = '';
    for (;;) {
      const chunk = await this.read();
      if (chunk === null) return line + this.decoder.flush() || null;
      const text = typeof chunk === 'string' ? chunk : this.decoder.decode(chunk);
      const end = text.indexOf('\n');
      if (end >= 0) {
        this.unread(text.slice(end + 1));
        return line + text.slice(0, end);
      }
      line += text;
    }
  }

  /** Text up to one of these characters, or `limit` characters. The rest stays for whoever reads next. */
  async readUntil(stop: string, limit = Infinity): Promise<{ text: string; ended: boolean }> {
    let out = '';
    for (;;) {
      const chunk = await this.read();
      if (chunk === null) return { text: out + this.decoder.flush(), ended: true };
      const text = typeof chunk === 'string' ? chunk : this.decoder.decode(chunk);
      const end = stop ? text.indexOf(stop) : -1;
      const room = limit - out.length;
      if (end >= 0 && end < room) {
        this.unread(text.slice(end + 1));
        return { text: out + text.slice(0, end), ended: false };
      }
      if (text.length >= room) {
        this.unread(text.slice(room));
        return { text: out + text.slice(0, room), ended: false };
      }
      out += text;
    }
  }
  /** Puts text back that was read too far. */
  unread(text: string): void {
    this.left = this.left ? text + this.left : text;
  }
  /** Something can be read without waiting. */
  get ready(): boolean {
    return this.left !== '';
  }

  async *lines(): AsyncGenerator<string> {
    let buffer = '';
    for (;;) {
      const chunk = await this.read();
      if (chunk === null) break;
      buffer += typeof chunk === 'string' ? chunk : this.decoder.decode(chunk);
      const parts = buffer.split('\n');
      buffer = parts.pop() ?? '';
      yield* parts;
    }
    buffer += this.decoder.flush();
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
  override get ready(): boolean {
    return true;
  }
}

/** /dev/zero and /dev/urandom: they never end, for programs that read piece by piece. */
export class Endless extends Reader {
  constructor(private readonly make: () => Uint8Array) {
    super();
  }
  protected pull(): Promise<Uint8Array> {
    return Promise.resolve(this.make());
  }
  /** Whoever wants all of it gets what fits. */
  override bytes(): Promise<Uint8Array> {
    return this.pull();
  }
  override async text(): Promise<string> {
    return toText(await this.pull());
  }
}

const HIGH_WATER = 64 * 1024;

/** An anonymous pipe. */
export class Pipe extends Reader implements Writer {
  private queue: Chunk[] = [];
  private size = 0;
  /** Everything ever written to it. */
  private total = 0;
  private ended = false;
  private broken = false;
  private wakeReaders: (() => void)[] = [];
  private wakeWriters: (() => void)[] = [];
  private holders = 0;
  private closed = false;

  write(data: Chunk): void {
    if (!data.length) return;
    if (this.broken) throw new BrokenPipe();
    this.queue.push(data);
    this.size += data.length;
    this.total += data.length;
    this.wake();
  }
  /** The writer is far ahead of the reader and should wait in `drain`. */
  get full(): boolean {
    return this.broken || this.size > HIGH_WATER;
  }
  override get ready(): boolean {
    return super.ready || this.queue.length > 0 || this.ended || this.broken;
  }
  /** Somebody else can write to it, too, so it stays open until they let go. */
  hold(): () => void {
    this.holders++;
    let held = true;
    return () => {
      if (held) this.holders--;
      held = false;
      if (this.closed) this.close();
    };
  }
  private wake(): void {
    for (const wake of this.wakeReaders.splice(0)) wake();
  }
  /** Little output fits into the pipe: whoever wrote it ends well, also when nobody read it. */
  async drain(): Promise<void> {
    while (this.size > HIGH_WATER && !this.broken) await new Promise<void>((r) => this.wakeWriters.push(r));
    if (this.broken && this.total > HIGH_WATER) throw new BrokenPipe();
  }
  close(): void {
    this.closed = true;
    if (this.holders > 0) return;
    this.ended = true;
    this.wake();
  }
  override cancel(): void {
    this.broken = true;
    this.queue = [];
    this.size = 0;
    this.release();
    this.wake();
  }
  private release(): void {
    for (const wake of this.wakeWriters.splice(0)) wake();
  }
  protected async pull(): Promise<Chunk | null> {
    while (!this.queue.length) {
      if (this.ended || this.broken) return null;
      await new Promise<void>((resolve) => this.wakeReaders.push(resolve));
    }
    // Everything that is there at once, as read(2) does: line after line would be slow with a hundred thousand of them.
    let n = 1;
    if (typeof this.queue[0] === 'string') while (typeof this.queue[n] === 'string') n++;
    const taken = this.queue.splice(0, n);
    const chunk = taken.length === 1 ? taken[0] : taken.join('');
    this.size -= chunk.length;
    if (this.size <= HIGH_WATER) this.release();
    return chunk;
  }
}

/** Collects output: command substitution, tests. */
export class Capture implements Writer {
  isTty = false;
  private chunks: Chunk[] = [];
  private readonly waiting: Promise<unknown>[] = [];
  /** A background job that still writes here: $(...) ends when nobody can write any more. */
  waitFor(writer: Promise<unknown>): void {
    this.waiting.push(writer);
  }
  async finished(): Promise<void> {
    while (this.waiting.length) await Promise.all(this.waiting.splice(0));
  }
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
    this.sink(typeof data === 'string' ? visible(data) : this.decoder.decode(data, { stream: true }));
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
