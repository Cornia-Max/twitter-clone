import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { provide, tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { registerPythonHost } from '@/modules/runtime/python';
import { accountsOf, currentAccount } from '@/world/accounts';
import { deliverEmail } from '@/world/comms';
import { fromBase64 } from '../../colab/engine/helpers';
import { deleteKey, entityOf, SERVICE, wandb, wandbKeys } from './state';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { TrackedRun } from '@/contracts/hub';
import type { SimAccount } from '@/contracts/identity';

/** A picture, table or sound of a run. The file is on the disk of the run, under `path`. */
export interface Media {
  key: string;
  step: number;
  path: string;
  kind: string;
  caption?: string;
}

/** What the site keeps of a run besides what its owner's other tools see. */
export interface Kept extends TrackedRun {
  media?: Media[];
  /** Per metric: how many values came, and that every n-th of them is kept. */
  pace: Record<string, { seen: number; every: number }>;
  /** The highest step so far: a run that is resumed goes on from here. */
  step: number;
  /** The last word of the script, which is when a run ended that nobody finished. */
  heardAt: Ms;
}

export const recorded = createSlice('notebooks_wandb_runs', () => ({ items: {} as Record<Id, Kept> }));

/** Values of one metric that a chart can use, and of all runs together. */
const PER_METRIC = 500;
const ALL_VALUES = 40_000;
const METRICS = 200;
const MEDIA = 200;

export const diskOf = (id: Id): string => `wandb_${id}`;
const page = (run: Pick<TrackedRun, 'entity' | 'project' | 'id'>): string =>
  `https://wandb.ai/${run.entity}/${run.project}/runs/${run.id}`;

/* ------------------------------------------------------- keys ----------------------------------------------------- */

function accountFor(key: string): SimAccount | null {
  const item = wandbKeys.get().items.find((entry) => entry.key === key);
  if (!item) return null;
  const all = accountsOf(SERVICE);
  return all.find(({ id }) => id === item.accountId) ?? currentAccount(SERVICE) ?? all[0] ?? null;
}
function signedIn(key: string): SimAccount {
  const account = accountFor(key);
  if (!account) throw new Error('user is not logged in');
  return account;
}
export function viewer(key: string): { username: string; name: string } | null {
  const account = accountFor(key);
  return account && { username: entityOf(account), name: account.displayName };
}

/* ------------------------------------------------------- runs ----------------------------------------------------- */

const FIRST =
  'amber autumn azure balmy blooming breezy bright brisk celestial clear cool cosmic crimson dainty dark dazzling deep distant divine dry dutiful eager earnest effortless electric fallen fancy feasible firm fluent fresh frosty generous gentle giddy glad glamorous glorious glowing golden graceful grateful happy hardy hearty helpful honest icy jumping kind laced likely lilac lively logical lucky lunar magic major mild misty morning neat noble northern olive peach pious pleasant polar polished pretty prime proud quiet radiant rare restful revived robust rosy rural sage scarlet serene silver skilled smart snowy soft solar spring stellar still stoic sunny super swept swift toasty treasured tough trim twilight unique upbeat valiant vague vibrant visionary vital vivid wandering warm whole wild winter wise wobbly woven young zany'.split(
    ' '
  );
const SECOND =
  'armadillo aardvark breeze bee bird blaze brook bush butterfly capybara cherry cloud darkness deluge dew dragon dream durian dust eon elevator energy field fire firebrand firefly flower fog forest frog frost glade glitter grass hill haze jazz lake leaf lion meadow microwave monkey moon morning mountain night oath paper pine planet plant plasma pond rain resonance river salad sea serenity shadow shape silence sky smoke snow snowball snowflake sound spaceship star sun sunset surf terrain thunder totem tree universe valley violet voice vortex water waterfall wave wildflower wind wood yogurt'.split(
    ' '
  );

interface Asked {
  key: string;
  entity?: string | null;
  project: string;
  id: string;
  name?: string | null;
  group?: string | null;
  notes?: string | null;
  tags?: string[];
  config?: Record<string, unknown>;
  resume?: string | boolean | null;
  about?: Record<string, unknown>;
  startedAt?: Ms;
}

/** 'optim.lr' for what is inside something else, the way the site names its columns. */
function flat(value: Record<string, unknown>, before = ''): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value)) {
    const name = before + key;
    if (item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length)
      Object.assign(out, flat(item as Record<string, unknown>, `${name}.`));
    else
      out[name] =
        item === null || ['string', 'number', 'boolean'].includes(typeof item)
          ? (item as string)
          : JSON.stringify(item);
  }
  return out;
}

function open(asked: Asked, machineId?: Id): Kept {
  const account = signedIn(asked.key);
  const entity = entityOf(account);
  if (asked.entity && asked.entity !== entity)
    throw new Error(`entity ${asked.entity} not found during upsertBucket`);
  const project = asked.project.slice(0, 128);
  if (/[/\\#?%:]/.test(project))
    throw new Error(`Invalid project name '${project}': cannot contain characters '/,\\,#,?,%,:'`);
  const { items } = recorded.get();
  const known = items[asked.id];
  const mine = known?.entity === entity && known.project === project ? known : undefined;
  if (known && !mine) throw new Error(`run ID ${asked.id} is in use`);
  const goesOn = asked.resume && asked.resume !== 'never';
  if (asked.resume === 'must' && !mine)
    throw new Error(
      `You provided an invalid value for the \`resume\` argument. The value 'must' is not a valid option for resuming a run (${entity}/${project}/${asked.id}) that does not exist.`
    );
  if (asked.resume === 'never' && mine)
    throw new Error(
      `You provided an invalid value for the \`resume\` argument. The value 'never' is not a valid option for resuming a run (${entity}/${project}/${asked.id}) that already exists.`
    );
  const now = clock.now();
  const before = Object.values(items).filter(
    (run) => run.entity === entity && run.project === project
  ).length;
  const dice = rng(`wandb:${asked.id}`);
  const run: Kept =
    goesOn && mine
      ? { ...mine, finishedAt: undefined }
      : {
          id: asked.id,
          entity,
          project,
          name: `${dice.pick(FIRST)}-${dice.pick(SECOND)}-${mine ? before : before + 1}`,
          config: {},
          state: 'running',
          startedAt: asked.startedAt ?? now,
          history: [],
          summary: {},
          pace: {},
          step: -1,
          heardAt: now
        };
  const { name, group, notes, tags } = asked;
  const next: Kept = {
    ...run,
    ...(name && { name }),
    ...(group && { group }),
    ...(asked.about && { about: asked.about }),
    ...(machineId && { machineId }),
    config: { ...run.config, ...flat(asked.config ?? {}) },
    state: 'running',
    heardAt: now
  };
  if (!goesOn && mine) void vfs.removeVolume(diskOf(asked.id));
  recorded.set((s) => void (s.items[asked.id] = next));
  wandb.set((s) => {
    if (!s.projects.some((item) => item.name === project))
      s.projects.push({ name: project, description: '', visibility: 'private', createdAt: now });
    if (notes || tags?.length) {
      const note = s.runs[asked.id];
      s.runs[asked.id] = { ...note, ...(notes && { notes }), ...(tags?.length && { tags }) };
    }
  });
  return next;
}

/** A row as the library writes it: `_step`, `_runtime` in seconds, and what was logged. */
type Row = Record<string, unknown> & { _step: number; _runtime: number };

function thin(run: Kept, metric: string): void {
  let n = 0;
  run.pace[metric].every *= 2;
  for (const row of run.history) if (metric in row.values && n++ % 2) delete row.values[metric];
}

function take(run: Kept, rows: Row[]): void {
  for (const row of rows) {
    const { _step: step, _runtime: seconds, ...rest } = row;
    const values: Record<string, number> = {};
    for (const [key, value] of Object.entries(rest))
      for (const item of Array.isArray(value) ? value : [value]) {
        const file = item as { _type?: string; path?: string; caption?: string } | null;
        if (file?._type?.endsWith('-file') && file.path)
          (run.media ??= []).push({
            key,
            step,
            path: file.path,
            kind: file._type.slice(0, -5),
            ...(file.caption && { caption: String(file.caption) })
          });
      }
    if (run.media && run.media.length > MEDIA) run.media = run.media.slice(-MEDIA);
    const numbers = Object.fromEntries(
      Object.entries(rest).filter(([, value]) => !(value as { _type?: string } | null)?._type)
    );
    for (const [name, value] of Object.entries(flat(numbers))) {
      if (name.startsWith('_') || typeof value !== 'number') continue;
      if (!run.pace[name]) {
        if (Object.keys(run.pace).length >= METRICS) continue;
        run.pace[name] = { seen: 0, every: 1 };
      }
      const pace = run.pace[name];
      if (pace.seen++ % pace.every === 0) values[name] = value;
    }
    if (Object.keys(values).length)
      run.history.push({ step, at: Math.round(run.startedAt + seconds * 1000), values });
    run.step = Math.max(run.step, step);
  }
  for (const [name, pace] of Object.entries(run.pace))
    if (pace.seen / pace.every > PER_METRIC) thin(run, name);
  run.history = run.history.filter(({ values }) => Object.keys(values).length);
}

const valuesOf = (run: TrackedRun): number =>
  run.history.reduce((sum, { values }) => sum + Object.keys(values).length, 0);

/** The oldest finished runs get coarser first, so that the newest stay sharp and the world stays small. */
function makeRoom(items: Record<Id, Kept>): void {
  const all = Object.values(items).sort((a, b) => a.startedAt - b.startedAt);
  let total = all.reduce((sum, run) => sum + valuesOf(run), 0);
  for (const run of all) {
    while (
      total > ALL_VALUES &&
      run.state !== 'running' &&
      valuesOf(run) > 40 * Object.keys(run.pace).length
    ) {
      total -= valuesOf(run);
      for (const name of Object.keys(run.pace)) thin(run, name);
      run.history = run.history.filter(({ values }) => Object.keys(values).length);
      total += valuesOf(run);
    }
    if (total <= ALL_VALUES) return;
  }
}

interface News {
  key: string;
  id: string;
  rows?: Row[];
  config?: Record<string, unknown>;
  summary?: Record<string, unknown>;
  name?: string;
  /** What the program printed since the last time. */
  output?: string;
  files?: { path: string; data: string }[];
}

const plainSummary = (summary: Record<string, unknown>): Record<string, string | number> =>
  Object.fromEntries(
    Object.entries(
      flat(
        Object.fromEntries(
          Object.entries(summary).filter(([, v]) => !(v as { _type?: string } | null)?._type)
        )
      )
    ).filter(
      (entry): entry is [string, string | number] =>
        !entry[0].startsWith('_') && entry[1] !== null && typeof entry[1] !== 'boolean'
    )
  );

/** News of one run arrives faster than a disk writes: one after the other. */
const writing = new Map<Id, Promise<void>>();
function write(id: Id, output: string | undefined, files: News['files'] = []): Promise<void> {
  const job = (writing.get(id) ?? Promise.resolve()).then(async () => {
    for (const { path, data } of files) await vfs.write(diskOf(id), `/${path}`, fromBase64(data));
    if (output) await vfs.append(diskOf(id), '/output.log', output);
  });
  const settled = job.catch(() => undefined);
  writing.set(id, settled);
  void settled.then(() => writing.get(id) === settled && writing.delete(id));
  return job;
}

async function log({ key, id, rows = [], config, summary, name, output, files }: News): Promise<void> {
  signedIn(key);
  // Deleted while the script goes on: the site takes no more of it.
  if (!recorded.get().items[id]) return;
  recorded.set((s) => {
    const run = s.items[id];
    take(run, rows);
    if (config) run.config = { ...run.config, ...flat(config) };
    if (summary) run.summary = { ...run.summary, ...plainSummary(summary) };
    if (name) run.name = name;
    run.state = 'running';
    run.finishedAt = undefined;
    run.heardAt = clock.now();
  });
  await write(id, output, files);
}

function end(id: Id, state: 'finished' | 'failed' | 'crashed', at: Ms = clock.now()): void {
  recorded.set((s) => {
    const run = s.items[id];
    if (run?.state !== 'running') return;
    run.state = state;
    run.finishedAt = Math.max(at, run.startedAt);
    makeRoom(s.items);
  });
}

function alert({ key, id, title, text, level }: News & { title: string; text: string; level: string }): void {
  const account = signedIn(key);
  const run = recorded.get().items[id];
  if (!run || !account.email) return;
  const address = page(run);
  deliverEmail({
    from: { name: 'Weights & Biases', email: 'no-reply@wandb.com' },
    to: { name: account.displayName, email: account.email },
    subject: `[${level}] ${title}`,
    text: `${text}\n\nSent by the run ${run.name} in ${run.entity}/${run.project}\n${address}`,
    brand: 'wandb',
    category: 'updates'
  });
}

export function removeRuns(ids: readonly Id[]): void {
  recorded.set((s) => {
    for (const id of ids) delete s.items[id];
  });
  wandb.set((s) => {
    for (const id of ids) delete s.runs[id];
  });
  for (const id of ids) void vfs.removeVolume(diskOf(id)).catch(() => undefined);
}

/** A project goes with everything in it. */
export function removeProject(name: string, runs: readonly Id[]): void {
  removeRuns(runs);
  wandb.set((s) => {
    s.projects = s.projects.filter((project) => project.name !== name);
    delete s.views[name];
  });
}

/* -------------------------------------------------- `wandb sync` -------------------------------------------------- */

const jsonLines = (text: string): Row[] =>
  text.split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line) as Row] : [];
    } catch {
      return [];
    }
  });

interface Offline extends Omit<Asked, 'key'> {
  exitCode: number | null;
}

async function sync(key: string, from: { volume: string; dir: string; machineId?: Id }): Promise<TrackedRun> {
  const store = (await vfs.list(from.volume, from.dir)).find(({ path }) => path.endsWith('.wandb'));
  if (!store) throw new Error(`Path '${from.dir}' does not contain a .wandb file`);
  const read = (name: string): Promise<string> =>
    vfs.readText(from.volume, `${from.dir}/files/${name}`).catch(() => '');
  const json = async (name: string): Promise<Record<string, unknown>> =>
    JSON.parse((await read(name)) || '{}') as Record<string, unknown>;
  const { exitCode, ...run } = JSON.parse(await vfs.readText(from.volume, store.path)) as Offline;
  const about = await json('wandb-metadata.json');
  open({ ...run, key, about }, from.machineId);
  const rows = jsonLines(await read('wandb-history.jsonl'));
  const summary = await json('wandb-summary.json');
  await log({ key, id: run.id, rows, summary, output: await read('output.log') });
  for (const { path } of recorded.get().items[run.id].media ?? [])
    await vfs
      .copy(from.volume, `${from.dir}/files/${path}`, diskOf(run.id), `/${path}`)
      .catch(() => undefined);
  const seconds = Number(summary._runtime ?? rows.at(-1)?._runtime ?? 0);
  end(run.id, exitCode ? 'failed' : 'finished', (run.startedAt ?? 0) + 1000 * seconds);
  return recorded.get().items[run.id];
}

/* ------------------------------------------------------ the site -------------------------------------------------- */

const runsOf = (entity: string | undefined): TrackedRun[] =>
  Object.values(recorded.get().items)
    .filter((run) => run.entity === entity)
    .sort((a, b) => a.startedAt - b.startedAt);

/** Keys somebody found in public can be recognised, and withdrawn for their owner. */
function startIssuer(): Unsubscribe[] {
  let withdraw: Unsubscribe | undefined;
  const register = (): void => {
    withdraw ??= tryService('security')?.issuer({
      id: 'wandb',
      name: 'Weights & Biases',
      looksLike: /^wandb_v1_[A-Za-z0-9]{77}$/,
      check: async (secret) => {
        const owner = viewer(secret);
        return owner && { label: `the Weights & Biases key of ${owner.username}`, can: ['read', 'write'] };
      },
      revoke(secret) {
        const known = wandbKeys.get().items.find(({ key }) => key === secret);
        if (known) deleteKey(known.id);
        return !!known;
      }
    });
  };
  // The service that looks for them starts after this module.
  register();
  return [bus.on('world.booted', register), () => withdraw?.()];
}

export function startCloud(): Unsubscribe[] {
  const me = (): string | undefined => {
    const account = currentAccount(SERVICE);
    return account ? entityOf(account) : undefined;
  };
  provide('wandb', { viewer, sync, runs: (entity = me()) => runsOf(entity) });
  void recorded.ready.then(() => {
    for (const run of Object.values(recorded.get().items)) end(run.id, 'crashed', run.heardAt);
  });
  return [
    ...startIssuer(),
    registerPythonHost<{ key: string }>('wandb.viewer', ({ key }) => viewer(key)),
    registerPythonHost<Asked>('wandb.start', (asked, { host, onEnd }) => {
      const run = open(asked, host.machineId);
      onEnd('exit', () => end(run.id, 'crashed'));
      return { entity: run.entity, name: run.name, step: run.step + 1, summary: run.summary, url: page(run) };
    }),
    registerPythonHost<News>('wandb.log', log),
    registerPythonHost<{ key: string; project: string }>('wandb.runs', ({ key, project }) =>
      runsOf(entityOf(signedIn(key)))
        .filter((run) => run.project === project)
        .map((run) => ({
          id: run.id,
          entity: run.entity,
          project,
          name: wandb.get().runs[run.id]?.name ?? run.name,
          state: run.state,
          config: run.config,
          summary: run.summary,
          history: run.history,
          url: page(run)
        }))
    ),
    registerPythonHost<News & { exitCode: number }>('wandb.finish', async ({ exitCode, ...news }) => {
      await log(news);
      end(news.id, exitCode ? 'failed' : 'finished');
    }),
    registerPythonHost<News & { title: string; text: string; level: string }>('wandb.alert', alert)
  ];
}
