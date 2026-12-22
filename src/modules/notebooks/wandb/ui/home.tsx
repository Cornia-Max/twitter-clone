import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Globe, Lock, Plus, Search } from 'lucide-react';
import { openApp } from '@/os/api';
import { RelativeTime, plural } from '@/ui/format';
import { canTrack, useProjects, useRuns } from '../engine/runs';
import { finder } from '../engine/series';
import { createProject, entityOf } from '../engine/state';
import { Button, Empty, FIELD, FOCUS, Input, Modal, State } from './kit';
import { PersonalNav } from './shell';
import type { SimAccount } from '@/contracts/identity';
import type { ProjectRow } from '../engine/runs';
import type { Go } from './shell';

/** What cannot happen in this world yet, said where somebody would wait for it. */
export const NoTracking = (): React.JSX.Element | null =>
  canTrack() ? null : (
    <p className='rounded-md bg-(--w-info) px-4 py-3 text-base leading-6 text-(--w-on-text)'>
      Nothing records runs in this world yet, so scripts cannot send any here. Projects, API keys and settings
      work. As soon as runs are recorded they show up by themselves.
    </p>
  );

function NewProject({
  entity,
  known,
  onClose,
  go
}: {
  entity: string;
  known: string[];
  onClose: () => void;
  go: Go;
}): React.JSX.Element {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [error, setError] = useState('');
  const create = (): void => {
    const problem = createProject({ name: name.trim(), description: description.trim(), visibility }, known);
    if (problem) return setError(problem);
    onClose();
    go(`/${entity}/${name.trim()}`);
  };
  return (
    <Modal
      title='Create new project'
      onClose={onClose}
      buttons={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' disabled={!name.trim()} onClick={create}>
            Create project
          </Button>
        </>
      }
    >
      <form
        className='grid gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) create();
        }}
      >
        <p className='text-(--w-quiet)'>
          Entity <b className='text-(--w-strong)'>{entity}</b>
        </p>
        <label className='grid gap-1 text-sm font-semibold'>
          Project name
          <Input
            autoFocus
            value={name}
            aria-invalid={Boolean(error)}
            onChange={(event) => (setName(event.target.value), setError(''))}
            className='font-normal'
          />
          {error && (
            <span role='alert' className='font-normal text-(--w-bad)'>
              {error}
            </span>
          )}
        </label>
        <label className='grid gap-1 text-sm font-semibold'>
          Description
          <textarea
            rows={3}
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
            className={cn(FIELD, 'h-auto resize-none py-1.5 font-normal')}
          />
        </label>
        <fieldset>
          <legend className='mb-1 text-sm font-semibold'>Visibility</legend>
          {(
            [
              ['private', Lock, 'Private', 'Only you can see this project'],
              ['public', Globe, 'Public', 'Anyone can view this project']
            ] as const
          ).map(([id, Icon, label, detail]) => (
            <label key={id} className='flex items-center gap-3 py-1.5'>
              <input
                type='radio'
                name='wandb-visibility'
                checked={visibility === id}
                onChange={() => setVisibility(id)}
                className='size-4 accent-(--w-primary)'
              />
              <Icon size={18} strokeWidth={1.6} />
              <span>
                {label} <span className='block text-sm text-(--w-faint)'>{detail}</span>
              </span>
            </label>
          ))}
        </fieldset>
      </form>
    </Modal>
  );
}

function ProjectList({
  rows,
  entity,
  go
}: {
  rows: ProjectRow[];
  entity: string;
  go: Go;
}): React.JSX.Element {
  return (
    <ul className='overflow-hidden rounded-md border border-(--w-line) bg-(--w-card)'>
      {rows.map((project) => {
        const Icon = project.visibility === 'public' ? Globe : Lock;
        return (
          <li key={project.name} className='border-b border-(--w-line) last:border-0'>
            <button
              type='button'
              onClick={() => go(`/${entity}/${project.name}`)}
              className={cn(
                'flex w-full flex-wrap items-center gap-x-4 gap-y-0.5 px-4 py-3 text-left hover:bg-(--w-grey)',
                FOCUS
              )}
            >
              <span className='min-w-0 flex-1 basis-52'>
                <span className='block truncate font-semibold text-(--w-link)'>{project.name}</span>
                {project.description && (
                  <span className='block truncate text-sm text-(--w-faint)'>{project.description}</span>
                )}
              </span>
              <span className='flex items-center gap-1.5 text-sm text-(--w-quiet)'>
                <Icon size={14} /> {project.visibility === 'public' ? 'Public' : 'Private'}
              </span>
              <span className='w-20 text-sm tabular-nums'>{plural(project.runs, 'run')}</span>
              <span className='w-28 text-right text-sm text-(--w-faint)'>
                <RelativeTime at={project.lastRunAt ?? project.createdAt} />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const STEPS = [
  ['Install the library', 'pip install wandb'],
  ['Log in with an API key', 'wandb login'],
  [
    'Record a run in your code',
    "import wandb\n\nrun = wandb.init(project='my-first-project', config={'lr': 3e-4})\nfor step in range(100):\n    run.log({'loss': 1 / (step + 1)})\nrun.finish()"
  ]
];

export function Home({ me, go, all }: { me: SimAccount; go: Go; all?: boolean }): React.JSX.Element {
  const entity = entityOf(me);
  const projects = useProjects();
  const runs = useRuns();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const found = projects.filter((project) => finder(query)(`${project.name} ${project.description}`));
  const latest = [...runs].reverse().slice(0, 5);
  return (
    <div className='flex min-h-0 flex-1 flex-col @3xl:flex-row'>
      <PersonalNav at={all ? 'projects' : 'home'} go={go} entity={entity} />
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto flex max-w-5xl flex-col gap-6 px-5 py-8'>
          <div className='flex flex-wrap items-center gap-3'>
            <h1 className='min-w-0 flex-1 truncate text-2xl font-semibold text-(--w-strong)'>
              {all ? 'Projects' : `Welcome, ${me.displayName}`}
            </h1>
            <Button tone='primary' icon={Plus} onClick={() => setCreating(true)}>
              Create new project
            </Button>
          </div>
          <NoTracking />
          {(all || projects.length > 5) && (
            <label className='relative block max-w-md'>
              <Search size={18} className='absolute top-[7px] left-2 text-(--w-faint)' />
              <Input
                aria-label='Search projects'
                placeholder='Search projects'
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className='pl-8'
              />
            </label>
          )}
          <section>
            {!all && <h2 className='mb-2 text-lg font-semibold text-(--w-strong)'>Projects</h2>}
            {!projects.length ? (
              <div className='rounded-md border border-dashed border-(--w-edge)'>
                <Empty title='No projects yet'>
                  A project holds the runs you want to compare. Create one here, or let the first run of a
                  script do it.
                </Empty>
              </div>
            ) : found.length ? (
              <ProjectList rows={all ? found : found.slice(0, 5)} entity={entity} go={go} />
            ) : (
              <p className='text-(--w-quiet)'>No project matches “{query}”.</p>
            )}
          </section>
          {!all && latest.length > 0 && (
            <section>
              <h2 className='mb-2 text-lg font-semibold text-(--w-strong)'>Recent runs</h2>
              <ul className='overflow-hidden rounded-md border border-(--w-line) bg-(--w-card)'>
                {latest.map((run) => (
                  <li key={run.id} className='border-b border-(--w-line) last:border-0'>
                    <button
                      type='button'
                      onClick={() => go(`/${entity}/${run.project}/runs/${run.id}`)}
                      className={cn(
                        'flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-(--w-grey)',
                        FOCUS
                      )}
                    >
                      <span className='size-3 shrink-0 rounded-full' style={{ background: run.color }} />
                      <span className='min-w-0 flex-1 truncate font-semibold'>{run.name}</span>
                      <span className='truncate text-sm text-(--w-faint) @max-md:hidden'>{run.project}</span>
                      <State state={run.state} />
                      <span className='w-24 text-right text-sm text-(--w-faint)'>
                        <RelativeTime at={run.startedAt} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {!all && !runs.length && (
            <section>
              <h2 className='mb-2 text-lg font-semibold text-(--w-strong)'>Quickstart</h2>
              <ol className='grid gap-4'>
                {STEPS.map(([title, code], i) => (
                  <li key={title} className='rounded-md border border-(--w-line) bg-(--w-card) p-4'>
                    <h3 className='font-semibold'>
                      {i + 1}. {title}
                    </h3>
                    <pre className='mt-2 overflow-x-auto rounded bg-(--w-page) p-3 font-mono text-sm leading-6'>
                      {code}
                    </pre>
                    {i === 1 && (
                      <Button className='mt-3' onClick={() => go('/authorize')}>
                        Get an API key
                      </Button>
                    )}
                  </li>
                ))}
              </ol>
              <Button className='mt-4' onClick={() => openApp('colab', '/')}>
                Open a notebook in Colab <ArrowRight size={16} />
              </Button>
            </section>
          )}
        </div>
      </div>
      {creating && (
        <NewProject
          entity={entity}
          known={projects.map(({ name }) => name)}
          onClose={() => setCreating(false)}
          go={go}
        />
      )}
    </div>
  );
}

export function Landing({ go }: { go: Go }): React.JSX.Element {
  return (
    <div className='min-h-0 flex-1 overflow-y-auto'>
      <div className='mx-auto max-w-5xl px-5 py-16 @3xl:py-24'>
        <p className='text-base font-semibold text-(--w-link)'>Weights &amp; Biases</p>
        <h1 className='mt-2 max-w-3xl text-[38px] leading-[1.1] font-semibold text-(--w-strong) @3xl:text-[60px]'>
          Track, compare and visualize your experiments
        </h1>
        <p className='mt-5 max-w-2xl text-lg leading-7 text-(--w-quiet)'>
          Every run keeps its settings, metrics, logs and the use of the machine it ran on. Lay runs over each
          other to see which change made the difference.
        </p>
        <div className='mt-8 flex flex-wrap gap-3'>
          <Button tone='primary' className='h-11 px-5' onClick={() => go('/signup')}>
            Sign up for free
          </Button>
          <Button className='h-11 px-5' onClick={() => go('/login')}>
            Log in
          </Button>
        </div>
        <dl className='mt-16 grid gap-6 @3xl:grid-cols-3'>
          {[
            ['Runs', 'A table of everything you tried, with a column for every setting and result.'],
            ['Workspace', 'Charts that fill themselves while a script runs. Smooth, group and zoom them.'],
            ['System metrics', 'GPU, memory, power and network of the machine under each run.']
          ].map(([term, detail]) => (
            <div key={term} className='rounded-md border border-(--w-line) bg-(--w-card) p-5'>
              <dt className='text-lg font-semibold text-(--w-strong)'>{term}</dt>
              <dd className='mt-1 leading-6 text-(--w-quiet)'>{detail}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
