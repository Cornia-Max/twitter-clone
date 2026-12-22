import { asPerson } from '../../engine/account';
import { DEFAULT_LABELS } from '../../engine/repos';
import { patchThread, threads, threadsOf } from '../../engine/state';
import { addEvent, closedBy, setLabels } from '../../engine/threads';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, Face, LabelChip, Modal, PersonLink } from '../kit';
import { useRepo } from './context';
import { useState } from 'react';
import type { Person, Thread } from '../../engine/types';
import type { ReactNode } from 'react';

const Part = ({
  title,
  action,
  children
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}): React.JSX.Element => (
  <section className='border-b border-(--c-line-soft) py-4 text-xs first:pt-0 last:border-0'>
    <h3 className='mb-2 flex items-center justify-between font-semibold text-(--c-fg2)'>
      {title} {action}
    </h3>
    {children}
  </section>
);
const Gear = ({ label }: { label: string }): React.JSX.Element => (
  <button type='button' aria-label={label} className='cursor-pointer text-(--c-fg2) hover:text-(--c-link)'>
    <Icon name='gear' />
  </button>
);

export function ThreadSide({ thread }: { thread: Thread }): React.JSX.Element {
  const { repo, base, mine, writable } = useRepo();
  const { navigate } = usePage();
  const [deleting, setDeleting] = useState(false);
  const known = repo.own?.labels ?? [
    ...Object.entries(thread.colors ?? {}).map(([name, color]) => ({ name, color, description: '' })),
    ...DEFAULT_LABELS.filter(({ name }) => !thread.colors?.[name])
  ];
  const who = asPerson();
  const people = [
    ...new Map(thread.events.map(({ author }): [string, Person] => [author.login, author])).values()
  ];
  const reviewers = people.filter(
    (person) =>
      person.login !== thread.author.login &&
      thread.events.some(
        (e) =>
          e.author.login === person.login && ['approved', 'changes_requested', 'reviewed'].includes(e.kind)
      )
  );
  const verdict = (login: string): 'approved' | 'changes_requested' | undefined =>
    thread.events.findLast(
      (e): e is typeof e & { kind: 'approved' | 'changes_requested' } =>
        e.author.login === login && (e.kind === 'approved' || e.kind === 'changes_requested')
    )?.kind;
  const mentioned = closedBy(`${thread.title}\n${thread.events[0]?.text ?? ''}`);
  const linked = repo.own
    ? thread.pull
      ? threadsOf(repo.own.key).filter(({ num, kind }) => kind === 'issue' && mentioned.includes(num))
      : threadsOf(repo.own.key).filter(
          (t) => t.pull && closedBy(`${t.title}\n${t.events[0]?.text ?? ''}`).includes(thread.num)
        )
    : [];
  const flip = (key: 'assigned' | 'locked'): void => {
    const on = !thread[key];
    patchThread(thread.id, (t) => void (t[key] = on));
    addEvent(thread.id, {
      kind: key === 'assigned' ? (on ? 'assigned' : 'unassigned') : on ? 'locked' : 'unlocked',
      author: who
    });
  };
  return (
    <aside className='min-w-0'>
      {thread.pull && (
        <Part title='Reviewers'>
          {reviewers.length ? (
            reviewers.map((person) => (
              <p key={person.login} className='flex items-center gap-1.5 py-0.5'>
                <Face person={person} /> <PersonLink person={person} />
                {verdict(person.login) === 'approved' && (
                  <Icon name='check' label='Approved' className='ml-auto text-(--c-open)' />
                )}
                {verdict(person.login) === 'changes_requested' && (
                  <Icon name='file-diff' label='Requested changes' className='ml-auto text-(--c-danger)' />
                )}
              </p>
            ))
          ) : (
            <p className='text-(--c-fg2)'>No reviews</p>
          )}
        </Part>
      )}
      <Part title='Assignees'>
        {thread.assigned ? (
          <p className='flex items-center gap-1.5'>
            <Face person={who} /> <PersonLink person={who} />
          </p>
        ) : (
          <p className='text-(--c-fg2)'>
            No one
            {writable && (
              <>
                {' — '}
                <button
                  type='button'
                  onClick={() => flip('assigned')}
                  className='cursor-pointer hover:text-(--c-link)'
                >
                  assign yourself
                </button>
              </>
            )}
          </p>
        )}
        {thread.assigned && writable && (
          <button
            type='button'
            onClick={() => flip('assigned')}
            className='mt-1 cursor-pointer text-(--c-fg2) hover:text-(--c-link)'
          >
            Remove
          </button>
        )}
      </Part>
      <Part
        title='Labels'
        action={
          writable && (
            <Dropdown
              label='Labels'
              className='max-h-96 w-72 overflow-y-auto'
              trigger={<Gear label='Choose labels' />}
              items={known.map(({ name, color, description }) => ({
                label: (
                  <span className='flex items-center gap-2'>
                    <span className='size-3 shrink-0 rounded-full' style={{ background: `#${color}` }} />{' '}
                    {name}
                  </span>
                ),
                description,
                checked: thread.labels.includes(name),
                onSelect: () =>
                  setLabels(
                    thread.id,
                    thread.labels.includes(name)
                      ? thread.labels.filter((l) => l !== name)
                      : [...thread.labels, name],
                    who
                  )
              }))}
            />
          )
        }
      >
        {thread.labels.length ? (
          <p className='flex flex-wrap gap-1'>
            {thread.labels.map((name) => (
              <LabelChip
                key={name}
                name={name}
                color={known.find((l) => l.name === name)?.color ?? 'ededed'}
              />
            ))}
          </p>
        ) : (
          <p className='text-(--c-fg2)'>None yet</p>
        )}
      </Part>
      <Part title='Development'>
        {linked.length ? (
          linked.map((t) => (
            <A
              key={t.id}
              to={`${base}/${t.pull ? 'pull' : 'issues'}/${t.num}`}
              className='block py-0.5 font-semibold hover:text-(--c-link)'
            >
              {t.title} <span className='font-normal text-(--c-fg2)'>#{t.num}</span>
            </A>
          ))
        ) : (
          <p className='text-(--c-fg2)'>
            {thread.pull
              ? 'Successfully merging this pull request may close these issues: none yet.'
              : 'No branches or pull requests'}
          </p>
        )}
      </Part>
      <Part title={`${people.length} ${people.length === 1 ? 'participant' : 'participants'}`}>
        <p className='flex flex-wrap gap-1.5'>
          {people.map((person) => (
            <A key={person.login} to={`/${person.login}`} aria-label={person.login} title={person.login}>
              <Face person={person} size={26} />
            </A>
          ))}
        </p>
      </Part>
      {mine && repo.own && (
        <Part title='Manage'>
          <div className='grid justify-items-start gap-2'>
            <button
              type='button'
              onClick={() => flip('locked')}
              className='flex cursor-pointer items-center gap-2 font-semibold hover:text-(--c-link)'
            >
              <Icon name={thread.locked ? 'key' : 'lock'} /> {thread.locked ? 'Unlock' : 'Lock'} conversation
            </button>
            {thread.kind === 'issue' && (
              <>
                <button
                  type='button'
                  onClick={() => patchThread(thread.id, (t) => void (t.pinned = !t.pinned))}
                  className='flex cursor-pointer items-center gap-2 font-semibold hover:text-(--c-link)'
                >
                  <Icon name='pin' /> {thread.pinned ? 'Unpin' : 'Pin'} issue
                </button>
                <button
                  type='button'
                  onClick={() => setDeleting(true)}
                  className='flex cursor-pointer items-center gap-2 font-semibold hover:text-(--c-danger)'
                >
                  <Icon name='trash' /> Delete issue
                </button>
              </>
            )}
          </div>
        </Part>
      )}
      <Modal
        open={deleting}
        onClose={() => setDeleting(false)}
        title='Are you sure you want to delete this issue?'
        footer={
          <Button
            look='danger'
            className='w-full'
            onClick={() => {
              setDeleting(false);
              navigate(`${base}/issues`, { replace: true });
              threads.set((s) => void delete s.byId[thread.id]);
            }}
          >
            Delete this issue
          </Button>
        }
      >
        <ul className='list-disc pl-5'>
          <li>This cannot be undone</li>
          <li>Only administrators can delete issues</li>
          <li>
            Deletion will remove the issue from search and previous references will point to a placeholder
          </li>
        </ul>
      </Modal>
    </aside>
  );
}
