import { useState } from 'react';
import { MoreHorizontal, Plus } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { plural, shortDate } from '@/ui/format';
import { usd } from '@/world/money';
import {
  archiveProject,
  dollars,
  isFirst,
  keysOf,
  monthStart,
  projectsOf,
  saveProject,
  spentMicro
} from '../../engine/dev/orgs';
import { FIELD, IconButton, Main, Outline } from '../chat/kit';
import { CreateKey } from './keys';
import { Bar, Card, Chip, ConsoleMenu, Modal, PageBody, Problem, useConsole } from './kit';
import { NAMES } from './vendor';
import type { Project } from '../../engine/dev/orgs';

function EditProject({
  project,
  word,
  onClose
}: {
  project?: Project;
  word: string;
  onClose: () => void;
}): React.JSX.Element {
  const { org } = useConsole();
  const [name, setName] = useState(project?.name ?? '');
  const [limit, setLimit] = useState(project?.limitCents ? String(project.limitCents / 100) : '');
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={project ? `Edit ${word}` : `Create a new ${word}`} onClose={onClose}>
      <form
        className='grid gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          const cents = Math.round(Number(limit.replace(/,/g, '')) * 100);
          const taken = projectsOf(org).some(
            (entry) => entry.id !== project?.id && entry.name.toLowerCase() === name.trim().toLowerCase()
          );
          if (taken) return setError(`There is already a ${word} with this name.`);
          if (limit.trim() && !(cents >= 100))
            return setError('Enter at least $1, or leave the budget empty.');
          saveProject(org.id, {
            id: project?.id ?? '',
            name: name.trim(),
            limitCents: limit.trim() ? cents : null
          });
          onClose();
        }}
      >
        <p className='text-(--soft)'>
          Keys in a {word} are counted together, and you can give them a budget of their own.
        </p>
        <label className='grid gap-1.5'>
          <span className='font-medium'>Name</span>
          <input
            autoFocus
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={FIELD}
          />
        </label>
        <label className='grid gap-1.5'>
          <span className='font-medium'>Monthly budget in dollars</span>
          <input
            inputMode='decimal'
            placeholder='No budget'
            value={limit}
            onChange={(event) => setLimit(event.target.value.replace(/[^\d.,]/g, ''))}
            className={FIELD}
          />
        </label>
        {error && <Problem>{error}</Problem>}
        <div className='flex justify-end gap-2'>
          <Outline onClick={onClose}>Cancel</Outline>
          <Main type='submit' disabled={!name.trim()}>
            {project ? 'Save' : 'Create'}
          </Main>
        </div>
      </form>
    </Modal>
  );
}

function Archive({
  project,
  word,
  onClose
}: {
  project: Project;
  word: string;
  onClose: () => void;
}): React.JSX.Element {
  const { org } = useConsole();
  const keys = keysOf(org, project.id).length;
  return (
    <Modal title={`Archive ${project.name}?`} onClose={onClose}>
      <p className='text-(--soft)'>
        {keys ? `Its ${plural(keys, 'key')} will stop working at once. ` : ''}What this {word} has used stays
        in your bill. This cannot be undone.
      </p>
      <div className='mt-5 flex justify-end gap-2'>
        <Outline onClick={onClose}>Cancel</Outline>
        <Main
          className='bg-(--danger)! text-white!'
          onClick={() => {
            archiveProject(org.id, project.id);
            onClose();
          }}
        >
          Archive
        </Main>
      </div>
    </Modal>
  );
}

export function Projects(): React.JSX.Element {
  const { org, vendor } = useConsole();
  const now = useNow(60_000);
  const [open, setOpen] = useState<{ what: 'edit' | 'archive' | 'key'; project?: Project } | null>(null);
  const close = (): void => setOpen(null);
  const word = vendor === 'anthropic' ? 'workspace' : 'project';
  return (
    <PageBody
      title={NAMES[vendor].projects}
      actions={
        <Main onClick={() => setOpen({ what: 'edit' })}>
          <Plus size={16} /> Create {word}
        </Main>
      }
      text={`Keep the keys of different apps apart. Each ${word} shows what it costs and can have a monthly budget.`}
    >
      <ul className='grid gap-3 @3xl/app:grid-cols-2'>
        {projectsOf(org).map((project) => {
          const spent = spentMicro(org, monthStart(now), { projectId: project.id });
          const { limitCents: limit } = project;
          return (
            <li key={project.id}>
              <Card className='h-full'>
                <div className='flex items-start gap-2'>
                  <div className='min-w-0 flex-1'>
                    <h2 className='flex items-center gap-2 text-[16px] leading-6 font-medium'>
                      <span className='truncate'>{project.name}</span>
                      {limit !== null && spent >= limit * 1e4 && <Chip quiet>Budget used up</Chip>}
                    </h2>
                    <p className='truncate text-[13px] text-(--faint)'>
                      {plural(keysOf(org, project.id).length, 'key')} · Created {shortDate(project.createdAt)}
                    </p>
                  </div>
                  <ConsoleMenu
                    label={`Options for ${project.name}`}
                    align='end'
                    trigger={
                      <IconButton label={`Options for ${project.name}`}>
                        <MoreHorizontal size={17} />
                      </IconButton>
                    }
                    items={[
                      { label: 'Create key', onSelect: () => setOpen({ what: 'key', project }) },
                      ...(isFirst(project)
                        ? []
                        : [
                            { label: 'Edit', onSelect: () => setOpen({ what: 'edit' as const, project }) },
                            {
                              label: 'Copy ID',
                              onSelect: () =>
                                void copyText(project.id).then((ok) =>
                                  toast(ok ? 'Copied' : 'Copying is not allowed here')
                                )
                            },
                            {
                              label: 'Archive',
                              danger: true,
                              onSelect: () => setOpen({ what: 'archive' as const, project })
                            }
                          ])
                    ]}
                  />
                </div>
                <p className='mt-3 mb-2 tabular-nums'>
                  {dollars(spent)}
                  <span className='text-(--soft)'>
                    {limit === null ? ' this month' : ` of ${usd(limit)} this month`}
                  </span>
                </p>
                {limit !== null && <Bar share={spent / 1e4 / limit} />}
              </Card>
            </li>
          );
        })}
      </ul>
      {open?.what === 'edit' && <EditProject project={open.project} word={word} onClose={close} />}
      {open?.what === 'archive' && open.project && (
        <Archive project={open.project} word={word} onClose={close} />
      )}
      {open?.what === 'key' && <CreateKey projectId={open.project?.id} onClose={close} />}
    </PageBody>
  );
}
