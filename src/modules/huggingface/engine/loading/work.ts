import { useSyncExternalStore } from 'react';
import { BrainError } from '@/brain';
import { hash } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { setMeta } from '../card';
import { me, owns } from '../me';
import { uploadFolder } from '../push';
import { settled } from '../repos';
import { findRepo } from '../state';
import { lookUp } from '../endpoints/kinds';
import { packagesOf } from '../endpoints/packages';
import { start as startContainer } from '../endpoints/runner';
import { isCode, TOO_BIG } from './need';
import { askPlan } from './plan';
import type { ServeCall } from '@/contracts/hub';
import type { ShellSession } from '@/contracts/runtime';
import type { RepoRecord } from '../types';
import type { Peek, Plan, Try } from './plan';

/**
 * Makes a model with an architecture of its own loadable: Claude reads the code, Python on this device builds the files and
 * tries them on the weights, and only what worked is shown to whoever asked. Nothing is in the repository before they say so.
 */
export interface MadeFile {
  path: string;
  size: number;
  /** Null: numbers, or too long to show. */
  text: string | null;
  /** The repository has a file of this name. */
  changed: boolean;
}
export interface Result {
  kind: 'text' | 'other';
  params: number;
  tensors: number;
  /** Measured on `sample`, in nats a token, and what guessing at random would give. */
  loss?: number;
  chance?: number;
  sample?: string;
  prompt: string;
  text: string;
  files: MadeFile[];
}
export type Stage =
  'opening' | 'reading' | 'writing' | 'trying' | 'code' | 'done' | 'saving' | 'saved' | 'failed';
export interface Job {
  id: string;
  head: string;
  stage: Stage;
  /** Real time, for the seconds on the screen. */
  since: number;
  tries: number;
  /** What did not work the last time. */
  problem?: string;
  /** The file Claude reads. */
  reads?: string;
  weights?: string;
  result?: Result;
  pull?: string;
  log: string;
}

const MOST_TRIES = 6;
/** Trying again is of no use: other code is needed. */
class OtherCode extends Error {}
/** Python calls code that was only pasted pasted-1.py; nobody else knows that name. */
const isPasted = (path: string | null): boolean => !!path?.startsWith('pasted-');
const jobs = new Map<string, Job>();
const watchers = new Set<() => void>();
const stops = new Map<string, AbortController>();

function show(id: string, patch: Partial<Job>): void {
  const now = jobs.get(id);
  if (!now) return;
  const stage = patch.stage && patch.stage !== now.stage;
  jobs.set(id, { ...now, ...patch, ...(stage && { since: performance.now() }) });
  for (const watcher of [...watchers]) watcher();
}
const subscribe = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const useJob = (id: string): Job | undefined => useSyncExternalStore(subscribe, () => jobs.get(id));

/* ------------------------------------------------------ the bench ---------------------------------------------------- */

/** Python that waits for orders. One interpreter for all attempts: loading the libraries is what takes time. */
class Bench {
  readonly volume: string;
  private shell?: ShellSession;
  private asks?: (event: unknown) => void;
  private queue: { id: number; kind: string; body: unknown }[] = [];
  private open = new Map<number, { ok: (value: unknown) => void; no: (error: Error) => void }>();
  private count = 0;
  private ended?: string;
  private over: Promise<unknown> = Promise.resolve();

  constructor(
    id: string,
    private readonly say: (text: string) => void
  ) {
    this.volume = `loadable_${hash(id).toString(36)}`;
    benches.set(this.volume, this);
  }

  async start(repo: RepoRecord, extra: string[]): Promise<void> {
    const runtime = tryService('runtime');
    if (!runtime) throw new Error('Python is not available here.');
    await vfs.removeVolume(this.volume);
    for (const { path, nominal, size } of repo.files)
      if (!nominal && (size < 5_000_000 || /\.(safetensors|bin|pt|pth|ckpt|json|model|txt)$/i.test(path)))
        await vfs.write(this.volume, `/repository/${path}`, await vfs.read(repo.volume, `/${path}`));
    this.shell = runtime.openShell({
      volume: this.volume,
      cwd: '/workspace',
      user: 'user',
      host: 'endpoint'
    });
    const io = { out: this.say, err: this.say, readLine: async () => '', cols: 110, rows: 40 };
    const packages = ['torch', 'transformers', 'safetensors', 'huggingface_hub', ...extra].join(' ');
    this.say(`$ pip install ${packages}\n`);
    if (await this.shell.run(`pip install -q ${packages}`, io))
      throw new Error('The packages could not be installed. This device has to be online for it.');
    this.over = this.shell
      .run('python -c "import _loadable; _loadable.main()"', io)
      .then(() =>
        this.fail('Python stopped. This device may be short of memory: close other programs and try again.')
      )
      .catch((error: unknown) => this.fail(String(error)));
  }

  ask<T>(kind: 'peek' | 'make', body: object): Promise<T> {
    return new Promise<unknown>((ok, no) => {
      if (this.ended) return no(new Error(this.ended));
      const id = ++this.count;
      this.open.set(id, { ok, no });
      this.queue.push({ id, kind, body });
      this.hand();
    }) as Promise<T>;
  }
  private hand(): void {
    const next = this.asks && this.queue.shift();
    if (!next) return;
    this.asks?.(next);
    this.asks = undefined;
  }

  serve: ServeCall = (name, payload, { onEnd }) => {
    if (name === 'next')
      return new Promise((resolve) => {
        if (this.ended) return resolve(null);
        this.asks = resolve;
        onEnd('interrupt', () => resolve(null));
        this.hand();
      });
    if (name === 'done') {
      const { id, value, error } = payload as { id: number; value?: unknown; error?: string };
      const one = this.open.get(id);
      this.open.delete(id);
      if (error === undefined) one?.ok(value);
      else one?.no(new NotYet(error));
    }
    return true;
  };

  private fail(why: string): void {
    this.ended ??= why;
    for (const { no } of this.open.values()) no(new Error(this.ended));
    this.open.clear();
  }
  /** Lets the program end by itself, so that everything it wrote is on the disk. */
  async finish(): Promise<void> {
    this.ended ??= 'finished';
    this.asks?.(null);
    await this.over;
    this.close();
  }
  close(): void {
    this.fail('stopped');
    this.asks?.(null);
    this.shell?.interrupt();
    this.shell?.dispose();
    this.shell = undefined;
  }
  async forget(): Promise<void> {
    this.close();
    benches.delete(this.volume);
    await vfs.removeVolume(this.volume);
  }
}
const benches = new Map<string, Bench>();
const benchOf = (id: string): Bench | undefined => benches.get(`loadable_${hash(id).toString(36)}`);

/** Null for the program of an endpoint: `runner.ts` talks to those. */
export const serveBench: ServeCall = (name, payload, from) =>
  benches.get(from.volume)?.serve(name, payload, from) ?? null;

/** It ran and said what is wrong. That can be repaired, everything else cannot. */
class NotYet extends Error {}

/* ------------------------------------------------------- the way ----------------------------------------------------- */

const stoppedBy = (signal: AbortSignal, id: string): boolean => signal.aborted || !jobs.has(id);

export async function makeLoadable(id: string, pasted: string[] = []): Promise<void> {
  const known = findRepo('model', id);
  if (!known || (jobs.has(id) && !/^(code|failed|saved|done)$/.test(jobs.get(id)!.stage))) return;
  stops.get(id)?.abort();
  await settled(known.key);
  const repo = findRepo('model', id) ?? known;
  const control = new AbortController();
  stops.set(id, control);
  const { signal } = control;
  jobs.set(id, { id, head: repo.head, stage: 'opening', since: performance.now(), tries: 0, log: '' });
  show(id, {});
  const say = (text: string): void => show(id, { log: ((jobs.get(id)?.log ?? '') + text).slice(-30_000) });
  await benchOf(id)?.forget();
  const bench = new Bench(id, say);
  try {
    const weights = repo.files.filter(
      ({ path, nominal }) =>
        !nominal &&
        /\.(safetensors|bin|pt|pth|ckpt)$/i.test(path) &&
        !/(training_args|optimizer|scheduler|rng_state|trainer_state)[\w.-]*$/i.test(path)
    );
    const bytes = weights.reduce((sum, { size }) => Math.max(sum, size), 0);
    if (!weights.length) throw new Error('There are no weights in this repository.');
    if (bytes > TOO_BIG)
      throw new Error(
        `${(bytes / 1e9).toFixed(1)} GB of weights are too much for the memory of this device, so nothing can be tried here.`
      );
    const code = repo.files.filter(isCode).map(({ path }) => path);
    const wanted = await Promise.all(
      code.map((path) => vfs.readText(repo.volume, `/${path}`).catch(() => ''))
    );
    await bench.start(repo, packagesOf([...wanted, ...pasted]));
    if (stoppedBy(signal, id)) return;
    show(id, { stage: 'reading' });
    const peek = await bench.ask<Peek>('peek', {
      weights: weights.map(({ path }) => path),
      code,
      pasted,
      texts: repo.files
        .filter(
          ({ path, size }) =>
            /^[\w.-]*\.json$/.test(path) && size < 20_000 && !/token|generation_config/.test(path)
        )
        .map(({ path }) => path)
    });
    if (stoppedBy(signal, id)) return;
    if (!peek.builds) {
      bench.close();
      return show(id, {
        stage: 'code',
        problem: peek.files.length
          ? `${peek.files.slice(0, 3).join(', ')} does not define a network.`
          : 'The code that built the network is not in this repository.'
      });
    }
    show(id, {
      reads: isPasted(peek.first) ? 'your code' : (peek.first ?? undefined),
      weights: peek.weights
    });
    const config = await vfs
      .readText(repo.volume, '/config.json')
      .then((text) => JSON.parse(text) as unknown)
      .catch(() => ({}));
    const result = await attempts(id, repo, peek, config, bench, signal);
    if (!result || stoppedBy(signal, id)) return;
    await bench.finish();
    result.files.push(await card(repo, result, peek, bench.volume));
    show(id, { stage: 'done', result, problem: undefined });
  } catch (error) {
    if (stoppedBy(signal, id)) return;
    bench.close();
    show(id, { stage: error instanceof OtherCode ? 'code' : 'failed', problem: said(error) });
  }
}

const said = (error: unknown): string =>
  error instanceof BrainError && error.problem === 'no_key'
    ? 'Claude reads the code for this, and it needs your key for that: Settings, Claude.'
    : error instanceof Error
      ? error.message
      : String(error);

async function attempts(
  id: string,
  repo: RepoRecord,
  peek: Peek,
  config: unknown,
  bench: Bench,
  signal: AbortSignal
): Promise<Result | null> {
  const tries: Try[] = [];
  let weak: Result | null = null;
  for (let nth = 1; nth <= MOST_TRIES; nth++) {
    show(id, { stage: 'writing', tries: nth });
    const plan: Plan = await askPlan({ id, files: repo.files.map(({ path }) => path), peek, tries }, signal);
    if (stoppedBy(signal, id)) return null;
    if (plan.kind === 'impossible') {
      // It may have given up too early, but not twice.
      if (tries.at(-1)?.plan.kind === 'impossible' || tries.length)
        throw new OtherCode(plan.why || 'This code does not build the network these weights belong to.');
      tries.push({
        plan,
        problem:
          'Look once more: compare every tensor with the definitions. Answer impossible again only if it is certain.'
      });
      continue;
    }
    show(id, { stage: 'trying' });
    try {
      const made = await bench.ask<Result>('make', { plan, config });
      const { loss = 0, chance = Infinity } = made;
      if (loss < chance * 0.93 || weak) return made;
      // It runs, but it knows no more than a coin. Mostly the numbers of the tokens are in the wrong order.
      weak = made;
      tries.push({
        plan,
        problem: `It loads and runs, but on ${JSON.stringify(made.sample)} its loss is ${loss.toFixed(2)}; guessing at random gives ${chance.toFixed(2)}. It continued ${JSON.stringify(made.prompt)} with ${JSON.stringify(made.text.slice(0, 200))}. Usually the order of the vocabulary, a start token or a constant is wrong then. If you are sure that everything is as in the training, give the same answer again: it may simply have learned little.`
      });
      show(id, {
        problem: 'It loads, but guesses no better than chance. Claude checks the tokenizer once more.'
      });
    } catch (error) {
      if (!(error instanceof NotYet)) throw error;
      tries.push({ plan, problem: error.message });
      show(id, { problem: error.message });
    }
  }
  if (weak) return weak;
  throw new Error(
    `Claude has not found a way to load it in ${MOST_TRIES} attempts. The last one ended with: ${tries.at(-1)?.problem.split('\n').at(-1)?.slice(0, 400)}`
  );
}

const readable = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n);

/** What the Hub reads about a model stands at the top of its card. The words of the owner below it are left alone. */
async function card(repo: RepoRecord, result: Result, peek: Peek, volume: string): Promise<MadeFile> {
  const text = result.kind === 'text';
  const name = repo.id.split('/')[1];
  const before = repo.readme?.trim() ? repo.readme : '';
  const body =
    before ||
    `# ${name}

A ${readable(result.params)} parameter ${text ? 'language model' : 'network'} with an architecture of its own${isPasted(peek.first) ? '' : `, trained with \`${peek.first}\``}.

${
  text
    ? `\`\`\`python
from transformers import pipeline

pipe = pipeline("text-generation", model="${repo.id}", trust_remote_code=True)
print(pipe(${JSON.stringify(result.prompt)}, max_new_tokens=60)[0]["generated_text"])
\`\`\`
`
    : `\`handler.py\` answers requests like this one:

\`\`\`json
${result.prompt}
\`\`\`
`
}`;
  const tags = [...new Set([...repo.meta.tags, 'custom_code'])];
  const next = setMeta(body, {
    ...(text && { library_name: 'transformers' }),
    ...(text ? { pipeline_tag: 'text-generation' } : {}),
    tags
  });
  await vfs.write(volume, '/made/README.md', next);
  return { path: 'README.md', size: new Blob([next]).size, text: next, changed: !!before };
}

export function stopMaking(id: string): void {
  stops.get(id)?.abort();
  jobs.delete(id);
  for (const watcher of [...watchers]) watcher();
  void benchOf(id)?.forget();
}

export const mayCommit = (id: string): boolean => {
  const repo = findRepo('model', id);
  return !!repo && owns(repo.owner);
};

/** Into the repository, as a commit or as a pull request that can be looked at. */
export async function saveMade(id: string, createPr: boolean): Promise<void> {
  const job = jobs.get(id);
  const bench = benchOf(id);
  if (job?.stage !== 'done' || !job.result || !bench || !me()) return;
  show(id, { stage: 'saving' });
  const { result, reads } = job;
  const message =
    result.kind === 'text' ? 'Add code and config to load it with transformers' : 'Add handler.py';
  const done = await uploadFolder({
    repoId: id,
    type: 'model',
    volume: bench.volume,
    dir: '/made',
    message,
    body: `Written by Claude from ${reads === 'your code' ? 'the training script' : `\`${reads}\``} and tried on the weights before it was committed: all ${result.tensors} tensors are used. The weights are unchanged.`,
    createPr
  }).catch((error: unknown) => ({ ok: false as const, error: String(error) }));
  if (!done.ok) return show(id, { stage: 'done', problem: done.error });
  if (createPr && done.pull) return show(id, { stage: 'saved', pull: done.pull, problem: undefined });
  stopMaking(id);
  // Whoever has come this far wants to talk to it next.
  const found = await lookUp(id);
  if (found.ok && found.model.kind === 'computes') void startContainer(found.model).catch(() => undefined);
}
