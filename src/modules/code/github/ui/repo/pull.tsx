import { useState } from 'react';
import cn from 'clsx';
import { asPerson, useMe } from '../../engine/account';
import { awaitAnswer } from '../../engine/replies';
import { checksOf, runs } from '../../engine/actions/runs';
import { comparePull } from '../../engine/pulls';
import { addEvent } from '../../engine/threads';
import { viewCommit } from '../../data/source';
import { A } from '../context';
import { Icon } from '../icon';
import { Button, Check, Counter, Dropdown, Loading } from '../kit';
import { useAsync } from '../use';
import { Comment, ReplyBox } from './comment';
import { CommitDays } from './commits';
import { Composer } from './composer';
import { at, useRepo } from './context';
import { DiffView, Squares } from './diff';
import type { ReactNode } from 'react';
import type { Comparison } from '../../engine/pulls';
import type { Thread } from '../../engine/types';
import type { IconName } from '../icon';
import type { LineSpot } from './diff';

export function usePull(thread?: Thread): Comparison | null | undefined {
  const { version } = useRepo();
  return useAsync(
    () => (thread?.pull ? comparePull(thread) : null),
    [version, thread?.pull?.sha, thread?.pull?.baseSha],
    thread?.id ?? ''
  ).data;
}

type Verdict = 'reviewed' | 'approved' | 'changes_requested';
const VERDICTS: { id: Verdict; label: string; hint: string }[] = [
  { id: 'reviewed', label: 'Comment', hint: 'Submit general feedback without explicit approval.' },
  { id: 'approved', label: 'Approve', hint: 'Submit feedback and approve merging these changes.' },
  { id: 'changes_requested', label: 'Request changes', hint: 'Submit feedback suggesting changes.' }
];

function Review({ thread }: { thread: Thread }): React.JSX.Element {
  const [text, setText] = useState('');
  const [verdict, setVerdict] = useState<Verdict>('reviewed');
  const own = thread.author.provenance === 'player';
  return (
    <Dropdown
      label='Submit review'
      className='w-[440px] max-w-[94cqw] p-4!'
      trigger={
        <Button look='primary' size='sm' caret>
          Submit review
        </Button>
      }
    >
      {(close) => (
        <div className='grid gap-4'>
          <Composer value={text} onChange={setText} placeholder='Leave a comment' rows={4} />
          {VERDICTS.map(({ id, label, hint }) => (
            <Check
              key={id}
              type='radio'
              name='verdict'
              checked={verdict === id}
              disabled={own && id !== 'reviewed'}
              onChange={() => setVerdict(id)}
              label={label}
              hint={own && id !== 'reviewed' ? 'Pull request authors can’t do this on their own work.' : hint}
            />
          ))}
          <div className='flex justify-end'>
            <Button
              look='primary'
              disabled={verdict !== 'approved' && !text.trim()}
              onClick={() => {
                addEvent(thread.id, { kind: verdict, author: asPerson(), text: text.trim() || undefined });
                awaitAnswer(thread.id);
                setText('');
                close();
              }}
            >
              Submit review
            </Button>
          </div>
        </div>
      )}
    </Dropdown>
  );
}

function Changes({ thread, data }: { thread: Thread; data: Comparison }): React.JSX.Element {
  const { base } = useRepo();
  const account = useMe();
  const [writing, setWriting] = useState<LineSpot | null>(null);
  const same = (a: LineSpot, b?: LineSpot): boolean =>
    !!b && a.path === b.path && a.side === b.side && a.number === b.number;
  const send = (spot: LineSpot, text: string): void => {
    addEvent(thread.id, { kind: 'comment', author: asPerson(), text, line: spot });
    awaitAnswer(thread.id);
    setWriting(null);
  };
  return (
    <>
      {account && thread.state === 'open' && (
        <div className='mb-3 flex justify-end'>
          <Review thread={thread} />
        </div>
      )}
      <DiffView
        files={data.files}
        href={(path) => at(base, 'blob', thread.pull?.sha ?? '', path)}
        onAdd={account && !thread.locked ? setWriting : undefined}
        below={(spot) => {
          const said = thread.events.filter((e) => same(spot, e.line));
          const open = writing && same(spot, writing);
          if (!said.length && !open) return null;
          return (
            <div className='grid gap-2'>
              {said.map((event) => (
                <Comment key={event.id} thread={thread} event={event} inline />
              ))}
              {account && (
                <ReplyBox
                  key={String(open)}
                  placeholder={said.length ? 'Reply…' : 'Add a comment on this line'}
                  onSend={(text) => send(spot, text)}
                />
              )}
            </div>
          );
        }}
      />
    </>
  );
}

export function PullTabs({
  thread,
  tab,
  comments,
  children
}: {
  thread: Thread;
  tab: string;
  comments: number;
  children: ReactNode;
}): React.JSX.Element {
  const { base, repo } = useRepo();
  const data = usePull(thread);
  const { list } = runs.use((s) => ({ list: s.list }));
  const checks = repo.own && thread.pull ? checksOf(repo.own.key, thread.pull.sha, list) : [];
  const path = `${base}/pull/${thread.num}`;
  const tabs: { id: string; to: string; icon: IconName; label: string; count?: number }[] = [
    { id: 'conversation', to: path, icon: 'comment-discussion', label: 'Conversation', count: comments },
    {
      id: 'commits',
      to: `${path}/commits`,
      icon: 'git-commit',
      label: 'Commits',
      count: data?.commits.length
    },
    ...(checks.length
      ? [
          {
            id: 'checks',
            to: `${base}/actions/runs/${checks[0].id}`,
            icon: 'checklist' as const,
            label: 'Checks',
            count: checks.length
          }
        ]
      : []),
    { id: 'files', to: `${path}/files`, icon: 'file-diff', label: 'Files changed', count: data?.files.length }
  ];
  const additions = data?.files.reduce((n, f) => n + f.additions, 0) ?? 0;
  const deletions = data?.files.reduce((n, f) => n + f.deletions, 0) ?? 0;
  return (
    <>
      <nav
        aria-label='Pull request'
        className='no-scrollbar mb-5 flex items-end overflow-x-auto border-b border-(--c-line) text-sm'
      >
        {tabs.map(({ id, to, icon, label, count }) => (
          <A
            key={id}
            to={to}
            aria-current={id === tab ? 'page' : undefined}
            className={cn(
              '-mb-px flex shrink-0 items-center gap-2 rounded-t-md border border-transparent px-3 py-2 @3xl:px-4',
              id === tab
                ? 'border-(--c-line) border-b-(--c-bg)! bg-(--c-bg)'
                : 'text-(--c-fg2) hover:text-(--c-fg)'
            )}
          >
            <Icon name={icon} className='hidden @lg:block' /> {label}{' '}
            {count !== undefined && <Counter>{count}</Counter>}
          </A>
        ))}
        {data && (
          <span className='ml-auto hidden items-center gap-1.5 pb-2 text-xs font-semibold @3xl:flex'>
            <span className='text-(--c-open)'>+{additions}</span>{' '}
            <span className='text-(--c-danger)'>−{deletions}</span>{' '}
            <Squares additions={additions} deletions={deletions} />
          </span>
        )}
      </nav>
      {tab === 'conversation' ? (
        children
      ) : !data ? (
        <Loading />
      ) : tab === 'commits' ? (
        <CommitDays commits={data.commits.map(viewCommit)} />
      ) : (
        <Changes thread={thread} data={data} />
      )}
    </>
  );
}
