import { useEffect, useState } from 'react';
import cn from 'clsx';
import { personOfApi } from '../../data/source';
import { changeOf } from '../../engine/changes';
import { adopt, mergeReal } from '../../engine/real';
import { getApi } from '../../data/client';
import { asPerson, useMe } from '../../engine/account';
import { awaitAnswer } from '../../engine/replies';
import { keyOf, threads } from '../../engine/state';
import { addEvent, commentCount, renameThread, setState, threadId } from '../../engine/threads';
import { A, usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, Face, Flash, inputClass, Loading, Offline, When } from '../kit';
import { NotFound } from '../not-found';
import { useAsync } from '../use';
import { Comment } from './comment';
import { Composer } from './composer';
import { useRepo } from './context';
import { MergeBox } from './merge-box';
import { PullTabs, usePull } from './pull';
import { ThreadSide } from './thread-side';
import { EventLine } from './thread-events';
import { rowOf, rowOfApi } from './thread-list';
import { StateIcon, Title } from './thread-row';
import type { ApiComment, ApiIssue } from '../../data/api';
import type { CloseReason, Thread } from '../../engine/types';
import type { ThreadRow } from './thread-list';

export type PullTab = 'conversation' | 'commits' | 'files';

const PILL = {
  open: 'bg-(--c-open-bg)',
  merged: 'bg-[#8250df] dark:bg-[#8957e5]',
  closedPull: 'bg-[#cf222e] dark:bg-[#da3633]',
  closed: 'bg-[#8250df] dark:bg-[#8957e5]',
  grey: 'bg-[#59636e]'
};
export function StatePill({ row }: { row: ThreadRow }): React.JSX.Element {
  const label =
    row.state === 'open' ? (row.draft ? 'Draft' : 'Open') : row.state === 'merged' ? 'Merged' : 'Closed';
  const look =
    row.draft && row.state === 'open'
      ? PILL.grey
      : row.state === 'open'
        ? PILL.open
        : row.state === 'merged'
          ? PILL.merged
          : row.kind === 'pull'
            ? PILL.closedPull
            : row.notPlanned
              ? PILL.grey
              : PILL.closed;
  return (
    <span
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white [&_svg]:text-white!',
        look
      )}
    >
      <StateIcon row={row} /> {label}
    </span>
  );
}

const Branch = ({ children, to }: { children: React.ReactNode; to?: string }): React.JSX.Element =>
  to ? (
    <A
      to={to}
      className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link) hover:underline'
    >
      {children}
    </A>
  ) : (
    <span className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link)'>
      {children}
    </span>
  );

function Heading({
  thread,
  row,
  editable
}: {
  thread?: Thread;
  row: ThreadRow;
  editable: boolean;
}): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const [editing, setEditing] = useState<string | null>(null);
  const commits = usePull(thread)?.commits.length;
  const save = (): void => {
    if (thread && editing?.trim()) renameThread(thread.id, editing, asPerson());
    setEditing(null);
  };
  const { pull } = thread ?? {};
  const merged = thread?.events.find(({ kind }) => kind === 'merged');
  return (
    <header className='mb-5 border-b border-(--c-line-soft) pb-4'>
      <div className='flex flex-wrap items-start gap-3'>
        {editing === null ? (
          <h1 className='min-w-0 flex-1 basis-60 text-[26px] leading-tight break-words @3xl:text-[32px]'>
            <Title text={row.title} /> <span className='font-light text-(--c-fg2)'>#{row.num}</span>
          </h1>
        ) : (
          <form
            className='flex min-w-0 flex-1 basis-60 gap-2'
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input
              autoFocus
              aria-label='Title'
              value={editing}
              maxLength={256}
              onChange={(e) => setEditing(e.target.value)}
              className={inputClass}
            />
            <Button type='submit' look='primary'>
              Save
            </Button>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
          </form>
        )}
        {editing === null && (
          <span className='flex gap-2'>
            {editable && (
              <Button size='sm' onClick={() => setEditing(row.title)}>
                Edit
              </Button>
            )}
            {row.kind === 'issue' && (
              <Button size='sm' look='primary' onClick={() => navigate(`${base}/issues/new`)}>
                New issue
              </Button>
            )}
          </span>
        )}
      </div>
      <div className='mt-3 flex flex-wrap items-center gap-2 text-sm text-(--c-fg2)'>
        <StatePill row={row} />
        {pull ? (
          <span className='leading-7'>
            <b className='font-semibold text-(--c-fg)'>{merged?.author.login ?? row.author.login}</b>{' '}
            {row.state === 'merged' ? 'merged' : 'wants to merge'} {commits ?? '…'}{' '}
            {commits === 1 ? 'commit' : 'commits'} into{' '}
            <Branch to={`${base}/tree/${encodeURIComponent(pull.base)}`}>
              {pull.fork ? `${repo.owner}:${pull.base}` : pull.base}
            </Branch>{' '}
            from <Branch>{pull.fork ? `${pull.fork}:${pull.head}` : pull.head}</Branch>
            {merged && (
              <>
                {' '}
                <When at={merged.at} />
              </>
            )}
          </span>
        ) : (
          <span>
            <b className='font-semibold text-(--c-fg)'>{row.author.login}</b> opened this <When at={row.at} />{' '}
            · {row.comments} {row.comments === 1 ? 'comment' : 'comments'}
          </span>
        )}
      </div>
    </header>
  );
}

const REASONS: { reason: CloseReason; label: string; description: string }[] = [
  { reason: 'completed', label: 'Close as completed', description: 'Done, closed, fixed, resolved' },
  { reason: 'not_planned', label: 'Close as not planned', description: 'Won’t fix, can’t repro, stale' },
  { reason: 'duplicate', label: 'Close as duplicate', description: 'Duplicate of another issue' }
];

function Answer({ thread, canClose }: { thread: Thread; canClose: boolean }): React.JSX.Element {
  const account = useMe();
  const [text, setText] = useState('');
  const [reason, setReason] = useState<CloseReason>('completed');
  const who = asPerson(account);
  const send = (): boolean => {
    if (!text.trim()) return false;
    addEvent(thread.id, { kind: 'comment', author: who, text: text.trim() });
    setText('');
    return true;
  };
  const say = (): void => {
    if (send()) awaitAnswer(thread.id);
  };
  const close = (why: CloseReason): void => {
    send();
    setState(thread.id, 'closed', who, { reason: why });
    awaitAnswer(thread.id);
  };
  const reopen = (): void => {
    send();
    setState(thread.id, 'open', who);
    awaitAnswer(thread.id);
  };
  const issue = thread.kind === 'issue';
  return (
    <div className='flex gap-4'>
      <span className='hidden @3xl:block'>
        <Face person={who} size={40} />
      </span>
      <div className='min-w-0 flex-1'>
        <h2 className='mb-2 text-base font-semibold'>Add a comment</h2>
        <Composer
          value={text}
          onChange={setText}
          onSubmit={say}
          placeholder='Use Markdown to format your comment'
        />
        <div className='mt-3 flex flex-wrap justify-end gap-2'>
          {canClose && thread.state === 'open' && (
            <span className='flex'>
              <Button className={issue ? 'rounded-r-none!' : undefined} onClick={() => close(reason)}>
                <Icon
                  name={
                    issue ? (reason === 'completed' ? 'issue-closed' : 'skip') : 'git-pull-request-closed'
                  }
                  className={
                    issue && reason === 'completed'
                      ? 'text-(--c-done)'
                      : issue
                        ? 'text-(--c-fg2)'
                        : 'text-(--c-danger)'
                  }
                />
                {text.trim()
                  ? 'Close with comment'
                  : issue
                    ? REASONS.find((one) => one.reason === reason)?.label
                    : 'Close pull request'}
              </Button>
              {issue && (
                <Dropdown
                  label='Close as'
                  className='w-72'
                  trigger={
                    <Button aria-label='More close options' className='rounded-l-none! border-l-0! px-2!'>
                      <Icon name='triangle-down' />
                    </Button>
                  }
                  items={REASONS.map((one) => ({
                    label: one.label,
                    description: one.description,
                    checked: one.reason === reason,
                    onSelect: () => setReason(one.reason)
                  }))}
                />
              )}
            </span>
          )}
          {canClose && thread.state === 'closed' && (
            <Button icon='issue-reopened' onClick={reopen}>
              Reopen {issue ? 'issue' : 'pull request'}
            </Button>
          )}
          <Button look='primary' disabled={!text.trim()} onClick={say}>
            Comment
          </Button>
        </div>
      </div>
    </div>
  );
}

/** The changes of a real pull request go into the files as they are here. */
function RealMerge({ thread }: { thread: Thread }): React.JSX.Element {
  const { repo, reload } = useRepo();
  const [step, setStep] = useState<'idle' | 'busy' | { error: string }>('idle');
  return (
    <div className='mt-4 rounded-md border border-(--c-line) p-4 text-sm'>
      <Button
        look='primary'
        disabled={step === 'busy' || repo.archived}
        onClick={() => {
          setStep('busy');
          void mergeReal(thread.id, asPerson()).then((done) => {
            setStep(done.ok ? 'idle' : { error: done.error });
            if (done.ok) reload();
          });
        }}
      >
        {step === 'busy' ? 'Merging…' : 'Merge pull request'}
      </Button>
      {typeof step === 'object' && (
        <p role='alert' className='mt-2 text-(--c-danger)'>
          {step.error}
        </p>
      )}
    </div>
  );
}

function Conversation({ thread }: { thread: Thread }): React.JSX.Element {
  const { mine, repo } = useRepo();
  const { navigate } = usePage();
  const account = useMe();
  const isAuthor = !!account && thread.author.provenance === 'player';
  const [, ...later] = thread.events;
  return (
    <div className='grid gap-6 @5xl:grid-cols-[minmax(0,1fr)_296px]'>
      <div className='min-w-0'>
        <div className='relative pb-4 before:absolute before:inset-y-0 before:left-4 before:-z-1 before:w-0.5 before:bg-(--c-line-soft) @3xl:before:left-[72px]'>
          <Comment thread={thread} event={thread.events[0]} description />
          {later.map((event) =>
            (event.kind === 'comment' && !event.line) || event.kind === 'reviewed' ? (
              <Comment key={event.id} thread={thread} event={event} />
            ) : (
              <EventLine key={event.id} thread={thread} event={event} />
            )
          )}
        </div>
        {thread.pull && repo.own && <MergeBox thread={thread} />}
        {thread.real && thread.kind === 'pull' && thread.state === 'open' && mine && (
          <RealMerge thread={thread} />
        )}
        <div className='mt-4 border-t-2 border-(--c-line) pt-5'>
          {!account ? (
            <Flash
              action={
                <Button size='sm' onClick={() => navigate('/login')}>
                  Sign in
                </Button>
              }
            >
              Sign in to join this conversation.
            </Flash>
          ) : thread.locked && !mine ? (
            <Flash icon='lock'>This conversation has been locked and limited to collaborators.</Flash>
          ) : repo.archived ? (
            <Flash icon='archive'>This repository is archived: nobody can comment any more.</Flash>
          ) : (
            <Answer thread={thread} canClose={mine || isAuthor} />
          )}
        </div>
      </div>
      <ThreadSide thread={thread} />
    </div>
  );
}

export function ThreadPage({ num, tab }: { num: number; tab: PullTab }): React.JSX.Element {
  const { repo, mine } = useRepo();
  const key = repo.own?.key ?? changeOf(repo.fullName)?.key ?? keyOf(repo.fullName);
  const { thread } = threads.use((s) => ({ thread: s.byId[threadId(key, num)] }));
  // Whoever runs the company takes a real conversation in hand by opening it.
  useEffect(() => {
    if (!thread && mine && !repo.own) void adopt(repo.fullName, num);
  }, [thread, mine, repo.own, repo.fullName, num]);
  if (!thread) return repo.own ? <NotFound /> : <RealThread num={num} />;
  const row = rowOf(thread);
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6 @3xl:px-8'>
      <Heading thread={thread} row={row} editable={mine || thread.author.provenance === 'player'} />
      {!repo.own && (
        <Flash icon='info' className='mb-4'>
          {thread.real
            ? 'A real conversation that goes on in this world. Nothing here is sent to the real project.'
            : 'This conversation exists only in this world. Nothing here was sent to the real project.'}
        </Flash>
      )}
      {thread.pull ? (
        <PullTabs thread={thread} tab={tab} comments={commentCount(thread)}>
          <Conversation thread={thread} />
        </PullTabs>
      ) : (
        <Conversation thread={thread} />
      )}
    </div>
  );
}

/** An issue or pull request of the real GitHub: read only. */
function RealThread({ num }: { num: number }): React.JSX.Element {
  const { repo, base } = useRepo();
  const { navigate } = usePage();
  const path = `/repos/${repo.fullName}/issues/${num}`;
  const issue = useAsync(() => getApi<ApiIssue>(path), [path], path);
  const comments = useAsync(() => getApi<ApiComment[]>(`${path}/comments?per_page=60`), [path], path).data
    ?.data;
  if (!issue.data) return <Loading />;
  if (issue.data.status === 404) return <NotFound />;
  const { data } = issue.data;
  if (!data)
    return (
      <div className='p-6'>
        <Offline retry={issue.reload} what='This conversation' />
      </div>
    );
  const row = rowOfApi(data, repo.fullName);
  const events = [
    {
      id: 'first',
      author: personOfApi(data.user),
      at: row.at,
      text: data.body ?? '',
      kind: 'comment' as const
    },
    ...(comments ?? []).map((c) => ({
      id: String(c.id),
      author: personOfApi(c.user),
      at: Date.parse(c.created_at),
      text: c.body,
      kind: 'comment' as const
    }))
  ];
  return (
    <div className='mx-auto w-full max-w-[1280px] px-4 py-6 @3xl:px-8'>
      <Heading row={row} editable={false} />
      <div className='relative before:absolute before:inset-y-0 before:left-4 before:-z-1 before:w-0.5 before:bg-(--c-line-soft) @3xl:before:left-[72px]'>
        {events.map((event) => (
          <Comment key={event.id} event={event} />
        ))}
      </div>
      <Flash
        icon='globe'
        className='mt-4'
        action={
          repo.hasIssues ? (
            <Button size='sm' onClick={() => navigate(`${base}/issues/new`)}>
              New issue
            </Button>
          ) : undefined
        }
      >
        This conversation between real people is shown as it is and cannot be answered from here.
      </Flash>
    </div>
  );
}
