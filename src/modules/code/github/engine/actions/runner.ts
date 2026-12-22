import { clock } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { newId } from '@/kernel/ids';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import { deliverEmail } from '@/world/comms';
import { gitStore, textOf } from '../../../git/store';
import { me } from '../account';
import { fullNameOf, github, tell, threadsOf } from '../state';
import { appendLog, isDone, patchRun, runs } from './runs';
import { fillIn, parseWorkflow, startsOn, wanted } from './workflow';
import type { ShellIo, ShellSession } from '@/contracts/runtime';
import type { Unsubscribe } from '@/contracts/common';
import type { RepoKey, RepoRecord } from '../types';
import type { Contexts, Workflow, WorkflowJob, WorkflowStep } from './workflow';
import type { Conclusion, Run } from './runs';

const FOLDER = '.github/workflows/';
export async function workflowsAt(
  repo: RepoRecord,
  ref: string
): Promise<{ path: string; workflow?: Workflow; error?: string }[]> {
  const store = gitStore(repo.volume);
  const files = await store.filesOf(await store.resolve(ref));
  const found = [...files].filter(([path]) => path.startsWith(FOLDER) && /\.ya?ml$/.test(path));
  return Promise.all(
    found.map(async ([path, entry]) => {
      try {
        return { path, workflow: parseWorkflow(path, textOf(await store.blob(entry.sha))) };
      } catch (error) {
        return { path, error: error instanceof Error ? error.message : 'This file cannot be read.' };
      }
    })
  );
}

/** Starts what a push, a pull request or a click asks for. */
export async function trigger(
  key: RepoKey,
  input: { event: Run['event']; branch: string; sha: string; title: string; path?: string; base?: string }
): Promise<void> {
  const repo = github.get().repos[key];
  if (!repo || repo.archived || repo.removal) return;
  for (const { path, workflow, error } of await workflowsAt(repo, input.sha)) {
    if (
      input.path
        ? path !== input.path
        : workflow && !startsOn(workflow, input.event, input.base ?? input.branch)
    )
      continue;
    const { event, branch, sha, title } = input;
    const run: Run = {
      id: newId('run'),
      repo: key,
      number: runs.get().list.filter((one) => one.repo === key && one.path === path).length + 1,
      workflow: workflow?.name ?? path,
      path,
      title,
      event,
      branch,
      sha,
      at: clock.now(),
      status: workflow ? 'queued' : 'failure',
      endedAt: workflow ? undefined : clock.now(),
      error: error && `Invalid workflow file: ${path}. ${error}`,
      jobs:
        workflow?.jobs.map((job) => ({
          id: job.id,
          name: fillIn(job.name, contextsOf(job)),
          status: 'queued',
          steps: [
            'Set up job',
            ...job.steps.map((step) => fillIn(step.name, contextsOf(job))),
            'Complete job'
          ].map((name) => ({
            name,
            status: 'queued',
            log: ''
          }))
        })) ?? []
    };
    runs.set((s) => void s.list.unshift(run));
    if (workflow)
      queue = queue
        .then(() => execute(run.id, repo, workflow))
        .catch((e: unknown) => console.error('[actions]', e));
    else report(run.id);
  }
}
/** One runner: the next run starts when the one before is done. */
let queue: Promise<unknown> = Promise.resolve();
const stopping = new Set<string>();
const active = new Map<string, () => void>();
export function cancelRun(id: string): void {
  stopping.add(id);
  active.get(id)?.();
  patchRun(id, (run) => {
    if (run.status === 'queued') run.status = 'cancelled';
  });
}
export async function rerun(run: Run): Promise<void> {
  const { event, branch, sha, title, path } = run;
  await trigger(run.repo, { event, branch, sha, title, path });
}

const contextsOf = (job: WorkflowJob): Contexts =>
  Object.fromEntries(Object.entries(job.matrix).map(([name, value]) => [`matrix.${name}`, value]));

const PREINSTALLED: Record<string, string> = { python: 'python', node: 'node', java: 'java', go: 'go' };

/** The actions nearly every workflow starts with. Others would have to be downloaded, which this runner cannot. */
async function runUses(
  step: WorkflowStep,
  tools: {
    checkout: () => Promise<number>;
    shell: ShellSession;
    log: (text: string) => void;
    run: Run;
    contexts: Contexts;
  }
): Promise<boolean> {
  const { log, shell } = tools;
  const [name] = (step.uses ?? '').split('@');
  if (name === 'actions/checkout') {
    log(`Syncing repository at ${tools.run.sha.slice(0, 7)}\n`);
    log(`Checked out ${await tools.checkout()} files into ${ROOT}\n`);
    return true;
  }
  const setup = /^actions\/setup-(\w+)$/.exec(name)?.[1];
  if (setup && PREINSTALLED[setup]) {
    const wish = fillIn(step.with[`${setup}-version`] ?? '', tools.contexts);
    let version = '';
    const code = await shell.run(
      `${PREINSTALLED[setup]} --version`,
      io((text) => (version += text))
    );
    log(`${version.trim()}\n`);
    if (code) log(`##[error]${setup} is not installed on this runner\n`);
    else if (wish && !version.includes(wish.replace(/\.x$/, '')))
      log(`Requested ${wish}; this runner only has the version above.\n`);
    return !code;
  }
  if (name === 'actions/cache') {
    log('Nothing to restore: every run starts on a clean disk.\n');
    return true;
  }
  log(
    `##[error]Unable to resolve action ${step.uses}. This runner has checkout, cache and the setup actions; anything else has to be a \`run\` step.\n`
  );
  return false;
}

const ROOT = '/workspace';
/** Nobody sits at a runner: whatever asks for input gets an empty line. */
const io = (out: (text: string) => void): ShellIo => ({
  out,
  err: out,
  readLine: () => Promise.resolve(''),
  cols: 120,
  rows: 40
});
async function execute(id: string, repo: RepoRecord, workflow: Workflow): Promise<void> {
  const run = runs.get().list.find((one) => one.id === id);
  if (!run || run.status !== 'queued') return;
  patchRun(id, (r) => void (r.status = 'running'));
  const failedJobs = new Set<string>();
  for (const [index, job] of workflow.jobs.entries()) {
    const blocked = job.needs.some((need) => failedJobs.has(need));
    if (stopping.has(id) || blocked || !wanted(job.condition, false, contexts(run, repo, job))) {
      patchRun(id, (r) => {
        r.jobs[index].status = stopping.has(id) ? 'cancelled' : 'skipped';
      });
      if (blocked) failedJobs.add(job.id);
      continue;
    }
    if (!(await runJob(run, repo, job, index))) failedJobs.add(job.id);
  }
  patchRun(id, (r) => {
    r.status = stopping.has(id)
      ? 'cancelled'
      : r.jobs.some(({ status }) => status === 'failure')
        ? 'failure'
        : 'success';
    r.endedAt = clock.now();
  });
  stopping.delete(id);
  report(id);
}

const contexts = (run: Run, repo: RepoRecord, job: WorkflowJob): Contexts => ({
  ...contextsOf(job),
  'github.sha': run.sha,
  'github.ref': `refs/heads/${run.branch}`,
  'github.ref_name': run.branch,
  'github.event_name': run.event,
  'github.repository': fullNameOf(repo),
  'github.repository_owner': repo.owner,
  'github.actor': me()?.username ?? repo.owner,
  'github.workspace': ROOT,
  'github.workflow': run.workflow,
  'github.run_number': String(run.number),
  'github.run_id': run.id,
  'runner.os': 'Linux'
});

async function runJob(run: Run, repo: RepoRecord, job: WorkflowJob, index: number): Promise<boolean> {
  const runtime = tryService('runtime');
  const volume = `ghrun_${run.id}_${index}`;
  const known = contexts(run, repo, job);
  const set = (step: number, status: Run['status']): void =>
    patchRun(run.id, (r) => {
      const target = r.jobs[index].steps[step];
      target.status = status;
      if (status === 'running') target.startedAt = clock.now();
      else target.endedAt = clock.now();
    });
  const finish = (status: Conclusion): boolean => {
    patchRun(run.id, (r) => {
      r.jobs[index].status = status;
      r.jobs[index].endedAt = clock.now();
      for (const step of r.jobs[index].steps) if (step.status === 'queued') step.status = 'skipped';
    });
    return status === 'success';
  };
  patchRun(run.id, (r) => {
    r.jobs[index].status = 'running';
    r.jobs[index].startedAt = clock.now();
  });
  set(0, 'running');
  if (!runtime) {
    appendLog(run.id, index, 0, '##[error]No runner is available: the shell of this world is not running.\n');
    set(0, 'failure');
    return finish('failure');
  }
  const store = gitStore(repo.volume);
  const files = await store.filesOf(run.sha);
  const checkout = async (): Promise<number> => {
    for (const [path, entry] of files) await vfs.write(volume, `/${path}`, await store.blob(entry.sha));
    return files.size;
  };
  await vfs.mkdir(volume, '/');
  const shell = runtime.openShell({ volume, cwd: ROOT, user: 'runner', host: 'runner' });
  active.set(run.id, () => shell.interrupt());
  const env = {
    CI: 'true',
    GITHUB_ACTIONS: 'true',
    GITHUB_SHA: run.sha,
    GITHUB_REF_NAME: run.branch,
    GITHUB_REPOSITORY: fullNameOf(repo),
    GITHUB_WORKSPACE: ROOT,
    ...job.env
  };
  const exported = (values: Record<string, string>): string =>
    Object.entries(values)
      .map(([name, value]) => `export ${name}='${fillIn(value, known).replace(/'/g, "'\\''")}'`)
      .join('; ');
  await shell.run(
    exported(env),
    io(() => undefined)
  );
  appendLog(run.id, index, 0, `Runner: Ubuntu, one at a time, inside this world\nJob: ${job.name}\n`);
  set(0, 'success');

  let failed = false;
  for (const [i, step] of job.steps.entries()) {
    const at = i + 1;
    if (stopping.has(run.id) || !wanted(step.condition, failed, known)) {
      set(at, stopping.has(run.id) ? 'cancelled' : 'skipped');
      continue;
    }
    set(at, 'running');
    const log = (text: string): void => appendLog(run.id, index, at, text);
    let ok: boolean;
    try {
      if (step.run) {
        const script = fillIn(step.run, { ...known, 'secrets.GITHUB_TOKEN': '' }).trim();
        log(
          `${script
            .split('\n')
            .map((line) => `##[command]${line}`)
            .join('\n')}\n`
        );
        const dir = step.dir ?? job.dir;
        await vfs.write(
          volume,
          '/.runner/step.sh',
          `set -e\n${exported(step.env)}\n${dir ? `cd '${dir}'\n` : ''}${script}\n`
        );
        const code = await shell.run(`bash ${ROOT}/.runner/step.sh`, io(log));
        if (code) log(`##[error]Process completed with exit code ${code}.\n`);
        ok = code === 0;
      } else ok = await runUses(step, { checkout, shell, log, run, contexts: known });
    } catch (error) {
      log(`##[error]${error instanceof Error ? error.message : String(error)}\n`);
      ok = false;
    }
    set(at, stopping.has(run.id) ? 'cancelled' : ok ? 'success' : 'failure');
    if (!ok && !step.mayFail) failed = true;
  }
  const last = job.steps.length + 1;
  set(last, 'running');
  appendLog(run.id, index, last, 'Cleaning up the disk of this job\n');
  active.delete(run.id);
  shell.dispose();
  await vfs.removeVolume(volume);
  set(last, 'success');
  return finish(stopping.has(run.id) ? 'cancelled' : failed ? 'failure' : 'success');
}

/** GitHub only writes when something went wrong. */
function report(id: string): void {
  const run = runs.get().list.find((one) => one.id === id);
  const repo = run && github.get().repos[run.repo];
  if (!run || !repo || run.status !== 'failure') return;
  const fullName = fullNameOf(repo);
  const path = `/${fullName}/actions/runs/${run.id}`;
  tell({
    title: `${run.workflow} run failed for ${run.branch} branch`,
    repo: fullName,
    path,
    kind: 'alert',
    reason: 'ci activity'
  });
  deliverEmail({
    from: { name: repo.owner, email: 'notifications@github.com' },
    brand: 'github',
    subject: `[${fullName}] Run failed: ${run.workflow} - ${run.branch} (${run.sha.slice(0, 7)})`,
    text: `[${fullName}] ${run.workflow} workflow run\n\n${run.error ?? run.jobs.map((job) => `${job.name}: ${job.status}`).join('\n')}\n\nView workflow run: https://github.com${path}`,
    category: 'updates'
  });
}

export function startActions(): Unsubscribe[] {
  // The page was closed in the middle of a run: it cannot be picked up again.
  for (const run of runs.get().list)
    if (!isDone(run))
      patchRun(run.id, (r) => {
        r.status = 'cancelled';
        r.endedAt = clock.now();
        r.error = 'The runner was shut down before this run was finished.';
        for (const job of r.jobs) {
          if (job.status === 'queued' || job.status === 'running') job.status = 'cancelled';
          for (const step of job.steps)
            if (step.status === 'queued' || step.status === 'running') step.status = 'cancelled';
        }
      });
  return [
    bus.on('github.pushed', ({ fullName, branch, sha, commits }) => {
      const key = fullName.toLowerCase();
      const title = commits[0]?.message.split('\n')[0] ?? branch;
      void trigger(key, { event: 'push', branch, sha, title });
      for (const { state, pull, title: about } of threadsOf(key))
        if (state === 'open' && pull?.head === branch && !pull.fork)
          void trigger(key, { event: 'pull_request', branch, base: pull.base, sha, title: about });
    })
  ];
}
