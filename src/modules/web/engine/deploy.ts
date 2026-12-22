import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { deliverEmail } from '@/world/comms';
import { currentAccount } from '@/world/accounts';
import { money } from '@/world/money';
import type {} from '@/contracts/events';
import { BuildLog, outputSize } from './builder/output';
import { BuildError, SourceTree } from './builder/source';
import { changedEnv, envFor, systemEnv } from './env';
import { forgetManifest } from './routes';
import { runtimeLogs, siteStorage, traffic, web } from './state';
import { cleanDomain } from './tlds';
import type { BuildOutput } from './builder/output';
import type { Deployment, HostingProject, WebService } from '@/contracts/web';
import type { Id, Ms } from '@/contracts/common';

/** Hosting projects and the life of a deployment: queued, building, then ready or error. */

const KEEP_DEPLOYMENTS = 15;

/* ------------------------------------------------------ projects -------------------------------------------------- */

const slug = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'project';

const SUFFIXES =
  'alpha beta gamma delta sigma theta kappa omega rho tau phi psi one two three four five six seven eight nine ten black blue brown green gray lime mocha orange pink red ruby sable sand silver snowy steel swart taupe topaz umber virid weld wine woad xi zeta'.split(
    ' '
  );

/** Short and common names are long gone on vercel.app; the platform then adds a word or two. */
function freeHost(name: string): string {
  const taken = new Set(Object.values(web.get().projects).map(({ defaultHost }) => defaultHost));
  const r = rng(`host:${name}:${clock.now()}`);
  const plain = `${name}.vercel.app`;
  if (name.length > 13 && !taken.has(plain)) return plain;
  for (;;) {
    const host = `${name}-${r.sample(SUFFIXES, r.chance(0.5) ? 2 : 1).join('-')}.vercel.app`;
    if (!taken.has(host)) return host;
  }
}

export function createProject(input: {
  name: string;
  volume: string;
  root?: string;
  framework?: string;
}): HostingProject {
  const names = new Set(Object.values(web.get().projects).map(({ name }) => name));
  const base = slug(input.name);
  let name = base;
  for (let i = 2; names.has(name); i++) name = `${base}-${i}`;
  const project: HostingProject = {
    id: newId('prj'),
    name,
    volume: input.volume,
    root: input.root ?? '/',
    defaultHost: freeHost(name),
    domains: [],
    deployments: [],
    env: {},
    createdAt: clock.now(),
    framework: input.framework ?? 'auto'
  };
  web.set((s) => void (s.projects[project.id] = project));
  return web.get().projects[project.id];
}

export function updateProject(id: Id, patch: Parameters<WebService['updateProject']>[1]): void {
  web.set((s) => {
    const project = s.projects[id];
    if (!project) return;
    Object.assign(project, patch, patch.name ? { name: slug(patch.name) } : {});
  });
}

export function setEnv(id: Id, change: Parameters<WebService['setEnv']>[1]): void {
  const project = web.get().projects[id];
  if (project) updateProject(id, changedEnv(project, change));
}

export async function removeProject(id: Id): Promise<void> {
  const project = web.get().projects[id];
  if (!project) return;
  for (const { id: deployment } of project.deployments) stopped.add(deployment);
  web.set((s) => {
    delete s.projects[id];
    for (const { id: deployment } of project.deployments) delete s.deployedEnv[deployment];
  });
  runtimeLogs.set((s) => void delete s.byProject[id]);
  traffic.set((s) => void delete s.byProject[id]);
  siteStorage.set((s) => {
    for (const host of [project.defaultHost, ...project.domains.map(({ name }) => name)]) {
      delete s.local[`https://${host}`];
      delete s.cookies[host];
    }
  });
  for (const deployment of project.deployments) await dropFiles(deployment);
}

const dropFiles = async ({ volume, sourceVolume }: Deployment): Promise<void> => {
  forgetManifest(volume);
  await vfs.removeVolume(volume);
  if (sourceVolume) await vfs.removeVolume(sourceVolume);
};

export function addDomain(projectId: Id, input: string, redirect?: string): void {
  const name = input.trim().toLowerCase().startsWith('www.')
    ? `www.${cleanDomain(input)}`
    : cleanDomain(input);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error(`"${input}" is not a valid domain name.`);
  web.set((s) => {
    const project = s.projects[projectId];
    if (!project) return;
    // A domain belongs to one project at a time.
    for (const other of Object.values(s.projects))
      if (other.id !== projectId) other.domains = other.domains.filter((d) => d.name !== name);
    const existing = project.domains.find((d) => d.name === name);
    if (existing) existing.redirect = redirect;
    else project.domains.push({ name, verified: false, addedAt: clock.now(), ...(redirect && { redirect }) });
  });
}

export function removeDomain(projectId: Id, name: string): void {
  web.set((s) => {
    const project = s.projects[projectId];
    if (project)
      project.domains = project.domains
        .filter((d) => d.name !== name)
        .map((d) => (d.redirect === name ? { ...d, redirect: undefined } : d));
  });
}

/* ----------------------------------------------------- deployments ------------------------------------------------ */

const stopped = new Set<Id>();
const waiting = new Map<Id, Promise<Deployment>>();

const find = (projectId: Id, id: Id): Deployment | undefined =>
  web.get().projects[projectId]?.deployments.find((d) => d.id === id);

function patch(projectId: Id, id: Id, change: (d: Deployment, project: HostingProject) => void): void {
  web.set((s) => {
    const project = s.projects[projectId];
    const deployment = project?.deployments.find((d) => d.id === id);
    if (project && deployment) change(deployment, project);
  });
}

function owner(): string {
  const account = currentAccount('vercel');
  return slug(account?.username ?? account?.email?.split('@')[0] ?? account?.displayName ?? 'hobby').slice(
    0,
    24
  );
}

export async function deploy(
  projectId: Id,
  message: string,
  opts: Parameters<WebService['deploy']>[2] = {}
): Promise<Deployment> {
  const project = web.get().projects[projectId];
  if (!project) throw new Error('Project not found.');
  const id = newId('dpl');
  const again = opts.redeployOf ? find(projectId, opts.redeployOf) : undefined;
  const sourceVolume = `src_${id}`;
  const from = again?.sourceVolume;
  const tree = opts.files
    ? SourceTree.of(opts.files, project.root)
    : await SourceTree.load(from ?? project.volume, from ? '/' : project.root);
  await tree.save(sourceVolume);

  const deployment: Deployment = {
    id,
    createdAt: clock.now(),
    status: 'queued',
    commit: opts.commit ?? again?.commit,
    branch: opts.branch ?? again?.branch,
    ...(opts.by && { by: opts.by }),
    message,
    log: [],
    volume: `dep_${id}`,
    sourceVolume,
    target: opts.target ?? 'production',
    host: `${project.name.slice(0, 40)}-${hash(id).toString(36).padStart(7, '0')}${hash(`${id}x`).toString(36).slice(0, 2)}-${owner()}.vercel.app`
  };
  web.set((s) => {
    s.projects[projectId]?.deployments.unshift(deployment);
    s.deployedEnv[id] = envFor(project, deployment.target);
  });
  const dropped = web.get().projects[projectId]?.deployments.slice(KEEP_DEPLOYMENTS) ?? [];
  if (dropped.length) {
    web.set((s) => {
      const target = s.projects[projectId];
      const gone = new Set(dropped.filter((d) => d.id !== target.productionId).map((d) => d.id));
      target.deployments = target.deployments.filter((d) => !gone.has(d.id));
      for (const old of gone) delete s.deployedEnv[old];
    });
    for (const old of dropped) if (old.id !== project.productionId) await dropFiles(old);
  }
  return build(projectId, id);
}

/** One build at a time per account, like the free plan: the rest wait as "queued". */
let slot: Promise<unknown> = Promise.resolve();

function build(projectId: Id, id: Id): Promise<Deployment> {
  const running = waiting.get(id);
  if (running) return running;
  const mine = slot
    .catch(() => undefined)
    .then(() => runDeployment(projectId, id))
    .finally(() => waiting.delete(id));
  slot = mine;
  waiting.set(id, mine);
  return mine;
}

/** What the player pays Vercel for right now. */
const planNow = (): 'hobby' | 'pro' =>
  Object.values(money.get().subscriptions).some((s) => s.ref === 'vercel:pro' && s.status !== 'canceled')
    ? 'pro'
    : 'hobby';

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/**
 * Compiles as fast as the machine allows and prints the log at the pace of a real build machine. The pace is anchored
 * to the moment the build began, so a build interrupted by a reload picks up where the clock says it should be.
 */
async function runDeployment(projectId: Id, id: Id): Promise<Deployment> {
  const deployment = find(projectId, id);
  if (!deployment || stopped.has(id)) return deployment ?? Promise.reject(new Error('Deployment canceled.'));
  const r = rng(id);
  const resumed = deployment.status === 'building';
  const queued = r.int(900, 2600);
  const begin = resumed ? (deployment.log[0]?.at ?? deployment.createdAt) : clock.now() + queued;
  const queue: { at: Ms; line: string }[] = [];
  let cursor = begin;
  const push = (wait: number, line: string): void => {
    cursor += wait * r.float(0.7, 1.35);
    queue.push({ at: Math.round(cursor), line });
  };
  patch(projectId, id, (d) => {
    d.status = 'building';
    d.log = [];
  });

  const source = await SourceTree.load(deployment.sourceVolume!);
  const env = {
    ...web.get().deployedEnv[id],
    ...systemEnv(web.get().projects[projectId], deployment)
  };
  push(0, 'Running build in Washington, D.C., USA (East) – iad1');
  push(20, 'Build machine configuration: 2 cores, 8 GB');
  if (deployment.by) push(10, `Deployment created by ${deployment.by}`);
  if (deployment.commit)
    push(300, `Cloning ${deployment.branch ?? 'main'} (Commit: ${deployment.commit.slice(0, 7)})`);
  else {
    push(500, 'Retrieving list of deployment files...');
    push(
      700 + source.files.size * 6,
      `Downloading ${source.files.size} deployment ${source.files.size === 1 ? 'file' : 'files'}...`
    );
  }
  push(
    300,
    deployed(projectId)
      ? 'Restored build cache from previous deployment'
      : 'Previous build caches not available.'
  );

  let settled: { error?: BuildError; output?: BuildOutput } | undefined;
  const work = (async () => {
    try {
      // With a parser for JavaScript and TypeScript in it, too much to load for a phone that never deploys anything.
      const { runBuild } = await import('./builder/build');
      const output = await runBuild(
        { tree: source, framework: web.get().projects[projectId]?.framework, env, plan: planNow(), seed: id },
        new BuildLog(push)
      );
      const ms = cursor - begin;
      push(
        400,
        `Build Completed in /vercel/output [${ms > 60_000 ? `${Math.floor(ms / 60_000)}m ` : ''}${Math.round((ms % 60_000) / 1000)}s]`
      );
      push(300, 'Deploying outputs...');
      await vfs.removeVolume(deployment.volume);
      forgetManifest(deployment.volume);
      for (const [path, data] of output.files) await vfs.write(deployment.volume, path, data);
      push(2200 + outputSize(output).bytes / 2000, 'Deployment completed');
      settled = { output };
    } catch (error) {
      const failure =
        error instanceof BuildError
          ? error
          : new BuildError(error instanceof Error ? error.message : String(error), [
              `Error: ${error instanceof Error ? error.message : String(error)}`
            ]);
      if (!(error instanceof BuildError)) console.error('[web] build', error);
      for (const [i, line] of failure.lines.flatMap((text) => text.split('\n')).entries())
        push(i ? 3 : 700, line);
      const command = failure.lines.some((line) => /^Error: Command/.test(line))
        ? null
        : source.has('/package.json')
          ? 'npm run build'
          : null;
      if (command) push(120, `Error: Command "${command}" exited with 1`);
      settled = { error: failure };
    }
  })();

  while (!settled || queue.length) {
    if (stopped.has(id) || !find(projectId, id)) break;
    const now = clock.now();
    const due = queue.findIndex(({ at }) => at > now);
    const lines = queue.splice(0, due < 0 ? queue.length : due);
    if (lines.length) patch(projectId, id, (d) => void d.log.push(...lines));
    // Real work took longer than the script: later lines follow from here.
    if (!queue.length && !settled) cursor = Math.max(cursor, now);
    await sleep(queue.length ? Math.min(250, Math.max(20, queue[0].at - now)) : 100);
  }
  await work;
  if (stopped.has(id) || !find(projectId, id)) return find(projectId, id) ?? deployment;
  return settle(projectId, id, settled!, Math.max(begin, Math.min(cursor, clock.now())));
}

const deployed = (projectId: Id): boolean =>
  !!web
    .get()
    .projects[projectId]?.deployments.some(({ status }) => status === 'ready' || status === 'superseded');

function settle(
  projectId: Id,
  id: Id,
  result: { error?: BuildError; output?: BuildOutput },
  at: Ms
): Deployment {
  const { error, output } = result;
  patch(projectId, id, (d, project) => {
    if (error || !output) {
      d.status = 'error';
      d.error = error?.message;
      return;
    }
    d.status = 'ready';
    d.readyAt = at;
    d.output = { ...outputSize(output), functions: output.manifest.functions.map(({ route }) => route) };
    project.framework = output.manifest.framework;
    if (d.target === 'production' && !project.rolledBack) {
      for (const other of project.deployments)
        if (other.id !== id && other.target === 'production' && other.status === 'ready')
          other.status = 'superseded';
      project.productionId = id;
    }
  });
  const deployment = find(projectId, id)!;
  const project = web.get().projects[projectId];
  if (error)
    deliverEmail({
      from: { name: 'Vercel', email: 'notifications@vercel.com' },
      brand: 'vercel',
      subject: `Failed ${deployment.target} deployment on project '${project.name}'`,
      text: `There was an error deploying ${project.name} to the ${deployment.target} environment.

Error: ${error.message}

View the build logs: https://vercel.com/project/${projectId}`,
      category: 'updates',
      at
    });
  else bus.emit('site.deployed', { project, deployment });
  return deployment;
}

export function cancelDeployment(projectId: Id, id: Id): void {
  const deployment = find(projectId, id);
  if (!deployment || !['queued', 'building'].includes(deployment.status)) return;
  stopped.add(id);
  patch(projectId, id, (d) => {
    d.status = 'error';
    d.error = 'Canceled';
    d.log.push({ at: clock.now(), line: 'The deployment was canceled.' });
  });
}

export function promote(projectId: Id, id: Id): void {
  const target = find(projectId, id);
  if (!target?.readyAt) return;
  patch(projectId, id, (d, project) => {
    for (const other of project.deployments)
      if (other.status === 'ready' && other.target === 'production') other.status = 'superseded';
    d.status = 'ready';
    d.target = 'production';
    const now = project.deployments.find((one) => one.id === project.productionId);
    if (now && d.createdAt < now.createdAt) project.rolledBack = true;
    else delete project.rolledBack;
    project.productionId = id;
  });
  if (target.target === 'preview')
    web.set((s) => void (s.deployedEnv[id] = envFor(s.projects[projectId], 'production')));
  bus.emit('site.deployed', { project: web.get().projects[projectId], deployment: find(projectId, id)! });
}

/** The page was closed during a build: carry on. */
export function resumeBuilds(): void {
  for (const project of Object.values(web.get().projects))
    for (const { id, status } of [...project.deployments].reverse())
      if (status === 'queued' || status === 'building') void build(project.id, id).catch(() => undefined);
}
