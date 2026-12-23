import { useSyncExternalStore } from 'react';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { packagesOf } from './packages';
import { SERVER } from './server';
import type { ServeCall } from '@/contracts/hub';
import type { ShellIo, ShellSession } from '@/contracts/runtime';
import type { Answerer } from './kinds';

/**
 * Containers that really run a model: the files of the repository, loaded by the Python of this browser. They live as long
 * as somebody asks. What they answer is what the weights compute, in the time that takes on this device.
 */
export interface Job {
  kind: 'chat' | 'completion' | 'inputs';
  body: Record<string, unknown>;
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}
export class ModelError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

/** Who reads along, once each: every call of the same endpoint names it again. */
export interface Listener {
  by: string;
  hear: (text: string) => void;
}
interface Pending extends Job {
  id: number;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}
export interface Container {
  key: string;
  stage: 'installing' | 'loading' | 'ready' | 'failed' | 'stopped';
  log: string;
  error?: string;
}
interface Running extends Container {
  volume: string;
  shell?: ShellSession;
  queue: Pending[];
  open: Map<number, Pending>;
  asked?: (event: unknown) => void;
  ready: Promise<void>;
  settle: { ok: () => void; no: (error: Error) => void };
  usedAt: number;
  leaving?: ReturnType<typeof setTimeout>;
  listeners: Map<string, Listener['hear']>;
}

/** The memory of a phone is wanted elsewhere soon. The next call loads it again. */
const IDLE_MS = 180_000;
const MOST = 2;
const LOG_LIMIT = 40_000;
const running = new Map<string, Running>();
const watchers = new Set<() => void>();
let jobs = 0;

const changed = (one: Running, patch: Partial<Container>): void => {
  running.set(one.key, Object.assign(one, patch));
  shown.set(one.key, { key: one.key, stage: one.stage, log: one.log, error: one.error });
  for (const watcher of [...watchers]) watcher();
};
const shown = new Map<string, Container>();

function say(one: Running, text: string): void {
  changed(one, { log: (one.log + text).slice(-LOG_LIMIT) });
  for (const hear of one.listeners.values()) hear(text);
}

export interface Settings {
  env?: Record<string, string>;
  task?: string;
}
export const containerKey = (model: Answerer, { env = {}, task }: Settings = {}): string =>
  `${model.id}@${model.head}:${hash(JSON.stringify([env, task ?? model.task])).toString(36)}`;

const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

async function boot(one: Running, model: Answerer, { env = {}, task }: Settings): Promise<void> {
  const runtime = tryService('runtime');
  const repo = model.record;
  if (!runtime) throw new ModelError(503, 'Python is not available here.');
  await vfs.removeVolume(one.volume);
  if (repo)
    for (const { path } of repo.files)
      await vfs.write(one.volume, `/repository/${path}`, await vfs.read(repo.volume, `/${path}`));
  await vfs.write(one.volume, '/server.py', SERVER);
  if (running.get(one.key) !== one) return;
  const shell = runtime.openShell({
    volume: one.volume,
    cwd: '/workspace',
    user: 'user',
    host: 'endpoint'
  });
  one.shell = shell;
  const io: ShellIo = {
    out: (text) => say(one, text),
    err: (text) => say(one, text),
    readLine: async () => '',
    cols: 110,
    rows: 40
  };
  // The real image has scikit-learn too. Here it is only fetched for a model that was made with it: it takes a while.
  const handler = repo?.files.some(({ path }) => path === 'handler.py')
    ? await vfs.readText(one.volume, '/repository/handler.py').catch(() => '')
    : '';
  const learned =
    /\b(?:sklearn|joblib|pickle)\b/.test(handler) &&
    repo?.files.some(({ path }) => /\.(?:pkl|joblib)$/.test(path));
  // A model that brings its own code may need more than transformers does.
  const own = await Promise.all(
    (repo?.files ?? [])
      .filter(({ path }) => /^(modeling|tokenization|configuration)_\w+\.py$/.test(path))
      .map(({ path }) => vfs.readText(one.volume, `/repository/${path}`).catch(() => ''))
  );
  const packages = `${learned ? ' scikit-learn' : ''}${packagesOf(own)
    .map((name) => ` ${name}`)
    .join('')}${
    repo?.files.some(({ path }) => path === 'requirements.txt') ? ' -r repository/requirements.txt' : ''
  }`;
  say(one, `$ pip install torch transformers${packages}\n`);
  const failed = await shell.run(
    `pip install -q torch transformers safetensors huggingface_hub${packages}`,
    io
  );
  if (running.get(one.key) !== one) return;
  if (failed) throw new ModelError(500, 'The packages of this model could not be installed. See the log.');
  changed(one, { stage: 'loading' });
  const set = Object.entries({ HF_MODEL_ID: model.id, HF_TASK: task ?? model.task, ...env })
    .filter(([name]) => /^[A-Za-z_]\w*$/.test(name))
    .map(([name, value]) => `${name}=${quote(value)}`)
    .join(' ');
  const code = await shell.run(`${set} python /workspace/server.py`, io);
  if (running.get(one.key) !== one) return;
  end(one, 'failed', one.error ?? `The server stopped with exit code ${code}.`);
}

function end(one: Running, stage: 'failed' | 'stopped', error?: string): void {
  if (running.get(one.key) !== one) return;
  changed(one, { stage, error });
  running.delete(one.key);
  clearTimeout(one.leaving);
  const why = new ModelError(stage === 'failed' ? 500 : 503, error ?? 'The container was stopped.');
  one.settle.no(why);
  for (const job of [...one.queue, ...one.open.values()]) job.reject(why);
  one.asked?.(null);
  one.shell?.interrupt();
  one.shell?.dispose();
}

/** Loads it, or finds it loaded. `log` hears what the container prints. */
export function start(model: Answerer, settings: Settings = {}, log?: Listener): Promise<void> {
  const key = containerKey(model, settings);
  let one = running.get(key);
  if (!one) {
    const old = [...running.values()].sort((a, b) => a.usedAt - b.usedAt);
    for (const other of old.slice(0, Math.max(0, old.length - MOST + 1)))
      if (!other.open.size) end(other, 'stopped');
    let settle!: Running['settle'];
    const ready = new Promise<void>((ok, no) => (settle = { ok, no }));
    // Somebody may only look at the log.
    ready.catch(() => undefined);
    one = {
      key,
      stage: 'installing',
      log: '',
      volume: `endpoint_${hash(key).toString(36)}`,
      queue: [],
      open: new Map(),
      ready,
      settle,
      usedAt: performance.now(),
      listeners: new Map()
    };
    changed(one, {});
    const mine = one;
    boot(mine, model, settings).catch((error: unknown) =>
      end(mine, 'failed', error instanceof Error ? error.message : String(error))
    );
  }
  if (log) one.listeners.set(log.by, log.hear);
  rest(one);
  return one.ready;
}

function wait(one: Running): void {
  clearTimeout(one.leaving);
  one.leaving = setTimeout(() => {
    if (one.stage !== 'ready' || one.open.size || staysLoaded(one)) return wait(one);
    end(one, 'stopped');
  }, IDLE_MS);
}
function rest(one: Running): void {
  one.usedAt = performance.now();
  wait(one);
}

let wanted: (key: string) => boolean = () => false;
export const keepLoaded = (check: typeof wanted): void => void (wanted = check);
/** Only the one that was used last: two for hours are too much for a phone. */
const staysLoaded = (one: Running): boolean =>
  wanted(one.key) && ![...running.values()].some(({ usedAt }) => usedAt > one.usedAt);

export function stop(key: string): void {
  const one = running.get(key);
  if (one) end(one, 'stopped');
}

export const isLoaded = (key: string): boolean => running.get(key)?.stage === 'ready';

export async function run(
  model: Answerer,
  job: Job,
  settings: Settings = {},
  log?: Listener
): Promise<unknown> {
  await start(model, settings, log);
  const one = running.get(containerKey(model, settings));
  if (!one) throw new ModelError(503, 'The container was stopped.');
  return new Promise((resolve, reject) => {
    const pending: Pending = { ...job, id: ++jobs, resolve, reject };
    job.signal?.addEventListener('abort', () => {
      // What is being computed cannot be taken back. Nobody waits for it any more.
      one.queue = one.queue.filter((other) => other !== pending);
      reject(new ModelError(499, 'Canceled'));
    });
    one.queue.push(pending);
    hand(one);
    rest(one);
  });
}

function hand(one: Running): void {
  if (!one.asked) return;
  const next = one.queue.shift();
  if (!next) return;
  one.open.set(next.id, next);
  const { asked } = one;
  one.asked = undefined;
  asked({ id: next.id, kind: next.kind, body: next.body, stream: !!next.onText });
}

/** What the server in the container asks of its page. */
export const serve: ServeCall = (name, payload, { volume, onEnd }) => {
  const one = [...running.values()].find((entry) => entry.volume === volume);
  if (!one) return null;
  switch (name) {
    case 'ready':
      changed(one, { stage: 'ready' });
      one.settle.ok();
      return true;
    case 'failed':
      changed(one, { error: (payload as { error: string }).error });
      return true;
    case 'next':
      return new Promise((resolve) => {
        one.asked = resolve;
        onEnd('interrupt', () => resolve(null));
        hand(one);
      });
    case 'emit': {
      const { id, text } = payload as { id: number; text: string };
      one.open.get(id)?.onText?.(text);
      return true;
    }
    case 'done': {
      const { id, value, error, status } = payload as {
        id: number;
        value?: unknown;
        error?: string;
        status?: number;
      };
      const job = one.open.get(id);
      one.open.delete(id);
      rest(one);
      if (error === undefined) job?.resolve(value);
      else job?.reject(new ModelError(status ?? 500, error));
      return true;
    }
  }
};

const subscribe = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const useContainer = (key: string | null): Container | undefined =>
  useSyncExternalStore(subscribe, () => (key ? shown.get(key) : undefined));
