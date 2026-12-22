import { useState } from 'react';
import cn from 'clsx';
import { asPerson } from '../../engine/account';
import { awaitAnswer } from '../../engine/replies';
import { checksOf, isDone, runs } from '../../engine/actions/runs';
import { createBranch, deleteBranch } from '../../engine/commits';
import { mergeable, mergePull, revertPull } from '../../engine/pulls';
import { patchThread } from '../../engine/state';
import { addEvent } from '../../engine/threads';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { areaClass, Button, Dropdown, Flash, inputClass, Pill } from '../kit';
import { useAsync } from '../use';
import { RunIcon } from './actions';
import { useRepo } from './context';
import { usePull } from './pull';
import { useRefs } from './ref';
import type { MergeMethod } from '../../engine/pulls';
import type { Thread } from '../../engine/types';
import type { IconName } from '../icon';

const METHODS: Record<MergeMethod, { button: string; confirm: string; label: string; hint: string }> = {
  merge: {
    button: 'Merge pull request',
    confirm: 'Confirm merge',
    label: 'Create a merge commit',
    hint: 'All commits from this branch will be added to the base branch via a merge commit.'
  },
  squash: {
    button: 'Squash and merge',
    confirm: 'Confirm squash and merge',
    label: 'Squash and merge',
    hint: 'The commits from this branch will be combined into one commit in the base branch.'
  },
  rebase: {
    button: 'Rebase and merge',
    confirm: 'Confirm rebase and merge',
    label: 'Rebase and merge',
    hint: 'The commits from this branch will be rebased and added to the base branch.'
  }
};

const Row = ({
  icon,
  tone,
  title,
  children,
  action
}: {
  icon: IconName;
  tone: string;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}): React.JSX.Element => (
  <div className='flex flex-wrap items-center gap-3 border-b border-(--c-line-soft) p-4 last:border-b-0'>
    <span className={cn('grid size-8 shrink-0 place-items-center rounded-full text-white', tone)}>
      <Icon name={icon} />
    </span>
    <div className='min-w-0 flex-1 basis-48'>
      <h3 className='font-semibold'>{title}</h3>
      <div className='text-sm text-(--c-fg2)'>{children}</div>
    </div>
    {action}
  </div>
);
const GREEN = 'bg-(--c-open-bg)';
const GREY = 'bg-[#59636e]';

/** Whether it can be merged, and the button that does. */
export function MergeBox({ thread }: { thread: Thread }): React.JSX.Element | null {
  const { repo, base, writable, version, reload } = useRepo();
  const { navigate } = usePage();
  const { pull } = thread;
  const { own } = repo;
  const data = usePull(thread);
  const refs = useRefs();
  const { list } = runs.use((s) => ({ list: s.list }));
  const [method, setMethod] = useState<MergeMethod>('merge');
  const [writing, setWriting] = useState<{ title: string; body: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { data: state } = useAsync(
    () => (thread.state === 'open' ? mergeable(thread) : null),
    [version, pull?.sha, thread.state],
    thread.id
  );
  if (!pull || !own) return null;
  const allowed = (Object.keys(METHODS) as MergeMethod[]).filter((id) => own.merges[id]);
  const chosen = allowed.includes(method) ? method : (allowed[0] ?? 'merge');
  const checks = checksOf(own.key, pull.sha, list);
  const who = asPerson();
  const branchLives = !pull.fork && !!refs?.branches.some(({ name }) => name === pull.head);
  const act = async (work: () => Promise<{ ok: boolean; error?: string }>): Promise<void> => {
    setBusy(true);
    setError('');
    const done = await work();
    setBusy(false);
    if (!done.ok) setError(done.error ?? 'Something went wrong.');
    reload();
  };
  const begin = (): void => {
    const from = pull.fork ? `${pull.fork}/${pull.head}` : `${repo.owner}/${pull.head}`;
    setWriting(
      chosen === 'merge'
        ? { title: `Merge pull request #${thread.num} from ${from}`, body: thread.title }
        : chosen === 'squash'
          ? {
              title: `${thread.title} (#${thread.num})`,
              body:
                data && data.commits.length > 1
                  ? data.commits.map(({ message }) => `* ${message.trim()}`).join('\n\n')
                  : ''
            }
          : { title: '', body: '' }
    );
  };
  const merge = (): Promise<void> =>
    act(async () => {
      const done = await mergePull(thread.id, who, { method: chosen, ...(writing?.title ? writing : {}) });
      if (done.ok) {
        setWriting(null);
        awaitAnswer(thread.id);
      }
      return done;
    });

  if (thread.state === 'merged' || thread.state === 'closed') {
    if (!writable) return null;
    const removable = branchLives && pull.head !== own.defaultBranch;
    return (
      <section className='mb-4 rounded-md border border-(--c-line) @3xl:ml-14'>
        <Row
          icon={thread.state === 'merged' ? 'git-merge' : 'git-pull-request-closed'}
          tone={thread.state === 'merged' ? 'bg-[#8250df]' : GREY}
          title={
            thread.state === 'merged'
              ? 'Pull request successfully merged and closed'
              : 'Closed with unmerged commits'
          }
          action={
            <span className='flex gap-2'>
              {removable && (
                <Button
                  busy={busy}
                  onClick={() =>
                    void act(async () => {
                      const done = await deleteBranch(own.key, pull.head);
                      if (done.ok)
                        addEvent(thread.id, { kind: 'branch_deleted', author: who, text: pull.head });
                      return done;
                    })
                  }
                >
                  Delete branch
                </Button>
              )}
              {!pull.fork && refs && !branchLives && (
                <Button
                  busy={busy}
                  onClick={() =>
                    void act(async () => {
                      const done = await createBranch(own.key, pull.head, pull.sha);
                      if (done.ok)
                        addEvent(thread.id, { kind: 'branch_restored', author: who, text: pull.head });
                      return done;
                    })
                  }
                >
                  Restore branch
                </Button>
              )}
              {thread.state === 'merged' && (
                <Button
                  busy={busy}
                  onClick={() =>
                    void act(async () => {
                      const done = await revertPull(thread.id);
                      if (done.ok)
                        navigate(
                          `${base}/compare/${encodeURIComponent(pull.base)}...${encodeURIComponent(done.branch)}`
                        );
                      return done;
                    })
                  }
                >
                  Revert
                </Button>
              )}
            </span>
          }
        >
          {error ? (
            <span className='text-(--c-danger)'>{error}</span>
          ) : removable ? (
            <>You’re all set — the {pull.head} branch can be safely deleted.</>
          ) : (
            'You’re all set.'
          )}
        </Row>
      </section>
    );
  }

  const failing = checks.filter(({ status }) => status === 'failure').length;
  const waiting = checks.filter((run) => !isDone(run)).length;
  const clean = state?.ok;
  const wanted = thread.events.findLast(
    ({ kind, author }) =>
      author.login !== thread.author.login && (kind === 'approved' || kind === 'changes_requested')
  );
  return (
    <section className='mb-4 overflow-hidden rounded-md border border-(--c-line) @3xl:ml-14'>
      {wanted && (
        <Row
          icon={wanted.kind === 'approved' ? 'check' : 'file-diff'}
          tone={wanted.kind === 'approved' ? GREEN : 'bg-[#cf222e]'}
          title={wanted.kind === 'approved' ? 'Changes approved' : 'Changes requested'}
        >
          {wanted.author.login}{' '}
          {wanted.kind === 'approved'
            ? 'approved these changes.'
            : 'wants something changed before this is merged.'}
        </Row>
      )}
      {checks.length > 0 && (
        <div className='border-b border-(--c-line-soft) p-4'>
          <div className='flex items-center gap-3'>
            <span
              className={cn(
                'grid size-8 shrink-0 place-items-center rounded-full text-white',
                failing ? 'bg-[#cf222e]' : waiting ? 'bg-[#9a6700]' : GREEN
              )}
            >
              <Icon name={failing ? 'x' : waiting ? 'dot-fill' : 'check'} />
            </span>
            <h3 className='font-semibold'>
              {failing
                ? 'Some checks were not successful'
                : waiting
                  ? 'Some checks haven’t completed yet'
                  : 'All checks have passed'}
            </h3>
          </div>
          <ul className='mt-3 grid gap-1 @lg:ml-11'>
            {checks.flatMap((run) =>
              (run.jobs.length ? run.jobs : [{ name: 'Invalid workflow file', status: run.status }]).map(
                (job, i) => (
                  <li key={`${run.id}${i}`}>
                    <A
                      to={`${base}/actions/runs/${run.id}/${i}`}
                      className='flex items-center gap-2 text-sm hover:text-(--c-link)'
                    >
                      <RunIcon status={job.status} /> {run.workflow} / {job.name}
                    </A>
                  </li>
                )
              )
            )}
          </ul>
        </div>
      )}
      {!state ? (
        <Row icon='git-merge' tone={GREY} title='Checking for the ability to merge automatically…' />
      ) : clean ? (
        <Row icon='check' tone={GREEN} title='No conflicts with base branch'>
          {writable
            ? 'Merging can be performed automatically.'
            : 'Only those with write access to this repository can merge pull requests.'}
        </Row>
      ) : (
        <Row icon='alert' tone={GREY} title='This branch has conflicts that must be resolved'>
          <ul className='mt-1 font-mono text-xs'>
            {!state.ok && state.conflicts.map((path) => <li key={path}>{path}</li>)}
          </ul>
          Merge {pull.base} into {pull.head} on the command line, fix the files, and push.
        </Row>
      )}
      {writable && (
        <div className='bg-(--c-muted) p-4'>
          {error && (
            <Flash tone='danger' icon='alert' className='mb-3'>
              {error}
            </Flash>
          )}
          {pull.draft ? (
            <div className='flex flex-wrap items-center gap-3'>
              <Pill>Draft</Pill>
              <p className='min-w-0 flex-1 text-sm text-(--c-fg2)'>
                This pull request is still a work in progress. Draft pull requests cannot be merged.
              </p>
              <Button onClick={() => patchThread(thread.id, (t) => void (t.pull && (t.pull.draft = false)))}>
                Ready for review
              </Button>
            </div>
          ) : writing ? (
            <div className='grid gap-3'>
              {chosen !== 'rebase' && (
                <>
                  <input
                    aria-label='Commit message'
                    value={writing.title}
                    onChange={(e) => setWriting({ ...writing, title: e.target.value })}
                    className={inputClass}
                  />
                  <textarea
                    aria-label='Extended description'
                    rows={3}
                    value={writing.body}
                    onChange={(e) => setWriting({ ...writing, body: e.target.value })}
                    className={areaClass}
                  />
                </>
              )}
              <div className='flex gap-2'>
                <Button look='primary' busy={busy} onClick={() => void merge()}>
                  {METHODS[chosen].confirm}
                </Button>
                <Button onClick={() => setWriting(null)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className='flex'>
              <Button
                look={clean ? 'primary' : 'default'}
                disabled={!clean}
                className='rounded-r-none!'
                onClick={begin}
              >
                <Icon name='git-merge' /> {METHODS[chosen].button}
              </Button>
              <Dropdown
                align='start'
                label='Merge options'
                className='w-80'
                trigger={
                  <Button
                    look={clean ? 'primary' : 'default'}
                    disabled={!clean}
                    aria-label='Select merge method'
                    className='rounded-l-none! border-l-white/30! px-2!'
                  >
                    <Icon name='triangle-down' />
                  </Button>
                }
                items={allowed.map((id) => ({
                  label: <b className='font-semibold'>{METHODS[id].label}</b>,
                  description: METHODS[id].hint,
                  checked: id === chosen,
                  onSelect: () => setMethod(id)
                }))}
              />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
