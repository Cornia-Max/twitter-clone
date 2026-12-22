import { clock } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { currentAccount } from '@/world/accounts';
import { colab } from './store';
import { mountDrive } from './drive-mount';
import { BOOT, BOOT_FILE, INSPECT, INSPECT_FILE } from './google-colab';
import { reduceOutput } from './outputs';
import {
  attachMachine,
  deleteRuntime,
  fillSampleData,
  markActive,
  onRuntimeEnd,
  runtimeFor,
  runtimeTypeOf,
  startRuntime
} from './runtimes';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { Machine } from '@/contracts/compute';
import type { PythonSession } from '@/contracts/runtime';
import type { NotebookDocument } from './document';
import type { Mount } from './drive-mount';
import type { CellOutput } from './nbformat';
import type { RuntimeType, StartProblem } from './runtimes';
import type { Loss, Runtime } from './store';

export interface Variable {
  name: string;
  type: string;
  shape: string;
  value: string;
  /** Of a DataFrame. */
  columns: [string, string][] | null;
}

export interface Question {
  kind: 'mount' | 'secret' | 'upload';
  /** The name of the secret; whether one file is wanted. */
  detail: string;
  cellId: string | null;
  answer: (value: unknown) => void;
}

export interface KernelState {
  phase: 'off' | 'connecting' | 'on';
  /** 'Starting Python', 'Loading pandas'. */
  progress: string;
  busy: boolean;
  runtime: Runtime | null;
  running: string | null;
  /** Rises with every finished cell, for panels that show the namespace. */
  finished: number;
  question: Question | null;
  /** A dialog the player has to see. */
  problem:
    | { kind: 'start'; reason: StartProblem; want: RuntimeType }
    | { kind: 'lost'; reason: Loss; at: Ms }
    | null;
  /** Why the variables are gone although the machine is still there. */
  notice: 'reloaded' | 'crashed' | 'restarted' | null;
  executed: { cellId: string; source: string; at: Ms; count: number | null }[];
}

const OFF: KernelState = {
  phase: 'off',
  progress: '',
  busy: false,
  runtime: null,
  running: null,
  finished: 0,
  question: null,
  problem: null,
  notice: null,
  executed: []
};

/** The Python process of a notebook and the machine under it. One per open notebook, outside of React. */
export class Kernel {
  private state = OFF;
  private listeners = new Set<() => void>();
  private python: PythonSession | null = null;
  private stop: Unsubscribe | null = null;
  private starting: Promise<boolean> | null = null;
  private queue: string[] = [];
  private pumping = false;
  mount: Mount | null = null;

  constructor(readonly doc: NotebookDocument) {}

  get = (): KernelState => this.state;
  subscribe = (listener: () => void): Unsubscribe => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(patch: Partial<KernelState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  dismissProblem = (): void => this.set({ problem: null });
  dismissNotice = (): void => this.set({ notice: null });
  report(problem: KernelState['problem']): void {
    this.set({ problem });
  }

  /* ------------------------------------------------- connecting ------------------------------------------------ */

  /** A machine that is still up from before the page was reloaded. */
  resume(): void {
    const runtime = runtimeFor(this.doc.key);
    if (runtime && this.state.phase === 'off') void this.open(runtime, true);
  }

  connect(want: RuntimeType = runtimeTypeOf(this.doc.get().metadata)): Promise<boolean> {
    if (this.state.phase === 'on') return Promise.resolve(true);
    if (this.starting) return this.starting;
    const existing = runtimeFor(this.doc.key);
    if (existing) return this.open(existing, true);
    const started = startRuntime(this.doc.key, this.doc.get().title, want);
    if (!started.ok) {
      this.set({ problem: { kind: 'start', reason: started.reason, want } });
      return Promise.resolve(false);
    }
    return this.open(started.runtime, false);
  }

  connectTo(machine: Machine): Promise<boolean> {
    this.disconnect();
    return this.open(attachMachine(this.doc.key, this.doc.get().title, machine), false);
  }

  private open(runtime: Runtime, again: boolean): Promise<boolean> {
    const boot = async (): Promise<boolean> => {
      const service = tryService('runtime');
      if (!service) {
        this.set({
          phase: 'off',
          problem: { kind: 'start', reason: 'unavailable', want: runtimeTypeOf(this.doc.get().metadata) }
        });
        return false;
      }
      this.set({ phase: 'connecting', runtime, progress: '', problem: null, notice: null });
      if (!runtime.custom) await fillSampleData(runtime.volume);
      if (this.state.runtime?.id !== runtime.id) return false;
      const python = service.openPython({
        machineId: runtime.machineId,
        volume: runtime.volume,
        cwd: runtime.custom ? '/workspace' : '/content'
      });
      this.python = python;
      this.stop = python.subscribe(() => this.follow(python));
      const result = await this.boot(python);
      if (this.python !== python) return false;
      if (!result) {
        this.disconnect();
        this.set({
          problem: { kind: 'start', reason: 'unavailable', want: runtimeTypeOf(this.doc.get().metadata) }
        });
        return false;
      }
      // The page was loaded again: the runtime still has Drive, so it has to follow it again.
      if (runtime.mountedAt && !this.mount) await this.mountAt(runtime.mountedAt);
      this.set({ phase: 'on', progress: '', notice: again ? 'reloaded' : null });
      return true;
    };
    this.starting = boot().finally(() => (this.starting = null));
    return this.starting;
  }

  private async boot(python: PythonSession): Promise<boolean> {
    const errors: string[] = [];
    const result = await python.exec(BOOT, {
      filename: BOOT_FILE,
      onOutput: (o) => void (o.kind === 'error' && errors.push(o.text ?? ''))
    });
    if (!result.ok) console.warn('[colab] the runtime did not start', result.error, errors.join(''));
    return result.ok;
  }

  private follow(python: PythonSession): void {
    if (this.python !== python) return;
    this.set({ progress: python.progress, busy: python.status === 'busy' });
    if (python.status !== 'dead') return;
    // The interpreter ended by itself; the machine and its files are still there.
    this.cancelQueue();
    this.stop?.();
    this.python = null;
    const { runtime } = this.state;
    if (runtime) void this.open(runtime, false).then((ok) => ok && this.set({ notice: 'crashed' }));
  }

  private close(): void {
    this.cancelQueue();
    this.state.question?.answer(null);
    this.mount?.stop();
    this.mount = null;
    this.stop?.();
    this.stop = null;
    const { python } = this;
    this.python = null;
    python?.dispose();
    this.set({ ...OFF, finished: this.state.finished + 1, executed: this.state.executed });
  }

  disconnect(): void {
    const runtime = this.state.runtime ?? runtimeFor(this.doc.key);
    this.close();
    if (runtime) deleteRuntime(runtime.id);
  }

  /** The runtime ended for a reason that is not the player's. */
  lost(reason: Loss, at: Ms): void {
    this.close();
    this.set({ problem: { kind: 'lost', reason, at } });
  }

  /* -------------------------------------------------- running -------------------------------------------------- */

  run(ids: string[]): void {
    const { cells, runs } = this.doc.get();
    for (const id of ids) {
      const cell = cells.find((item) => item.id === id);
      if (!cell || cell.type !== 'code' || runs[id]?.state === 'queued' || runs[id]?.state === 'running')
        continue;
      this.queue.push(id);
      this.doc.setRun(id, { state: 'queued' });
    }
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length) {
        if (!(await this.connect())) {
          this.cancelQueue();
          return;
        }
        const id = this.queue.shift();
        if (id && this.doc.cell(id) && !(await this.execute(id))) this.cancelQueue();
      }
    } finally {
      this.pumping = false;
    }
  }

  private async execute(id: string): Promise<boolean> {
    const { python, doc } = this;
    const { runtime } = this.state;
    const code = doc.cell(id)?.source ?? '';
    if (!python || !runtime) return false;
    const startedAt = clock.now();
    markActive(runtime.id);
    doc.setRun(id, { state: 'running', startedAt });
    if (!code.trim()) {
      doc.setOutputs(id, [], null);
      doc.setRun(id, undefined);
      return true;
    }
    this.set({ running: id });
    let shown: { outputs: CellOutput[]; clearing?: boolean } = { outputs: [] };
    doc.setOutputs(id, [], null);
    const result = await python.exec(code, {
      onOutput: (message) => {
        shown = reduceOutput(shown, message);
        doc.setOutputs(id, shown.outputs);
      },
      readLine: (prompt, options) => this.ask(id, prompt, Boolean(options?.secret))
    });
    const endedAt = clock.now();
    const count = result.executionCount ?? null;
    // Interrupted before it began, or the kernel went away.
    if (this.python === python || shown.outputs.length)
      doc.setOutputs(
        id,
        shown.outputs.map((output) => (output.kind === 'result' ? { ...output, count } : output)),
        count
      );
    const account = currentAccount('google');
    doc.setCellMetadata(id, {
      executionInfo: {
        status: result.ok ? 'ok' : 'error',
        timestamp: endedAt,
        elapsed: endedAt - startedAt,
        user: { displayName: account?.displayName ?? '', userId: '' },
        user_tz: new Date(endedAt).getTimezoneOffset()
      }
    });
    doc.setRun(id, { state: result.ok ? 'done' : 'failed', startedAt, endedAt });
    markActive(runtime.id);
    if (this.python === python)
      this.set({
        running: null,
        finished: this.state.finished + 1,
        executed: [...this.state.executed.slice(-199), { cellId: id, source: code, at: endedAt, count }]
      });
    return result.ok;
  }

  private ask(cellId: string, prompt: string, secret: boolean): Promise<string> {
    return new Promise((resolve) => {
      const startedAt = this.doc.get().runs[cellId]?.startedAt;
      this.doc.setRun(cellId, {
        state: 'running',
        startedAt,
        asking: {
          prompt,
          secret,
          answer: (text) => {
            this.doc.setRun(cellId, { state: 'running', startedAt });
            resolve(text);
          }
        }
      });
    });
  }

  private cancelQueue(): void {
    for (const id of this.queue) this.doc.setRun(id, undefined);
    this.queue = [];
  }

  interrupt(): void {
    this.cancelQueue();
    this.state.question?.answer(null);
    this.python?.interrupt();
  }

  async restart(): Promise<void> {
    const { python } = this;
    if (!python) return;
    this.cancelQueue();
    this.state.question?.answer(null);
    this.mount?.stop();
    this.mount = null;
    this.set({ phase: 'connecting', running: null });
    await python.restart();
    if (this.python !== python) return;
    if (await this.boot(python))
      this.set({ phase: 'on', notice: 'restarted', finished: this.state.finished + 1, executed: [] });
  }

  /* --------------------------------------------------- questions ----------------------------------------------- */

  /** Something Python needs from the player before it goes on. Null when it was turned down or interrupted. */
  question<T>(kind: Question['kind'], detail = ''): Promise<T | null> {
    this.state.question?.answer(null);
    return new Promise((resolve) => {
      const question: Question = {
        kind,
        detail,
        cellId: this.state.running,
        answer: (value) => {
          if (this.state.question === question) this.set({ question: null });
          resolve(value as T | null);
        }
      };
      this.set({ question });
    });
  }

  async mountAt(path: string): Promise<void> {
    const { runtime } = this.state;
    if (!runtime) return;
    this.mount?.stop();
    this.mount = await mountDrive(runtime.volume, path.replace(/^\/content/, ''));
    colab.set((s) => {
      if (s.runtimes[runtime.id]) s.runtimes[runtime.id].mountedAt = path;
    });
  }
  /** Drive as it was before; null when it was not mounted. */
  unmount(): Mount | null {
    const { mount } = this;
    const { runtime } = this.state;
    mount?.stop();
    this.mount = null;
    colab.set((s) => {
      if (runtime && s.runtimes[runtime.id]) delete s.runtimes[runtime.id].mountedAt;
    });
    return mount;
  }

  /* ----------------------------------------------------- reading ----------------------------------------------- */

  complete: PythonSession['complete'] = async (code, cursor) =>
    (await this.python?.complete(code, cursor)) ?? { matches: [], start: cursor, end: cursor };
  inspect: PythonSession['inspect'] = async (code, cursor) =>
    (await this.python?.inspect(code, cursor)) ?? null;

  async variables(): Promise<Variable[] | null> {
    const { python } = this;
    if (!python || python.status !== 'idle') return null;
    let text = '';
    const result = await python.exec(INSPECT, {
      filename: INSPECT_FILE,
      onOutput: (o) => void (o.kind === 'stdout' && (text += o.text ?? ''))
    });
    if (!result.ok) return null;
    try {
      return JSON.parse(text) as Variable[];
    } catch {
      return null;
    }
  }
}

/* ---------------------------------------------------- all kernels ------------------------------------------------- */

const kernels = new Map<NotebookDocument, Kernel>();

export function kernelOf(doc: NotebookDocument): Kernel {
  let kernel = kernels.get(doc);
  if (!kernel) {
    kernel = new Kernel(doc);
    kernels.set(doc, kernel);
  }
  return kernel;
}
export const kernelOfMachine = (machineId: Id | undefined): Kernel | undefined =>
  [...kernels.values()].find((kernel) => kernel.get().runtime?.machineId === machineId);

export const startKernels = (): Unsubscribe[] => [
  onRuntimeEnd((runtime, reason) => {
    const kernel = [...kernels.values()].find((item) => item.get().runtime?.id === runtime.id);
    if (kernel && reason !== 'deleted') kernel.lost(reason, clock.now());
  }),
  () => {
    for (const kernel of kernels.values()) if (kernel.get().phase !== 'off') kernel.interrupt();
    kernels.clear();
  }
];
