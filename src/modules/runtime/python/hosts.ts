import { vfs } from '@/kernel/vfs';
import { tryService } from '@/kernel/services';
import {
  failureCode,
  findMachine,
  isListening,
  isLocal,
  listen,
  request,
  resolveHost
} from '../shell/host/network';
import { toBase64 } from './bytes';
import type { Host } from '../shell/host/host';
import type { GpuShare } from '@/contracts/compute';
import type { PythonExecOptions, ShellSession } from '@/contracts/runtime';
import type { SimRequest, SimResponse } from '@/contracts/web';

/** What a host function knows about the program that calls it. Lives as long as the interpreter has this machine. */
export interface PythonCaller {
  host: Host;
  /** The virtual environment it runs in. */
  venv?: string;
  sessionId: string;
  /** Answers input() of the code that runs right now. */
  readLine?: PythonExecOptions['readLine'];
  /** The code that runs right now takes a signal itself, or no longer does. */
  onCatch?: PythonExecOptions['onCatch'];
  /** Runs when the program is interrupted or its session ends. */
  onEnd(kind: 'interrupt' | 'exit', cleanup: () => void): () => void;
  /** Files the program wrote are on the disk, changes of the disk are on their way to it. */
  settled(): Promise<void>;
}

export type PythonHost = (payload: never, caller: PythonCaller) => unknown;

const hosts = new Map<string, PythonHost>();

/**
 * Makes a function of the page callable from Python: `_mirror.call(name, payload)`. The payload and the result are JSON.
 * An Error with a `code` arrives as `_mirror.HostError` with the same code. Returns the way to take it back.
 */
export function registerPythonHost<T>(
  name: string,
  handler: (payload: T, caller: PythonCaller) => unknown
): () => void {
  const entry = handler as PythonHost;
  hosts.set(name, entry);
  return () => void (hosts.get(name) === entry && hosts.delete(name));
}

/** Resolves with the reply as JSON text. */
export async function answerCall(name: string, payload: string, caller: PythonCaller): Promise<string> {
  const handler = hosts.get(name);
  if (!handler) return JSON.stringify({ error: `${name} is not available on this machine` });
  try {
    const value = await handler(JSON.parse(payload) as never, caller);
    return JSON.stringify({ value: value ?? null });
  } catch (error) {
    return JSON.stringify({
      error: error instanceof Error ? error.message : String(error),
      code: failureCode(error) ?? undefined
    });
  }
}

/** One Promise that also ends when the program does. */
const wait = (caller: PythonCaller, ms: number, subscribe: (wake: () => void) => () => void): Promise<void> =>
  new Promise((resolve) => {
    const wake = (): void => {
      clearTimeout(timer);
      off();
      ended();
      resolve();
    };
    const timer = setTimeout(wake, ms);
    const ended = caller.onEnd('interrupt', wake);
    const off = subscribe(wake);
  });

/* ------------------------------------------------------ terminal -------------------------------------------------- */

registerPythonHost<{ signal: number; on: boolean }>('signal.catch', ({ signal, on }, { onCatch }) =>
  onCatch?.(signal, on)
);

registerPythonHost<{ prompt: string; secret: boolean }>('input', async ({ prompt, secret }, { readLine }) => {
  if (!readLine) throw new Error('EOFError: EOF when reading a line');
  return readLine(prompt, { secret });
});

/* -------------------------------------------------------- files --------------------------------------------------- */

registerPythonHost<{ path: string }>('fs.read', async ({ path }, { host }) =>
  toBase64(await host.fs.read(path))
);

/** A file stands for more bytes than it stores: weights of a model that is too big to keep in a browser. */
registerPythonHost<{ path: string; size: number }>(
  'fs.nominal',
  async ({ path, size }, { host, settled }) => {
    await settled();
    const { volume, path: inner } = host.fs.locate(host.fs.real(path));
    if (await vfs.exists(volume, inner)) await host.fs.setNominalSize(path, size);
  }
);

/* ------------------------------------------------------- network -------------------------------------------------- */

const streams = new Map<number, AsyncIterator<string>>();
let streamIds = 0;

registerPythonHost<Partial<SimRequest> & { url: string }>('net.fetch', async (input, { host, onEnd }) => {
  const { stream, status, headers, body, encoding } = await request(host, { ...input, origin: 'python' });
  if (!stream) return { status, headers, body, encoding };
  const id = ++streamIds;
  streams.set(id, stream[Symbol.asyncIterator]());
  onEnd('exit', () => void streams.delete(id));
  return { status, headers, stream: id };
});
registerPythonHost<{ id: number }>('net.chunk', async ({ id }) => {
  const next = await streams.get(id)?.next();
  if (next && !next.done) return next.value;
  streams.delete(id);
  return null;
});

const addresses = new Map<string, Promise<string | null>>();
registerPythonHost<{ host: string }>('net.resolve', ({ host: name }, { host }) => {
  const key = `${host.key}:${name}`;
  let found = addresses.get(key);
  if (!found) {
    found = resolveHost(host, name);
    addresses.set(key, found);
    void found.then(
      (address) => address === null && addresses.delete(key),
      () => addresses.delete(key)
    );
  }
  return found;
});

class Refusal extends Error {
  constructor(readonly code: 'ECONNREFUSED' | 'ETIMEDOUT') {
    super(code);
  }
}
registerPythonHost<{ host: string; port: number }>('net.connect', ({ host: name, port }, { host }) => {
  if (isLocal(name) || name === host.name) {
    if (!isListening(host, port)) throw new Refusal('ECONNREFUSED');
  } else if (port !== 80 && port !== 443 && !findMachine(name, port) && !tryService('net')?.isUp(name))
    throw new Refusal('ETIMEDOUT');
});

/** Ports Python programs listen on, and the requests waiting to be taken or answered. */
interface Port {
  waiting: { id: number; request: SimRequest }[];
  wake?: () => void;
  close: () => void;
}
const ports = new Map<string, Port>();
const open = new Map<number, (response: SimResponse) => void>();
let requestIds = 0;
const ANSWER_MS = 120_000;

registerPythonHost<{ port: number }>('net.listen', ({ port }, { host, onEnd }) => {
  const key = `${host.key}:${port}`;
  const entry: Port = { waiting: [], close: () => undefined };
  const stop = listen(host, port, (incoming) => {
    const id = ++requestIds;
    entry.waiting.push({ id, request: incoming });
    entry.wake?.();
    return new Promise<SimResponse>((resolve) => {
      const done = (response: SimResponse): void => {
        clearTimeout(timer);
        open.delete(id);
        resolve(response);
      };
      const timer = setTimeout(done, ANSWER_MS, { status: 504, headers: {}, body: '' });
      open.set(id, done);
    });
  });
  if (!stop) throw new Error('Address already in use');
  entry.close = () => {
    stop();
    ports.delete(key);
    for (const { id } of entry.waiting) open.get(id)?.({ status: 502, headers: {}, body: '' });
  };
  ports.set(key, entry);
  onEnd('exit', entry.close);
});
registerPythonHost<{ port: number }>('net.unlisten', ({ port }, { host }) =>
  ports.get(`${host.key}:${port}`)?.close()
);
registerPythonHost<{ port: number; ms: number }>('net.accept', async ({ port, ms }, caller) => {
  const entry = ports.get(`${caller.host.key}:${port}`);
  if (!entry) return null;
  if (!entry.waiting.length && ms > 0) {
    await wait(caller, ms, (wake) => {
      entry.wake = wake;
      return () => (entry.wake = undefined);
    });
  }
  const next = entry.waiting.shift();
  if (!next) return null;
  const { url, method, headers, body, encoding } = next.request;
  const { pathname, search, host: name } = new URL(url);
  return {
    id: next.id,
    method,
    target: pathname + search,
    headers: { host: name, ...headers },
    body,
    encoding
  };
});
registerPythonHost<{ id: number } & SimResponse>('net.respond', ({ id, ...response }) =>
  open.get(id)?.(response)
);

/* -------------------------------------------------------- shell --------------------------------------------------- */

interface ShellRun {
  out: string;
  err: string;
  code: number | null;
  session: ShellSession;
  wake?: () => void;
}
const runs = new Map<number, ShellRun>();
const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;
let inputs = 0;

registerPythonHost<{
  line: string;
  cwd: string;
  env: Record<string, string>;
  stdin: string | null;
  terminal: boolean | null;
  pid?: number;
}>('shell.start', async ({ line, cwd, env, stdin, terminal, pid: parent }, caller) => {
  const { host, readLine, onEnd } = caller;
  await caller.settled();
  const runtime = tryService('runtime');
  if (!runtime) throw new Error('This machine has no shell');
  const session = runtime.openShell({
    machineId: host.machineId,
    volume: host.volume,
    cwd,
    // What `sudo python3 setup.py` starts runs as root, too.
    user: env.USER && host.accounts.user(env.USER) ? env.USER : host.user,
    host: host.name,
    parent
  });
  const usual = host.environment();
  const changed = Object.entries(env).filter(([name, value]) => usual[name] !== value && /^\w+$/.test(name));
  let command = changed.length
    ? `export ${changed.map(([k, v]) => `${k}=${quote(v)}`).join(' ')}\n${line}`
    : line;
  let file = '';
  if (stdin !== null) {
    file = `/tmp/.stdin-${++inputs}`;
    await host.fs.write(file, stdin);
    command = `{ ${command}\n} < ${file}`;
  }
  // Programs whose output is captured must not think they write to a terminal.
  if (!terminal) command = `set -o pipefail\n{ ${command}\n} | cat`;
  const pid = host.newPid();
  const run: ShellRun = { out: '', err: '', code: null, session };
  runs.set(pid, run);
  const add =
    (key: 'out' | 'err') =>
    (text: string): void => {
      run[key] += text;
      run.wake?.();
    };
  const offs = [
    onEnd('interrupt', () => session.interrupt()),
    onEnd('exit', () => {
      session.dispose();
      runs.delete(pid);
    })
  ];
  void session
    .run(command, {
      out: add('out'),
      err: add('err'),
      readLine: readLine ?? (() => Promise.reject(new Error('EOFError: EOF when reading a line'))),
      cols: 100,
      rows: 30
    })
    .catch((error: unknown) => {
      run.err += `${error instanceof Error ? error.message : String(error)}\n`;
      return 1;
    })
    .then(async (code) => {
      if (file) await host.fs.rm(file).catch(() => undefined);
      await caller.settled();
      run.code = code;
      run.wake?.();
      offs.forEach((off) => off());
      session.dispose();
    });
  return pid;
});
registerPythonHost<{ pid: number; ms: number }>('shell.read', async ({ pid, ms }, caller) => {
  const run = runs.get(pid);
  if (!run) return { out: '', err: '', code: 0 };
  if (!run.out && !run.err && run.code === null && ms > 0)
    await wait(caller, ms, (wake) => {
      run.wake = wake;
      return () => (run.wake = undefined);
    });
  const { out, err, code } = run;
  run.out = run.err = '';
  if (code === null) return { out, err, code };
  runs.delete(pid);
  const { host, venv } = caller;
  return { out, err, code, pip: host.pipPackages(venv), added: host.addedPip(venv) };
});
registerPythonHost<{ pid: number; signal: number }>('shell.signal', ({ pid, signal }, { host }) => {
  const run = runs.get(pid);
  if (run) run.session.interrupt();
  else host.signal(pid, signal);
});
registerPythonHost<{ name: string; cwd: string; path?: string }>(
  'shell.which',
  async ({ name, path }, { host }) => {
    if (name.includes('/'))
      return (await host.fs.exists(name)) || host.provides(name.split('/').pop() ?? '') ? name : null;
    for (const dir of (path ?? '/usr/local/bin:/usr/bin:/bin').split(':'))
      if (await host.fs.exists(`${dir}/${name}`)) return `${dir}/${name}`;
    return host.provides(name) ? `/usr/bin/${name}` : null;
  }
);

/* --------------------------------------------------------- GPU ---------------------------------------------------- */

/** Shown by nvidia-smi and the provider's charts while the program runs. */
registerPythonHost<{ vramGb: number; utilization: number; gpus?: GpuShare[] }>(
  'gpu.usage',
  ({ vramGb, utilization, gpus }, caller) => {
    const { host, sessionId } = caller;
    const compute = tryService('compute');
    if (!compute || !host.machineId) return;
    const { machineId } = host;
    const workId = `py_${sessionId}`;
    if (compute.machine(machineId)?.load.some((l) => l.workId === workId)) compute.detach(machineId, workId);
    else caller.onEnd('exit', () => tryService('compute')?.detach(machineId, workId));
    if (vramGb > 0)
      compute.attach(machineId, { workId, label: 'python', gpuUtil: utilization, vramGb, gpus });
  }
);
