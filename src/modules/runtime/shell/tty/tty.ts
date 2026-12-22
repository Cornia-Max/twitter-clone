import { Reader, toText, visible } from '../host/streams';
import { SIGNALS } from '../host/errors';
import { charWidth } from './width';
import type { Job } from '../host/job';
import type { Chunk, Writer } from '../host/streams';

/** Raw keyboard input for a full-screen or line-editing program. */
export class RawInput {
  private queue: string[] = [];
  private wake?: () => void;
  closed = false;
  constructor(
    private readonly tty: Tty,
    readonly job: Job | null
  ) {}
  push(data: string): void {
    this.queue.push(data);
    this.wake?.();
  }
  /** Next burst of input; '' when `timeoutMs` passes first; null once closed. */
  async read(timeoutMs?: number): Promise<string | null> {
    let expired = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (timeoutMs !== undefined && !this.queue.length)
      timer = setTimeout(() => {
        expired = true;
        this.wake?.();
      }, timeoutMs);
    try {
      while (!this.queue.length && !expired && !this.closed) {
        const next = new Promise<void>((resolve) => (this.wake = resolve));
        await (this.job ? this.job.race(next) : next);
      }
    } finally {
      clearTimeout(timer);
    }
    if (this.job) await this.job.pass();
    if (this.queue.length) return this.queue.splice(0).join('');
    return this.closed ? null : '';
  }
  /** Wakes a pending read with nothing (after a resize). */
  poke(): void {
    this.queue.push('');
    this.wake?.();
  }
  close(): void {
    this.closed = true;
    this.wake?.();
    this.tty.release(this);
  }
}

/** A terminal line: cooked input with echo, signals from Ctrl keys, raw mode for editors, and a size. */
export class Tty implements Writer {
  isTty = true;
  private owner: Job | null = null;
  onForeground?: () => void;
  private raws: RawInput[] = [];
  private line = '';
  private ready: string[] = [];
  /** Keys nobody has read yet, as typed: a line editor that takes over gets them all, arrows included. */
  private typed = '';
  private ended = false;
  private wake?: () => void;
  private echo = true;
  private resizeListeners = new Set<() => void>();
  readonly startedAt = Date.now();
  /** Column where the next character lands; tells the prompt whether output ended mid-line. */
  column = 0;

  constructor(
    readonly name: string,
    public cols: number,
    public rows: number,
    private readonly sink: (data: string) => void
  ) {}

  /** Job that owns the keyboard. */
  get foreground(): Job | null {
    return this.owner;
  }
  set foreground(job: Job | null) {
    this.owner = job;
    this.onForeground?.();
  }

  write(data: Chunk): void {
    const text = visible(toText(data));
    if (!text) return;
    const last = text.lastIndexOf('\n');
    const tail = text.slice(Math.max(last, text.lastIndexOf('\r')) + 1).replace(/\x1b\[[\d;?]*[A-Za-z]/g, '');
    this.column = (last >= 0 || text.includes('\r') ? 0 : this.column) + tail.length;
    this.show(text.replace(/\r?\n/g, '\r\n'));
  }
  drain(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  close(): void {}

  /** Milliseconds everything takes to appear: the way to the machine this window is logged into, and back. */
  lag = 0;
  private onTheWay: { due: number; text: string }[] = [];
  private arriving?: ReturnType<typeof setTimeout>;
  private alternate = false;

  private show(text: string): void {
    const enter = text.lastIndexOf('\x1b[?1049h');
    const leave = text.lastIndexOf('\x1b[?1049l');
    if (enter !== leave) this.alternate = enter > leave;
    if (!this.lag && !this.onTheWay.length) return this.sink(text);
    this.onTheWay.push({ due: performance.now() + this.lag, text });
    this.arriving ??= setTimeout(this.arrive, this.lag);
  }
  private readonly arrive = (): void => {
    const now = performance.now() + 1;
    let text = '';
    while (this.onTheWay.length && this.onTheWay[0].due <= now) text += this.onTheWay.shift()?.text ?? '';
    if (text) this.sink(text);
    const [next] = this.onTheWay;
    this.arriving = next && setTimeout(this.arrive, Math.max(0, next.due - now));
  };

  /** Leaves whatever a program that was cut off had switched on: full screen, hidden cursor, mouse, colours. */
  recover(): void {
    this.show(
      `${this.alternate ? '\x1b[?1049l' : ''}\x1b[?25h\x1b[?1000l\x1b[?1002l\x1b[?1006l\x1b[?2004l\x1b[0m`
    );
  }

  /** Sees every key before anybody else; returns what is left for the program. */
  intercept?: (data: string) => string;

  resize(cols: number, rows: number): void {
    if (cols === this.cols && rows === this.rows) return;
    this.cols = Math.max(2, cols);
    this.rows = Math.max(2, rows);
    for (const listener of [...this.resizeListeners]) listener();
  }
  onResize(listener: () => void): () => void {
    this.resizeListeners.add(listener);
    return () => void this.resizeListeners.delete(listener);
  }

  /** Takes over the keyboard until closed. */
  raw(job: Job | null = this.foreground): RawInput {
    const input = new RawInput(this, job);
    if (this.typed) input.push(this.typed);
    this.forget();
    this.raws.push(input);
    return input;
  }
  private forget(): void {
    this.typed = '';
    this.ready = [];
    this.line = '';
    this.ended = false;
  }
  release(input: RawInput): void {
    this.raws = this.raws.filter((r) => r !== input);
  }

  /** The program that currently reads raw keys; one belonging to a suspended job does not count. */
  private get activeRaw(): RawInput | undefined {
    return this.raws.findLast((r) => !r.job || (r.job.state === 'running' && !r.job.signal.aborted));
  }

  input(typed: string): void {
    const data = this.intercept ? this.intercept(typed) : typed;
    if (!data) return;
    const raw = this.activeRaw;
    if (raw) return raw.push(data);
    this.typed += data;
    let text = data.replace(/\x1b\[20[01]~/g, '');
    // Arrow keys and the like are echoed as ^[[A by a real tty; nobody wants them in their input.

    text = text.replace(/\x1b(?:\[[0-9;]*[A-Za-z~]|O[A-Z])/g, '');
    // Runs of ordinary text go in at once: somebody pastes a file of a megabyte into `cat > file`.
    const echoed: string[] = [];
    let from = 0;
    for (const { index } of text.matchAll(/[\x00-\x08\n-\x1f\x7f]/g)) {
      if (index > from) {
        this.line += text.slice(from, index);
        if (this.echo) echoed.push(text.slice(from, index));
      }
      from = index + 1;
      const ch = text[index];
      if (ch === '\r' || ch === '\n') {
        if (this.echo) echoed.push('\n');
        this.ready.push(`${this.line}\n`);
        this.line = '';
        continue;
      }
      if (echoed.length) this.write(echoed.splice(0).join(''));
      this.cooked(ch);
    }
    if (from < text.length) {
      this.line += text.slice(from);
      if (this.echo) echoed.push(text.slice(from));
    }
    if (echoed.length) this.write(echoed.join(''));
    if (this.ready.length) this.wake?.();
  }

  private cooked(ch: string): void {
    const show = (s: string): void => {
      if (this.echo) this.write(s);
    };
    switch (ch) {
      case '\x03':
        show('^C');
        this.forget();
        this.write('\n');
        this.foreground?.kill(SIGNALS.INT);
        return;
      case '\x1c':
        show('^\\');
        this.forget();
        this.foreground?.kill(SIGNALS.QUIT);
        return;
      case '\x1a':
        show('^Z');
        this.forget();
        this.foreground?.stop();
        return;
      case '\x04':
        if (this.line) this.ready.push(this.line);
        else this.ended = true;
        this.line = '';
        this.wake?.();
        return;
      case '\x7f':
      case '\b': {
        const last = [...this.line].at(-1);
        if (!last) return;
        this.line = this.line.slice(0, -last.length);
        show('\b \b'.repeat(charWidth(last)));
        return;
      }
      case '\x15':
        show('\b \b'.repeat([...this.line].length));
        this.line = '';
        return;
    }
  }

  /** A finished line including its newline, or null after Ctrl-D. */
  async readLine(job: Job | null, options: { secret?: boolean } = {}): Promise<string | null> {
    this.echo = !options.secret;
    try {
      while (!this.ready.length) {
        if (this.ended) {
          this.ended = false;
          this.typed = this.typed.replace(/^[^\x04]*\x04/, '');
          return null;
        }
        const next = new Promise<void>((resolve) => (this.wake = resolve));
        await (job ? job.race(next) : next);
      }
      const line = this.ready.shift() as string;
      this.typed = this.typed.replace(line.endsWith('\n') ? /^[^\r\n]*[\r\n]/ : /^[^\x04]*\x04/, '');
      return line;
    } finally {
      if (options.secret) this.write('\n');
      this.echo = true;
    }
  }
}

export class TtyReader extends Reader {
  isTty = true;
  constructor(
    private readonly tty: Tty,
    private readonly job: Job
  ) {
    super();
  }
  protected pull(): Promise<string | null> {
    return this.tty.readLine(this.job);
  }
}
