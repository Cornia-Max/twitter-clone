import { Killed, SIGNALS } from './errors';

/** A process group: what Ctrl-C, Ctrl-Z, `kill` and `fg` act on. */
export class Job {
  state: 'running' | 'stopped' | 'done' = 'running';
  /** Number in `jobs`, once it has one. */
  number?: number;
  pgid = 0;
  exitCode = 0;
  killedBy?: number;
  disowned = false;
  /** nohup: a closed terminal does not matter. */
  ignoresHangup = false;
  readonly controller = new AbortController();
  /** Resolves when it ends, however it ends. */
  readonly finished: Promise<number>;
  private finish!: (code: number) => void;
  private handlers = new Map<number, (() => void)[]>();
  private gate?: { promise: Promise<void>; open: () => void };
  private watchers = new Set<() => void>();
  private pendingOutput: (() => void)[] = [];
  /** Rejects when killed, for racing. */
  readonly killed: Promise<never>;

  constructor(
    public command: string,
    readonly parent?: Job
  ) {
    this.finished = new Promise((resolve) => (this.finish = resolve));
    this.killed = new Promise((_, reject) =>
      this.controller.signal.addEventListener('abort', () => reject(this.controller.signal.reason as Error))
    );
    this.killed.catch(() => undefined);
    parent?.controller.signal.addEventListener('abort', () => this.kill(parent.killedBy ?? SIGNALS.TERM));
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  check(): void {
    if (this.controller.signal.aborted) throw this.controller.signal.reason;
  }

  /** Waits while suspended by Ctrl-Z. */
  async pass(): Promise<void> {
    this.check();
    while (this.gate) await Promise.race([this.gate.promise, this.killed]);
  }

  race<T>(promise: Promise<T>): Promise<T> {
    return Promise.race([promise, this.killed]);
  }

  async sleep(ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await this.race(new Promise<void>((resolve) => (timer = setTimeout(resolve, ms))));
    } finally {
      clearTimeout(timer);
    }
    await this.pass();
  }

  /** A program that cleans up on Ctrl-C itself (ping, servers). Returns the way to stop listening. */
  trap(signal: number, handler: () => void): () => void {
    const list = this.handlers.get(signal) ?? [];
    this.handlers.set(signal, [...list, handler]);
    return () =>
      this.handlers.set(
        signal,
        (this.handlers.get(signal) ?? []).filter((h) => h !== handler)
      );
  }

  kill(signal: number): void {
    if (this.state === 'done' || signal === 0) return;
    if (signal === SIGNALS.STOP || signal === SIGNALS.TSTP) return this.stop();
    if (signal === SIGNALS.CONT) return this.resume();
    if (signal === SIGNALS.CHLD || signal === SIGNALS.WINCH) return;
    if (signal === SIGNALS.HUP && this.ignoresHangup) return;
    const handler = signal === SIGNALS.KILL ? undefined : this.handlers.get(signal)?.at(-1);
    if (handler) return handler();
    this.killedBy = signal;
    this.controller.abort(new Killed(signal));
    this.resume();
  }

  stop(): void {
    if (this.state !== 'running') return;
    this.state = 'stopped';
    let open!: () => void;
    this.gate = { promise: new Promise((resolve) => (open = resolve)), open };
    this.changed();
  }
  resume(): void {
    if (this.state !== 'stopped') return;
    this.state = 'running';
    this.gate?.open();
    this.gate = undefined;
    for (const write of this.pendingOutput.splice(0)) write();
    this.changed();
  }
  /** Output of a suspended job waits until it continues. */
  whenRunning(write: () => void): void {
    if (this.state === 'stopped') this.pendingOutput.push(write);
    else write();
  }

  done(code: number): void {
    if (this.state === 'done') return;
    this.exitCode = code;
    this.state = 'done';
    this.gate?.open();
    this.finish(code);
    this.changed();
  }

  onChange(listener: () => void): () => void {
    this.watchers.add(listener);
    return () => void this.watchers.delete(listener);
  }
  private changed(): void {
    for (const watcher of [...this.watchers]) watcher();
  }
}
