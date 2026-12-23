import { useSyncExternalStore } from 'react';
import { clock, HOUR } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { grantOf, repos } from './state';
import type { ShellIo, ShellSession } from '@/contracts/runtime';
import type { Id } from '@/contracts/common';
import type { GradioCall } from '@/contracts/hub';
import type { RepoKey, RepoRecord } from './types';

/**
 * Gradio Spaces of this world: the files of the repository run in a container of their own, by the Python of this
 * browser. What the app answers is what its code and its models compute; nothing here makes up an answer.
 */

type Value = string | number | boolean | null | object;
export interface Field {
  id: number;
  kind: string;
  label: string | null;
  visible: boolean;
  value: Value;
  [option: string]: unknown;
}
export interface Box {
  kind: string;
  label: string | null;
  children: (Box | { id: number })[];
}
export interface Page {
  title: string;
  heading: string | null;
  description: string | null;
  version: string;
  components: Field[];
  layout: Box;
  examples: { inputs: number[]; values: Value[]; submit?: boolean }[];
  listeners: { source: number | null; trigger: string; inputs: number[]; outputs: number[] }[];
}
export interface App {
  stage: 'building' | 'starting' | 'running' | 'stopped' | 'failed';
  since: number;
  log: string;
  page?: Page;
  /** Components that wait for an answer. */
  busy: number[];
  error?: string;
}
interface Event {
  id: number;
  listener: number;
  visitor: string;
  values: Value[];
}
interface Running {
  key: RepoKey;
  head: string;
  volume: string;
  app: App;
  shell?: ShellSession;
  /** The lent machine it runs on. */
  machineId?: Id;
  queue: Event[];
  asked?: (event: Event | null) => void;
  open: Map<number, number>;
  leaving?: ReturnType<typeof setTimeout>;
  watchers: number;
}

/** A container without visitors goes to sleep. On a phone the memory of its models is wanted elsewhere soon. */
const SLEEP_MS = 90_000;
const LOG_LIMIT = 40_000;
const spaces = new Map<RepoKey, Running>();
const listeners = new Set<() => void>();
let events = 0;

const change = (running: Running, patch: Partial<App>): void => {
  if (spaces.get(running.key) !== running) return;
  running.app = { ...running.app, ...patch };
  for (const listener of [...listeners]) listener();
};
const say = (running: Running, text: string): void =>
  change(running, { log: (running.app.log + text).slice(-LOG_LIMIT) });

/** `\r` rewrites a line, as in a terminal: progress bars would fill the log otherwise. */
export const readable = (log: string): string =>
  log
    .replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')
    .split('\n')
    .map((line) => line.replace(/\r+$/, '').split('\r').at(-1))
    .join('\n');

const quote = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`;

const LENDER = 'Hugging Face Spaces';

/** A community grant puts a GPU into the container. */
function lent(running: Running, repo: RepoRecord): Id | undefined {
  const grant = grantOf(repo.key);
  return (
    grant &&
    tryService('compute')?.openNotebook({
      name: `Space: ${repo.id}`,
      provider: LENDER,
      skuId: 't4',
      volume: running.volume,
      ramGb: 15,
      vcpus: 4,
      diskGb: 50,
      maxHours: (grant.until - clock.now()) / HOUR
    }).id
  );
}
function giveBack(running: Running): void {
  if (running.machineId) tryService('compute')?.closeNotebook(running.machineId, 'The Space went to sleep');
  running.machineId = undefined;
}
/** Containers end with the page they ran in, their machines are still in the books. */
export function clearSpaces(): void {
  const compute = tryService('compute');
  for (const { id, provider, status } of compute?.machines() ?? [])
    if (provider === LENDER && status === 'running') compute?.closeNotebook(id, 'The Space went to sleep');
}

async function boot(running: Running, repo: RepoRecord): Promise<void> {
  const runtime = tryService('runtime');
  if (!runtime) return change(running, { stage: 'failed', error: 'Python is not available here.' });
  await vfs.removeVolume(running.volume);
  for (const { path } of repo.files)
    await vfs.write(running.volume, `/${path}`, await vfs.read(repo.volume, `/${path}`));
  if (spaces.get(running.key) !== running) return;
  running.machineId = lent(running, repo);
  const shell = runtime.openShell({
    machineId: running.machineId,
    volume: running.volume,
    cwd: '/workspace',
    user: 'user',
    host: repo.id.split('/')[1]
  });
  running.shell = shell;
  const io: ShellIo = {
    out: (text) => say(running, text),
    err: (text) => say(running, text),
    readLine: async () => '',
    cols: 100,
    rows: 40
  };
  const step = async (line: string): Promise<number> => {
    say(running, `--> RUN ${line}\n`);
    return shell.run(line, io);
  };
  const file = repo.meta.appFile ?? 'app.py';
  const has = (path: string): boolean => repo.files.some((one) => one.path === path);
  say(running, '===== Build Queued =====\n');
  const installed =
    (await step('pip install -q gradio huggingface_hub')) ||
    (has('requirements.txt') ? await step('pip install -q -r requirements.txt') : 0);
  if (spaces.get(running.key) !== running) return;
  if (installed) {
    giveBack(running);
    return change(running, { stage: 'failed', error: 'Build error' });
  }
  change(running, { stage: 'starting' });
  say(running, `\n===== Application Startup =====\n\n`);
  const code = await shell.run(`python ${quote(file)}`, io);
  if (spaces.get(running.key) !== running) return;
  shell.dispose();
  running.shell = undefined;
  giveBack(running);
  change(running, {
    stage: 'failed',
    page: undefined,
    busy: [],
    error: `Runtime error\nExit code: ${code}. Reason: ${code ? 'application crashed' : 'application does not seem to be initialized'}`
  });
}

export function startSpace(repo: RepoRecord): void {
  const old = spaces.get(repo.key);
  if (old && old.head === repo.head && old.app.stage !== 'failed' && old.app.stage !== 'stopped') return;
  if (old) stopSpace(repo.key);
  const running: Running = {
    key: repo.key,
    head: repo.head,
    volume: `space_${repo.volume}`,
    app: { stage: 'building', since: performance.now(), log: '', busy: [] },
    queue: [],
    open: new Map(),
    watchers: old?.watchers ?? 0
  };
  spaces.set(repo.key, running);
  change(running, {});
  boot(running, repo).catch((error: unknown) => {
    giveBack(running);
    change(running, { stage: 'failed', error: error instanceof Error ? error.message : String(error) });
  });
}

export function stopSpace(key: RepoKey): void {
  const running = spaces.get(key);
  if (!running) return;
  change(running, { stage: 'stopped', page: undefined, busy: [] });
  spaces.delete(key);
  clearTimeout(running.leaving);
  running.asked?.(null);
  running.shell?.interrupt();
  running.shell?.dispose();
  giveBack(running);
}

/* ------------------------------------------------------- the page ------------------------------------------------- */

const visitor = `v${Math.random().toString(36).slice(2, 10)}`;
const fieldOf = (running: Running, id: number): Field | undefined =>
  running.app.page?.components.find((field) => field.id === id);

function push(running: Running, listener: number): void {
  const heard = running.app.page?.listeners[listener];
  if (!heard) return;
  const event: Event = {
    id: ++events,
    listener,
    visitor,
    values: heard.inputs.map((id) => fieldOf(running, id)?.value ?? null)
  };
  running.open.set(event.id, listener);
  change(running, { busy: [...running.app.busy, ...heard.outputs], error: undefined });
  if (running.asked) {
    const { asked } = running;
    running.asked = undefined;
    asked(event);
  } else running.queue.push(event);
}

/** Something happened to a component: a click, Enter in a field, another value. */
export function act(key: RepoKey, source: number, trigger: string): void {
  const running = spaces.get(key);
  running?.app.page?.listeners.forEach((one, i) => {
    if (one.source === source && one.trigger === trigger) push(running, i);
  });
}
const patchFields = (running: Running, patches: Map<number, Partial<Field>>): void => {
  const { page } = running.app;
  if (!page) return;
  const components = page.components.map((field) =>
    patches.has(field.id) ? { ...field, ...patches.get(field.id) } : field
  );
  change(running, { page: { ...page, components } });
};
export function setField(key: RepoKey, id: number, value: Value): void {
  const running = spaces.get(key);
  if (running) patchFields(running, new Map([[id, { value }]]));
}

/** What `public/py/stack/gradio` asks of its page. */
export const gradio: GradioCall = (name, payload, { volume, onEnd }) => {
  const running = [...spaces.values()].find((one) => one.volume === volume);
  if (!running) return null;
  switch (name) {
    case 'launch': {
      const page = payload as Page;
      change(running, { stage: 'running', page });
      page.listeners.forEach((one, i) => one.trigger === 'load' && push(running, i));
      return true;
    }
    case 'next':
      return (
        running.queue.shift() ??
        new Promise((resolve) => {
          running.asked = resolve;
          onEnd('interrupt', () => resolve(null));
        })
      );
    case 'emit': {
      const { values } = payload as { values: Record<string, Partial<Field>> };
      patchFields(running, new Map(Object.entries(values).map(([id, patch]) => [Number(id), patch])));
      return true;
    }
    case 'toast':
      change(running, { error: (payload as { message: string }).message });
      return true;
    case 'done': {
      const { id, error } = payload as { id: number; error?: string };
      const listener = running.open.get(id) ?? -1;
      running.open.delete(id);
      const left = [...running.open.values()].flatMap(
        (one) => running.app.page?.listeners[one].outputs ?? []
      );
      change(running, { busy: left, ...(error && { error }) });
      if (!error)
        running.app.page?.listeners.forEach(
          (one, i) => one.trigger === `after:${listener}` && push(running, i)
        );
      return true;
    }
  }
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const appOf = (key: RepoKey): App | undefined => spaces.get(key)?.app;
export const useApp = (key: RepoKey): App | undefined => useSyncExternalStore(subscribe, () => appOf(key));

/** Somebody looks at the page: the container wakes up, and sleeps a while after the last one has left. */
export function visit(key: RepoKey): () => void {
  const repo = repos.get().byKey[key];
  if (repo) startSpace(repo);
  const running = spaces.get(key);
  if (running) {
    running.watchers++;
    clearTimeout(running.leaving);
  }
  return () => {
    const now = spaces.get(key);
    if (!now || --now.watchers > 0) return;
    now.leaving = setTimeout(() => stopSpace(key), SLEEP_MS);
  };
}
