import { Killed, SIGNALS } from './errors';
import type { ProcessEntry } from './host';

/** A process group: what Ctrl-C, Ctrl-Z, `kill` and `fg` act on. */
export class Job {
  state: 'running' | 'stopped' | 'done' = 'running';
  /** Number in `jobs`, once it has one. */
  number?: number;
  pgid = 0;
  exitCode = 0;
  killedBy?: number;
  disowned = false;
  /** Somebody typed it at a prompt; it is not part of a script. */
  typed = false;
  /** nohup: a closed terminal does not matter. */
  ignoresHangup = false;
  readonly controller = new AbortController();
  /** Resolves when it ends, however it ends. */
  readonly finished: Promise<number>;
  private finish!: (code: number) => void;
  private handlers = new Map<number, ((alone: boolean) => void)[]>();
  private gate?: { promise: Promise<void>; open: () => void };
  private watchers = new Set<() => void>();
  private pendingOutput: (() => void)[] = [];
  /** Rejects when killed, for racing. */
  readonly killed: Promise<never>;
  /** What waits for something and has to hear when it is killed. */
  private readonly racers = new Set<(reason: unknown) => void>();
  /** Programs that run for this one: it cannot end or stop without them. */
  private readonly nested = new Set<Job>();
  /** Background jobs of a script. They are in its process group, but Ctrl-C does not reach them. */
  readonly followers = new Set<Job>();
  /** Signal that a nested program deals with itself, so this job waits to see how it ends. */
  passedOn = 0;
  /** Milliseconds it spent waiting for time to pass or for an answer, together with the programs in it. */
  idle = 0;
  /** nohup, env and the like: the program they start takes over this process. */
  successor?: ProcessEntry;

  constructor(
    public command: string,
    readonly parent?: Job
  ) {
    this.finished = new Promise((resolve) => (this.finish = resolve));
    this.killed = new Promise((_, reject) =>
      this.controller.signal.addEventListener('abort', () => {
        const reason = this.controller.signal.reason as Error;
        reject(reason);
        for (const racer of [...this.racers]) racer(reason);
        for (const job of [...this.nested]) job.kill(this.killedBy ?? SIGNALS.TERM);
      })
    );
    this.killed.catch(() => undefined);
    parent?.nested.add(this);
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
    // Not Promise.race with one promise for all: a script that waits a million times would never forget any of them.
    const { signal } = this.controller;
    if (signal.aborted) {
      promise.catch(() => undefined);
      return Promise.reject(signal.reason as Error);
    }
    return new Promise((resolve, reject) => {
      this.racers.add(reject);
      promise.then(
        (value) => {
          this.racers.delete(reject);
          resolve(value);
        },
        (error: unknown) => {
          this.racers.delete(reject);
          reject(error as Error);
        }
      );
    });
  }

  /** Waits for something that is not computed here: the network, a person, another program. */
  async wait<T>(promise: Promise<T>): Promise<T> {
    const started = performance.now();
    try {
      return await this.race(promise);
    } finally {
      this.waited(performance.now() - started);
    }
  }

  private waited(ms: number): void {
    this.idle += ms;
    this.parent?.waited(ms);
  }

  async sleep(ms: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await this.wait(new Promise<void>((resolve) => (timer = setTimeout(resolve, ms))));
    } finally {
      clearTimeout(timer);
    }
    await this.pass();
  }

  /** A program that cleans up on Ctrl-C itself (ping, servers). Returns the way to stop listening. */
  trap(signal: number, handler: (alone: boolean) => void): () => void {
    const list = this.handlers.get(signal) ?? [];
    this.handlers.set(signal, [...list, handler]);
    return () =>
      this.handlers.set(
        signal,
        (this.handlers.get(signal) ?? []).filter((h) => h !== handler)
      );
  }

  /** Whether it, or a program it waits for, catches this signal. */
  private catches(signal: number): boolean {
    return !!this.handlers.get(signal)?.length || [...this.nested].some((job) => job.catches(signal));
  }

  /** `alone`: sent to one process by its number, not to all of the group as the terminal does it. */
  kill(signal: number, alone = false): void {
    if (this.state === 'done' || signal === 0) return;
    if (signal === SIGNALS.HUP) for (const job of [...this.followers]) job.kill(signal);
    if (signal === SIGNALS.STOP || signal === SIGNALS.TSTP) return this.stop();
    if (signal === SIGNALS.CONT) return this.resume();
    if (signal === SIGNALS.CHLD || signal === SIGNALS.WINCH) return;
    if (signal === SIGNALS.HUP && this.ignoresHangup) return;
    const handler = signal === SIGNALS.KILL ? undefined : this.handlers.get(signal)?.at(-1);
    if (handler) return handler(alone);
    if (signal !== SIGNALS.KILL && [...this.nested].some((job) => job.catches(signal))) {
      // The terminal sends it to the whole group. Who does not catch it waits for the one that does.
      this.passedOn = signal;
      for (const job of [...this.nested]) job.kill(signal);
      return;
    }
    this.killedBy = signal;
    this.controller.abort(new Killed(signal));
    this.resume();
  }

  stop(): void {
    if (this.state !== 'running') return;
    for (const job of this.nested) job.stop();
    this.state = 'stopped';
    let open!: () => void;
    this.gate = { promise: new Promise((resolve) => (open = resolve)), open };
    this.changed();
  }
  resume(): void {
    if (this.state !== 'stopped') return;
    for (const job of this.nested) job.resume();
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
    this.parent?.nested.delete(this);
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
