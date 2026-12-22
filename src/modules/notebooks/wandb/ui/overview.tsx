import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { duration, fullDate } from '@/ui/format';
import { useProjects } from '../engine/runs';
import { editProject } from '../engine/state';
import { FIELD } from './kit';
import type { Run } from '../engine/runs';

/** About a project: its description, who sees it, and what its runs add up to. */
export function ProjectOverview({
  project,
  entity,
  runs
}: {
  project: string;
  entity: string;
  runs: Run[];
}): React.JSX.Element {
  const row = useProjects().find(({ name }) => name === project);
  const [description, setDescription] = useState(row?.description ?? '');
  const now = useNow(10_000);
  const total = runs.reduce((sum, run) => sum + (run.finishedAt ?? now) - run.startedAt, 0);
  const facts: [string, React.ReactNode][] = [
    ['Entity', entity],
    ['Total runs', runs.length],
    ['Total compute', duration(total, 'long')],
    ['Last active', runs.length ? fullDate(Math.max(...runs.map((run) => run.finishedAt ?? now))) : '-'],
    ['Created', row ? fullDate(row.createdAt) : '-']
  ];
  return (
    <div className='min-h-0 flex-1 overflow-y-auto p-5'>
      <div className='mx-auto max-w-3xl'>
        <h1 className='text-2xl font-semibold text-(--w-strong)'>{project}</h1>
        <label className='mt-4 grid gap-1 text-sm font-semibold'>
          Description
          <textarea
            rows={3}
            value={description}
            maxLength={500}
            placeholder='What is this project about?'
            onChange={(event) => {
              setDescription(event.target.value);
              editProject(project, { description: event.target.value });
            }}
            className={cn(FIELD, 'h-auto resize-none py-1.5 font-normal')}
          />
        </label>
        <dl className='mt-5 rounded-md border border-(--w-line) bg-(--w-card) px-4'>
          <div className='flex min-h-11 items-center gap-4 border-b border-(--w-line)'>
            <dt className='w-36 font-semibold'>
              <label htmlFor='wandb-project-visibility'>Project visibility</label>
            </dt>
            <dd className='flex-1'>
              <select
                id='wandb-project-visibility'
                value={row?.visibility ?? 'private'}
                onChange={(event) =>
                  editProject(project, { visibility: event.target.value as 'private' | 'public' })
                }
                className={cn(FIELD, 'max-w-40')}
              >
                <option value='private'>Private</option>
                <option value='public'>Public</option>
              </select>
            </dd>
          </div>
          {facts.map(([name, value]) => (
            <div
              key={name}
              className='flex min-h-11 items-center gap-4 border-b border-(--w-line) last:border-0'
            >
              <dt className='w-36 font-semibold'>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
