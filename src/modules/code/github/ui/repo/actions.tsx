import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { SECOND, useNow } from '@/kernel/clock';
import { branchTip } from '../../engine/commits';
import { cancelRun, rerun, trigger, workflowsAt } from '../../engine/actions/runner';
import { isDone, runs, runsOf } from '../../engine/actions/runs';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Blank, Button, Dropdown, Flash, inputClass, Loading, Pill, When } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { at, useRepo } from './context';
import { useRefs } from './ref';
import type { Run, RunJob, RunStep } from '../../engine/actions/runs';

export function RunIcon({ status, size = 16 }: { status: Run['status']; size?: number }): React.JSX.Element {
  if (status === 'running')
    return (
      <span
        role='img'
        aria-label='In progress'
        className='inline-block shrink-0 animate-spin rounded-full border-2 border-(--c-attention) border-t-transparent'
        style={{ width: size, height: size }}
      />
    );
  const look = {
    queued: ['dot-fill', 'text-(--c-attention)', 'Queued'],
    success: ['check-circle-fill', 'text-(--c-open)', 'Success'],
    failure: ['x-circle-fill', 'text-(--c-danger)', 'Failure'],
    cancelled: ['stop', 'text-(--c-fg2)', 'Cancelled'],
    skipped: ['skip', 'text-(--c-fg2)', 'Skipped']
  } as const;
  const [name, color, label] = look[status];
  return <Icon name={name} size={size} label={label} className={color} />;
}

function Took({ from, to }: { from?: number; to?: number }): React.JSX.Element | null {
  const now = useNow(SECOND);
  if (!from) return null;
  const seconds = Math.max(0, Math.round(((to ?? now) - from) / 1000));
  return <>{seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`}</>;
}

const STARTERS = [
  {
    name: 'Python tests',
    file: 'python-app.yml',
    about: 'Checks out the code and runs unittest on every push and pull request.',
    text: `name: Python tests

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
      - name: Run the tests
        run: python -m unittest discover -v
`
  },
  {
    name: 'Simple workflow',
    file: 'blank.yml',
    about: 'Starts a runner and runs a few commands. A good place to begin.',
    text: `name: CI

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Look around
        run: |
          echo "Running on $GITHUB_REF_NAME"
          ls -la
`
  }
];

function RunWorkflow({ path, name }: { path: string; name: string }): React.JSX.Element {
  const { repo } = useRepo();
  const refs = useRefs();
  const [branch, setBranch] = useState(repo.defaultBranch);
  const start = async (): Promise<void> => {
    if (!repo.own) return;
    const sha = await branchTip(repo.own, branch);
    if (sha) await trigger(repo.own.key, { event: 'workflow_dispatch', branch, sha, title: name, path });
  };
  return (
    <Dropdown label='Run workflow' className='w-72 p-4!' trigger={<Button caret>Run workflow</Button>}>
      {(close) => (
        <div className='grid gap-3'>
          <label className='grid gap-1.5 text-xs font-semibold'>
            Use workflow from
            <select value={branch} onChange={(e) => setBranch(e.target.value)} className={inputClass}>
              {refs?.branches.map((one) => (
                <option key={one.name}>{one.name}</option>
              ))}
            </select>
          </label>
          <Button
            look='primary'
            onClick={() => {
              close();
              void start();
            }}
          >
            Run workflow
          </Button>
        </div>
      )}
    </Dropdown>
  );
}

const EVENT = { push: 'push', pull_request: 'pull request', workflow_dispatch: 'manual run' };

function RunRow({ run }: { run: Run }): React.JSX.Element {
  const { base, writable } = useRepo();
  return (
    <li className='flex items-center gap-3 border-t border-(--c-line-soft) px-4 py-3 text-sm'>
      <RunIcon status={run.status} />
      <div className='min-w-0 flex-1'>
        <A
          to={`${base}/actions/runs/${run.id}`}
          className='line-clamp-1 text-base font-semibold hover:text-(--c-link) hover:underline'
        >
          {run.title}
        </A>
        <p className='mt-0.5 text-xs text-(--c-fg2)'>
          <b className='font-semibold'>{run.workflow}</b> #{run.number}: {EVENT[run.event]} ·{' '}
          <A to={`${base}/commit/${run.sha}`} className='hover:text-(--c-link) hover:underline'>
            {run.sha.slice(0, 7)}
          </A>
        </p>
      </div>
      <A
        to={at(base, 'tree', run.branch)}
        className='hidden max-w-40 truncate rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link) @2xl:block'
      >
        {run.branch}
      </A>
      <span className='w-28 shrink-0 text-xs text-(--c-fg2)'>
        <span className='flex items-center gap-1.5'>
          <Icon name='calendar' /> <When at={run.at} bare />
        </span>
        <span className='mt-1 flex items-center gap-1.5'>
          <Icon name='stopwatch' />{' '}
          <Took from={run.jobs.find((job) => job.startedAt)?.startedAt} to={run.endedAt} />
        </span>
      </span>
      {writable && (
        <Dropdown
          label='Run menu'
          trigger={
            <button
              type='button'
              aria-label='Run actions'
              className='grid size-7 cursor-pointer place-items-center rounded-md text-(--c-fg2) hover:bg-(--c-hover)'
            >
              <Icon name='kebab-horizontal' />
            </button>
          }
          items={[
            isDone(run)
              ? { label: 'Re-run all jobs', onSelect: () => void rerun(run) }
              : { label: 'Cancel run', onSelect: () => cancelRun(run.id) },
            isDone(run) && {
              label: 'Delete workflow run',
              danger: true,
              onSelect: () => runs.set((s) => void (s.list = s.list.filter(({ id }) => id !== run.id)))
            }
          ]}
        />
      )}
    </li>
  );
}

/** Lines of a log: "##[command]" blue, "##[error]" red, as the real page shows them. */
function Log({ text, live }: { text: string; live: boolean }): React.JSX.Element {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (live) end.current?.scrollIntoView({ block: 'nearest' });
  }, [text, live]);
  const lines = text.replace(/\u001b\[[\d;?]*[A-Za-z]/g, '').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return (
    <div className='py-2 font-mono text-xs leading-5'>
      {lines.map((line, i) => {
        const kind = /^##\[(\w+)\]/.exec(line)?.[1];
        const shown = line.replace(/^##\[\w+\]/, '').replace(/.*\r(?=.)/, '');
        return (
          <div
            key={i}
            className={cn(
              'flex hover:bg-white/5',
              kind === 'command' && 'text-[#79c0ff]',
              kind === 'error' && 'bg-[#f8514926] text-[#ff7b72]'
            )}
          >
            <span className='w-12 shrink-0 pr-4 text-right text-[#9198a1] select-none'>{i + 1}</span>
            <span className='min-w-0 flex-1 pr-4 break-words whitespace-pre-wrap'>
              {kind === 'error' && 'Error: '}
              {shown}
            </span>
          </div>
        );
      })}
      <div ref={end} />
    </div>
  );
}

function StepBox({ step }: { step: RunStep }): React.JSX.Element {
  const [open, setOpen] = useState<boolean | null>(null);
  const shown = open ?? (step.status === 'failure' || step.status === 'running');
  return (
    <div>
      <button
        type='button'
        aria-expanded={shown}
        disabled={!step.log}
        onClick={() => setOpen(!shown)}
        className='flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-xs hover:bg-white/8 disabled:cursor-default'
      >
        <Icon name={shown ? 'chevron-down' : 'chevron-right'} className={step.log ? '' : 'invisible'} />
        <RunIcon status={step.status} />
        <span className='min-w-0 flex-1 truncate font-semibold'>{step.name}</span>
        <span className='font-mono text-[#9198a1]'>
          <Took from={step.startedAt} to={step.endedAt} />
        </span>
      </button>
      {shown && step.log && <Log text={step.log} live={step.status === 'running'} />}
    </div>
  );
}

function RunPage({ id, job: jobIndex }: { id: string; job: number }): React.JSX.Element {
  const { base, writable } = useRepo();
  const run = runs.use((s) => ({ run: s.list.find((one) => one.id === id) })).run;
  if (!run) return <NotFound />;
  const job: RunJob | undefined = run.jobs[jobIndex] ?? run.jobs[0];
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-5'>
      <A
        to={`${base}/actions`}
        className='flex items-center gap-1 text-sm text-(--c-fg2) hover:text-(--c-link)'
      >
        <Icon name='arrow-left' /> {run.workflow}
      </A>
      <div className='mt-2 mb-5 flex flex-wrap items-center gap-3'>
        <RunIcon status={run.status} size={24} />
        <h1 className='min-w-0 flex-1 basis-60 text-xl font-semibold break-words'>
          {run.title} <span className='font-normal text-(--c-fg2)'>#{run.number}</span>
        </h1>
        {writable &&
          (isDone(run) ? (
            <Button icon='sync' onClick={() => void rerun(run)}>
              Re-run all jobs
            </Button>
          ) : (
            <Button look='danger' onClick={() => cancelRun(run.id)}>
              Cancel workflow
            </Button>
          ))}
      </div>
      {run.error && (
        <Flash tone='danger' icon='x-circle-fill' className='mb-4'>
          {run.error}
        </Flash>
      )}
      <div className='grid gap-4 @5xl:grid-cols-[256px_minmax(0,1fr)]'>
        <aside>
          <h2 className='mb-2 px-2 text-xs font-semibold text-(--c-fg2)'>Jobs</h2>
          {run.jobs.map((one, i) => (
            <A
              key={i}
              to={`${base}/actions/runs/${id}/${i}`}
              className={cn(
                'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-(--c-hover)',
                one === job && 'bg-(--c-hover) font-semibold'
              )}
            >
              <RunIcon status={one.status} /> <span className='truncate'>{one.name}</span>
            </A>
          ))}
          <dl className='mt-4 grid gap-2 border-t border-(--c-line-soft) px-2 pt-4 text-xs text-(--c-fg2)'>
            <div>
              Triggered by {EVENT[run.event]} <When at={run.at} />
            </div>
            <div className='flex gap-2'>
              <A to={at(base, 'tree', run.branch)} className='truncate font-mono text-(--c-link)'>
                {run.branch}
              </A>
              <A to={`${base}/commit/${run.sha}`} className='font-mono text-(--c-link)'>
                {run.sha.slice(0, 7)}
              </A>
            </div>
            <A to={at(base, 'blob', run.sha, run.path)} className='truncate font-mono text-(--c-link)'>
              {run.path}
            </A>
          </dl>
        </aside>
        {job && (
          <section className='rounded-md bg-[#0d1117] text-[#f0f6fc]'>
            <header className='border-b border-[#3d444d] px-4 py-3'>
              <h2 className='font-semibold'>{job.name}</h2>
              <p className='text-xs text-[#9198a1] capitalize'>
                {job.status} · <Took from={job.startedAt} to={job.endedAt} />
              </p>
            </header>
            <div className='p-2'>
              {job.steps.map((step, i) => (
                <StepBox key={i} step={step} />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function ActionsPage({ rest }: { rest: string[] }): React.JSX.Element {
  const { repo, base, writable, version } = useRepo();
  const { navigate } = usePage();
  const { list } = runs.use((s) => ({ list: s.list }));
  const { own } = repo;
  const files = useAsync(
    () => (own ? workflowsAt(own, repo.defaultBranch) : null),
    [version],
    repo.fullName
  ).data;
  if (!own) return <NotFound />;
  if (rest[0] === 'runs' && rest[1]) return <RunPage id={rest[1]} job={Number(rest[2] ?? 0)} />;
  if (!files) return <Loading />;
  const all = runsOf(own.key, list);
  const path = rest[0] === 'workflows' ? `.github/workflows/${rest[1] ?? ''}` : '';
  const shown = path ? all.filter((run) => run.path === path) : all;
  const chosen = files.find((file) => file.path === path);
  if (!files.length && !all.length)
    return (
      <div className='mx-auto w-full max-w-[1012px] px-4 py-8'>
        <h1 className='text-2xl font-semibold'>Get started with GitHub Actions</h1>
        <p className='mt-2 max-w-2xl text-sm text-(--c-fg2)'>
          Test your code on every push. A workflow is a file in{' '}
          <code className='font-mono'>.github/workflows</code>; its steps really run, in a shell of this
          world.
        </p>
        <div className='mt-6 grid gap-4 @2xl:grid-cols-2'>
          {STARTERS.map(({ name, file, about, text }) => (
            <section key={file} className='flex flex-col rounded-md border border-(--c-line) p-4'>
              <h2 className='font-semibold'>{name}</h2>
              <p className='mt-1 mb-4 flex-1 text-sm text-(--c-fg2)'>{about}</p>
              <Button
                disabled={!writable}
                onClick={() =>
                  navigate(
                    `${at(base, 'new', repo.defaultBranch, '.github/workflows')}?filename=${file}&value=${encodeURIComponent(text)}`
                  )
                }
              >
                Configure
              </Button>
            </section>
          ))}
        </div>
      </div>
    );
  const item = 'block truncate rounded-md px-2 py-1.5 text-sm hover:bg-(--c-hover)';
  return (
    <div className='flex min-h-full flex-col @5xl:flex-row'>
      <aside className='shrink-0 border-b border-(--c-line) p-4 @5xl:w-[303px] @5xl:border-r @5xl:border-b-0'>
        <div className='mb-3 flex items-center justify-between'>
          <h2 className='text-base font-semibold'>Actions</h2>
          {writable && (
            <Button
              size='sm'
              look='primary'
              onClick={() =>
                navigate(
                  `${at(base, 'new', repo.defaultBranch, '.github/workflows')}?filename=ci.yml&value=${encodeURIComponent(STARTERS[1].text)}`
                )
              }
            >
              New workflow
            </Button>
          )}
        </div>
        <A to={`${base}/actions`} className={cn(item, !path && 'bg-(--c-hover) font-semibold')}>
          All workflows
        </A>
        {files.map((file) => (
          <A
            key={file.path}
            to={`${base}/actions/workflows/${file.path.split('/').pop()}`}
            className={cn(item, file.path === path && 'bg-(--c-hover) font-semibold')}
          >
            {file.workflow?.name ?? file.path.split('/').pop()}
          </A>
        ))}
      </aside>
      <div className='min-w-0 flex-1 p-4 @3xl:p-6'>
        <div className='mb-4 flex flex-wrap items-center gap-2'>
          <h1 className='min-w-0 flex-1 text-xl font-semibold'>
            {path ? (chosen?.workflow?.name ?? path) : 'All workflows'}
          </h1>
          {chosen && (
            <A
              to={at(base, 'blob', repo.defaultBranch, path)}
              className='font-mono text-xs text-(--c-link) hover:underline'
            >
              {path.split('/').pop()}
            </A>
          )}
          {chosen?.workflow && writable && 'workflow_dispatch' in chosen.workflow.on && (
            <RunWorkflow path={path} name={chosen.workflow.name} />
          )}
        </div>
        {chosen?.error && (
          <Flash tone='danger' icon='x-circle-fill' className='mb-4'>
            Invalid workflow file: {chosen.error}
          </Flash>
        )}
        <section className='rounded-md border border-(--c-line)'>
          <header className='flex items-center gap-2 rounded-t-md bg-(--c-muted) px-4 py-3 text-sm font-semibold'>
            {shown.length} workflow {shown.length === 1 ? 'run' : 'runs'}
            {shown.some((run) => !isDone(run)) && <Pill>In progress</Pill>}
          </header>
          {shown.length ? (
            <ul>
              {shown.map((run) => (
                <RunRow key={run.id} run={run} />
              ))}
            </ul>
          ) : (
            <Blank boxed={false} icon='play' title='There are no workflow runs yet'>
              They start with the next push, pull request or manual run that the file asks for.
            </Blank>
          )}
        </section>
      </div>
    </div>
  );
}
