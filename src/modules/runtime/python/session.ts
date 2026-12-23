import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { getHost } from '../shell/host/host';
import { release, take, warmUp } from './pool';
import type { WorkerLink } from './worker-link';
import type { Unsubscribe } from '@/contracts/common';
import type { PythonExecOptions, PythonResult, PythonSession, RuntimeService } from '@/contracts/runtime';

/** How long a program may ignore Ctrl-C inside one long computation before its process is ended. */
const PATIENCE_MS = 6000;
/** Whoever has not run anything after this time is a person in front of a cell. */
const NOTEBOOK_MS = 700;
const CLOSED: PythonResult = { ok: false, error: 'The Python session was closed.' };

export class Session implements PythonSession {
  readonly id = newId('pys');
  status: PythonSession['status'] = 'loading';
  progress = 'Starting Python';
  private readonly host;
  private link: Promise<WorkerLink | null>;
  private current: WorkerLink | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private pending = 0;
  private patience?: ReturnType<typeof setTimeout>;
  /** Cells that were waiting when the player interrupted do not run. */
  private generation = 0;
  /** Counts interpreters, so that one which arrives after a restart is given back. */
  private epoch = 0;
  private runsProgram = false;
  private used = false;

  constructor(private readonly options: Parameters<RuntimeService['openPython']>[0]) {
    const { machineId, volume } = options;
    const machine = machineId ? tryService('compute')?.machine(machineId) : undefined;
    this.host = getHost({ machineId, volume, user: machine?.ssh.user ?? 'root', host: machine?.name ?? '' });
    this.link = this.connect();
  }

  private connect(): Promise<WorkerLink | null> {
    this.show('loading', 'Starting Python');
    const epoch = ++this.epoch;
    const link = take(
      this.host,
      this.options.cwd,
      () => this.status !== 'dead' && this.epoch === epoch,
      this.options.venv,
      () => this.show('loading', 'Too many Pythons open: close one')
    ).then((taken) => {
      if (!taken) return null;
      if (this.status === 'dead' || this.epoch !== epoch) {
        release(taken);
        return null;
      }
      this.current = taken;
      taken.onProgress = () => this.show(this.status, taken.progress);
      taken.onDeath = (reason) => {
        release(taken);
        if (this.current !== taken) return;
        this.current = null;
        this.show('dead', reason);
      };
      this.show(this.pending ? 'busy' : 'idle', '');
      setTimeout(() => {
        // The first cell of a notebook should not have to wait.
        if (!this.options.terminal && !this.used && this.current === taken) void taken.ask('prepare');
        warmUp();
      }, NOTEBOOK_MS);
      return taken;
    });
    link.catch((error: unknown) => this.show('dead', error instanceof Error ? error.message : String(error)));
    return link;
  }

  private show(status: PythonSession['status'], progress: string): void {
    if (this.status === 'dead' && status !== 'loading') return;
    if (this.status === status && this.progress === progress) return;
    this.status = status;
    this.progress = progress;
    for (const listener of [...this.listeners]) listener();
  }

  exec(code: string, options: PythonExecOptions): Promise<PythonResult> {
    const { generation } = this;
    this.pending++;
    this.used = true;
    const result = this.queue.then(async () => {
      try {
        return await this.runNow(code, options, generation);
      } finally {
        this.pending--;
        if (this.status === 'busy' && !this.pending) this.show('idle', '');
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private async runNow(code: string, options: PythonExecOptions, generation: number): Promise<PythonResult> {
    const { onOutput, readLine, onCatch, ...request } = options;
    let link: WorkerLink | null;
    try {
      link = await this.link;
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    if (this.generation !== generation) return { ok: false, error: 'KeyboardInterrupt' };
    if (!link || this.status === 'dead') return CLOSED;
    this.show('busy', this.progress);
    this.runsProgram = !!request.fresh;
    const result = await link.run(
      { ...request, code, interactive: !!readLine },
      { onOutput, readLine, onCatch }
    );
    clearTimeout(this.patience);
    this.patience = undefined;
    return result;
  }

  async complete(code: string, cursor: number): ReturnType<PythonSession['complete']> {
    const none = { matches: [], start: cursor, end: cursor };
    // While a cell runs the interpreter cannot answer, and a list that comes much later is of no use.
    if (this.status !== 'idle') return none;
    const answer = await this.current?.ask('complete', code, cursor);
    return answer ? (JSON.parse(answer) as Awaited<ReturnType<PythonSession['complete']>>) : none;
  }
  async inspect(code: string, cursor: number): ReturnType<PythonSession['inspect']> {
    if (this.status !== 'idle') return null;
    const answer = await this.current?.ask('inspect', code, cursor);
    return answer ? (JSON.parse(answer) as Awaited<ReturnType<PythonSession['inspect']>>) : null;
  }

  interrupt(signal?: number): void {
    if (!this.pending) return;
    if (signal) return this.current?.interrupt(signal);
    this.generation++;
    const { current } = this;
    current?.interrupt();
    if (this.runsProgram && current)
      this.patience ??= setTimeout(() => {
        if (this.current === current && this.pending) current.close();
      }, PATIENCE_MS);
  }

  async restart(): Promise<void> {
    this.generation++;
    const { current } = this;
    this.current = null;
    if (current) {
      release(current);
      current.close();
    }
    this.status = 'loading';
    this.link = this.connect();
    await this.link;
  }

  dispose(): void {
    const { current } = this;
    this.current = null;
    this.show('dead', '');
    this.generation++;
    clearTimeout(this.patience);
    if (current) release(current, !this.pending);
    this.listeners.clear();
  }

  subscribe(listener: () => void): Unsubscribe {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
