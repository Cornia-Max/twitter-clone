import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { disconnect, startDirectory } from '../shell/session';
import { openEndpoint, prepareBridge } from './bridge';
import { Disk } from './disk';
import { answerCall } from './hosts';
import type { RunningProgram } from '@/kernel/time';
import type { PythonCaller } from './hosts';
import type { Host } from '../shell/host/host';
import type { PythonExecOptions, PythonOutput, PythonResult } from '@/contracts/runtime';
import type { BridgeKind, FromWorker, MachineInfo, RunRequest, ToWorker } from './protocol';

let forced: BridgeKind = 'auto';
/** Development: use the service worker although the browser has stack switching. */
export const forceBridge = (kind: BridgeKind): void => void (forced = kind);

const needsServiceWorker = (): boolean => forced === 'service-worker' || !('Suspending' in WebAssembly);

const links = new Set<WorkerLink>();
/** What computes on this device right now. */
export const runningScripts = (): RunningProgram[] => [...links].flatMap((link) => link.program ?? []);

/** One interpreter in its own worker: booted without a machine, then bound to one for the rest of its life. */
export class WorkerLink {
  readonly id = newId('py');
  dead = '';
  progress = 'Starting Python';
  /** Nothing but whole programs ran here, so it can run another one. */
  clean = true;
  /** Settles once it is known whether the last program left something behind; `clean` tells. */
  examined: Promise<void> = Promise.resolve();
  private checked?: () => void;
  host?: Host;
  venv?: string;
  onProgress?: () => void;
  onDeath?: (reason: string) => void;
  private readonly worker: Promise<Worker>;
  private made?: Worker;
  private disk?: Disk;
  private endpoint?: ReturnType<typeof openEndpoint>;
  private booted = signal();
  private bound = signal();
  private runs = new Map<number, (result: PythonResult) => void>();
  private answers = new Map<number, (value?: string) => void>();
  private output?: (o: PythonOutput) => void;
  private readLine?: PythonExecOptions['readLine'];
  private onCatch?: PythonExecOptions['onCatch'];
  private cleanups = new Map<() => void, 'interrupt' | 'exit'>();
  private ids = 0;
  private file?: string;
  private seq = 0;

  constructor() {
    links.add(this);
    this.booted.promise.catch(() => undefined);
    this.bound.promise.catch(() => undefined);
    this.worker = this.start();
    this.worker.catch((error: unknown) => this.die(message(error)));
  }

  private async start(): Promise<Worker> {
    if (needsServiceWorker()) {
      if (!('serviceWorker' in navigator))
        throw new Error(
          'This browser cannot run Python: it needs WebAssembly stack switching or service workers.'
        );
      await prepareBridge();
      this.endpoint = openEndpoint(this.id, (name, payload) => this.call(name, payload));
    }
    const worker = new Worker('/py/worker.js', { type: 'module', name: `python-${this.id}` });
    this.made = worker;
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data);
    worker.onerror = (event) => this.die(event.message || 'The Python worker could not start.');
    worker.postMessage({ type: 'boot', bridge: forced } satisfies ToWorker);
    if (this.dead) worker.terminate();
    return worker;
  }

  private send(message: ToWorker, transfer: Transferable[] = []): void {
    if (this.dead) return;
    const sent = this.endpoint ? { ...message, seq: ++this.seq } : message;
    if (this.endpoint && this.runs.size && message.type !== 'reply') this.endpoint.send(sent);
    this.made?.postMessage(sent, transfer);
  }

  private receive(message: FromWorker): void {
    switch (message.type) {
      case 'booted':
        return this.booted.resolve();
      case 'bound':
        return this.bound.resolve();
      case 'progress':
        this.progress = message.text;
        return this.onProgress?.();
      case 'out':
        for (const output of message.outputs) this.output?.(output);
        return;
      case 'files':
        return this.disk?.store(message.entries);
      case 'call':
        void this.call(message.name, message.payload).then((reply) =>
          this.send({ type: 'reply', id: message.id, reply })
        );
        return;
      case 'done':
        // A phone cannot spare what a big model needed; a fresh interpreter starts in seconds.
        if ((message.heap ?? 0) > 6e8) this.clean = false;
        void this.finish(message.id, message.result);
        return;
      case 'checked':
        if (message.used) this.clean = false;
        return this.checked?.();
      case 'answer':
        this.answers.get(message.id)?.(message.value);
        this.answers.delete(message.id);
        return;
      case 'crash':
        return this.die(message.error.split('\n')[0]);
    }
  }

  private async finish(id: number, { fatal, ...result }: PythonResult & { fatal?: boolean }): Promise<void> {
    this.runCleanups('interrupt', false);
    await this.disk?.settled();
    this.runs.get(id)?.(result);
    this.runs.delete(id);
    if (fatal) this.die(result.error ?? 'Fatal Python error');
  }

  private caller(host: Host): PythonCaller {
    return {
      host,
      venv: this.venv,
      sessionId: this.id,
      readLine: this.readLine,
      onCatch: this.onCatch,
      onEnd: (kind, cleanup) => {
        this.cleanups.set(cleanup, kind);
        return () => void this.cleanups.delete(cleanup);
      },
      settled: async () => {
        await this.disk?.settled();
      }
    };
  }
  /** `interrupt` work is only called off by Ctrl-C; what belongs to the program ends with it as well. */
  private runCleanups(kind: 'interrupt' | 'exit', call = true): void {
    for (const [cleanup, on] of [...this.cleanups])
      if (kind === 'exit' || on === 'interrupt') {
        this.cleanups.delete(cleanup);
        if (call) cleanup();
      }
  }

  private call(name: string, payload: string): Promise<string> {
    return this.host
      ? answerCall(name, payload, this.caller(this.host))
      : Promise.resolve('{"error":"no machine"}');
  }

  /** Gives the interpreter its machine: disks, environment, packages, hardware. */
  async bind(host: Host, cwd: string, venv?: string): Promise<void> {
    this.host = host;
    this.venv = venv;
    try {
      await host.ready();
      this.disk = new Disk(host, (entries) => this.send({ type: 'files', entries }));
      const [files, directory] = await Promise.all([
        this.disk.snapshot(),
        startDirectory(host, cwd),
        this.booted.promise,
        this.worker
      ]);
      this.send({
        type: 'bind',
        sid: this.id,
        now: clock.now(),
        zone: host.zone.offsetMinutes,
        files,
        host: machineInfo(host, directory, venv)
      });
      await this.bound.promise;
    } catch (error) {
      this.die(message(error));
      throw error;
    }
  }

  async run(
    request: RunRequest,
    { onOutput, readLine, onCatch }: Pick<PythonExecOptions, 'onOutput' | 'readLine' | 'onCatch'>
  ): Promise<PythonResult> {
    if (request.fresh) this.examined = new Promise((resolve) => (this.checked = resolve));
    else this.clean = false;
    await this.disk?.settled();
    const room = (await this.host?.disks())?.map(({ at, size, used }) => ({ at, free: size - used })) ?? [];
    if (this.dead) return { ok: false, error: this.dead };
    this.output = onOutput;
    this.readLine = readLine;
    this.onCatch = onCatch;
    this.file = request.filename;
    const id = ++this.ids;
    const result = await new Promise<PythonResult>((resolve) => {
      this.runs.set(id, resolve);
      this.send({ type: 'run', id, now: clock.now(), request, room });
    });
    this.output = this.readLine = this.onCatch = undefined;
    if (request.fresh) this.runCleanups('exit');
    return result;
  }

  /** Questions that do not run the player's code. */
  async ask(
    method: 'complete' | 'inspect' | 'prepare',
    ...args: (string | number)[]
  ): Promise<string | undefined> {
    if (this.dead) return undefined;
    this.clean = false;
    const id = ++this.ids;
    return new Promise((resolve) => {
      this.answers.set(id, resolve);
      this.send({ type: 'ask', id, method, args });
    });
  }
  /** The script or cell that is running, for whoever wants to know what needs real time. */
  get program(): RunningProgram | null {
    const { host, file } = this;
    if (!this.runs.size || !host || this.dead) return null;
    return {
      name:
        file === undefined
          ? 'A notebook cell'
          : file.startsWith('<')
            ? 'Python'
            : file.split('/').pop() || file,
      where: host.kind === 'phone' ? 'this phone' : host.name,
      stop: () => {
        disconnect(host);
        this.die('The connection to the runtime was lost.');
      }
    };
  }
  updatePackages(): void {
    const { host } = this;
    if (!host) return;
    const packages = { pip: host.pipPackages(this.venv), added: host.addedPip(this.venv) };
    this.send({ type: 'ask', id: ++this.ids, method: 'packages', args: [JSON.stringify(packages)] });
  }

  interrupt(signal?: number): void {
    if (!this.runs.size) return;
    if (!signal) this.runCleanups('interrupt');
    this.send({ type: 'interrupt', signal });
  }

  private die(reason: string): void {
    if (this.dead) return;
    this.dead = reason || 'The interpreter has ended.';
    links.delete(this);
    this.made?.terminate();
    this.endpoint?.close();
    this.runCleanups('exit');
    this.disk?.close();
    this.booted.reject(new Error(this.dead));
    this.bound.reject(new Error(this.dead));
    for (const resolve of this.runs.values()) resolve({ ok: false, error: this.dead });
    for (const resolve of this.answers.values()) resolve();
    this.checked?.();
    this.runs.clear();
    this.answers.clear();
    this.onDeath?.(this.dead);
  }
  close(): void {
    this.onDeath = undefined;
    this.die('The interpreter was closed.');
  }
}

/** Browsers of phones end a page long before the 4 GB of WebAssembly are used up, iPhones first. */
function modelBytes(): number {
  const { userAgent, maxTouchPoints, deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number };
  if (/iPhone|iPad/.test(userAgent) || (userAgent.includes('Macintosh') && maxTouchPoints > 1)) return 0.6e9;
  return Math.min(8, deviceMemory) * (userAgent.includes('Android') ? 0.15e9 : 0.325e9);
}

function machineInfo(host: Host, cwd: string, venv?: string): MachineInfo {
  const { machine, sku } = host;
  // The driver's name for the card ('NVIDIA H100 80GB HBM3') is longer than the catalogue's.
  const driver = machine ? tryService('compute')?.nvidiaSmi(machine.id) : undefined;
  const [, name = `NVIDIA ${sku?.name}`] = /^\|\s+\d+\s+(\S.*?)\s{2,}/m.exec(driver ?? '') ?? [];
  const gpus = sku
    ? Array.from({ length: (machine?.gpuCount ?? 0) - (machine?.deadGpus?.length ?? 0) }, () => ({
        name: sku.vendor === 'NVIDIA' ? name : sku.name,
        vram_gb: sku.vramGb,
        tflops: sku.tflops,
        mem_bw_gbs: sku.memBwGBs
      }))
    : [];
  return {
    env: host.environment(),
    cwd,
    hostname: host.name,
    pid: host.newPid(),
    venv,
    pip: host.pipPackages(venv),
    added: host.addedPip(venv),
    machine: {
      gpus,
      vcpus: host.vcpus,
      ram_gb: host.ramGb,
      kernel: host.kernel,
      arch: host.kind === 'phone' ? 'aarch64' : 'x86_64',
      load: host.loadAverage(),
      page_bytes: modelBytes()
    }
  };
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function signal(): { promise: Promise<void>; resolve: () => void; reject: (error: Error) => void } {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
