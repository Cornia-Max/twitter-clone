import cn from 'clsx';
import { asPerson } from '../../engine/account';
import { addEvent } from '../../engine/threads';
import { awaitAnswer } from '../../engine/replies';
import { A } from '../context';
import { Icon } from '../icon';
import { Face, LabelChip, PersonLink, When } from '../kit';
import { Comment, ReplyBox } from './comment';
import { useRepo } from './context';
import type { ReactNode } from 'react';
import type { Thread, ThreadEvent } from '../../engine/types';
import type { IconName } from '../icon';

/** Something that happened, on the vertical line of a conversation. */
export function EventLine({
  thread,
  event
}: {
  thread: Thread;
  event: ThreadEvent;
}): React.JSX.Element | null {
  const { repo, base } = useRepo();
  const label = (name = ''): React.JSX.Element => (
    <LabelChip name={name} color={repo.own?.labels.find((l) => l.name === name)?.color ?? 'ededed'} />
  );
  const code = (text?: string): React.JSX.Element => (
    <code className='rounded-md bg-(--c-chip) px-1.5 py-0.5 font-mono text-xs text-(--c-link)'>{text}</code>
  );
  const sha = (value = ''): React.JSX.Element => (
    <A
      to={`${base}/commit/${value}`}
      className='font-mono text-(--c-fg) hover:text-(--c-link) hover:underline'
    >
      {value.slice(0, 7)}
    </A>
  );
  const plain = 'bg-(--c-muted) text-(--c-fg2)';
  const looks: Partial<Record<ThreadEvent['kind'], { icon: IconName; tone?: string; text: ReactNode }>> = {
    comment: event.line && {
      icon: 'code-review',
      text: (
        <>
          commented on <span className='font-mono text-xs'>{event.line.path}</span> line {event.line.number}
        </>
      )
    },
    closed: {
      icon:
        thread.kind === 'pull'
          ? 'git-pull-request-closed'
          : event.reason === 'completed'
            ? 'issue-closed'
            : 'skip',
      tone:
        thread.kind === 'pull'
          ? 'bg-[#cf222e] text-white'
          : event.reason === 'completed'
            ? 'bg-[#8250df] text-white'
            : 'bg-[#59636e] text-white',
      text: event.sha ? (
        <>closed this in {sha(event.sha)}</>
      ) : event.reason && thread.kind === 'issue' ? (
        <>closed this as {event.reason.replace('_', ' ')}</>
      ) : (
        'closed this'
      )
    },
    reopened: {
      icon: thread.kind === 'pull' ? 'git-pull-request' : 'issue-reopened',
      tone: 'bg-(--c-open-bg) text-white',
      text: 'reopened this'
    },
    merged: {
      icon: 'git-merge',
      tone: 'bg-[#8250df] text-white',
      text: (
        <>
          merged commit {sha(event.sha)} into {code(event.text)}
        </>
      )
    },
    labeled: { icon: 'tag', text: <>added {label(event.text)}</> },
    unlabeled: { icon: 'tag', text: <>removed {label(event.text)}</> },
    renamed: {
      icon: 'pencil',
      text: (
        <>
          changed the title <del>{event.text}</del> <b className='font-semibold text-(--c-fg)'>{event.to}</b>
        </>
      )
    },
    pushed: {
      icon: 'git-commit',
      text: (
        <>
          <span className='font-mono text-xs text-(--c-fg)'>{event.text?.split('\n')[0]}</span>{' '}
          {sha(event.sha)}
        </>
      )
    },
    approved: { icon: 'check', tone: 'bg-(--c-open-bg) text-white', text: 'approved these changes' },
    changes_requested: { icon: 'file-diff', tone: 'bg-[#cf222e] text-white', text: 'requested changes' },
    assigned: { icon: 'person', text: 'self-assigned this' },
    unassigned: { icon: 'person', text: 'removed their assignment' },
    locked: {
      icon: 'lock',
      tone: 'bg-[#1f2328] text-white dark:bg-[#656c76]',
      text: 'locked this conversation and limited it to collaborators'
    },
    unlocked: { icon: 'key', text: 'unlocked this conversation' },
    branch_deleted: { icon: 'git-branch', text: <>deleted the {code(event.text)} branch</> },
    branch_restored: { icon: 'git-branch', text: <>restored the {code(event.text)} branch</> }
  };
  const look = looks[event.kind];
  if (!look) return null;
  const answers = event.line
    ? thread.events.filter(
        (e) =>
          e !== event &&
          e.line &&
          e.line.path === event.line?.path &&
          e.line.number === event.line.number &&
          e.line.side === event.line.side
      )
    : [];
  // A conversation on one line of code is shown once, at its first comment.
  if (event.line && answers.some((e) => e.at < event.at)) return null;
  return (
    <div className='pb-4 @3xl:pl-14'>
      <div className='flex items-start gap-2 text-sm'>
        <span
          className={cn(
            'grid size-8 shrink-0 place-items-center rounded-full border-2 border-(--c-bg)',
            look.tone ?? plain
          )}
        >
          <Icon name={look.icon} />
        </span>
        <span className='flex min-w-0 flex-wrap items-center gap-x-1.5 pt-1.5 text-(--c-fg2)'>
          <Face person={event.author} /> <PersonLink person={event.author} className='text-(--c-fg)' />{' '}
          {look.text} <When at={event.at} />
        </span>
      </div>
      {(event.kind === 'approved' || event.kind === 'changes_requested') && event.text && (
        <div className='mt-2 @lg:ml-10'>
          <Comment thread={thread} event={event} inline />
        </div>
      )}
      {event.line && (
        <div className='mt-2 grid gap-2 @lg:ml-10'>
          {[event, ...answers].map((one) => (
            <Comment key={one.id} thread={thread} event={one} inline />
          ))}
          {thread.state !== 'closed' && (
            <ReplyBox
              onSend={(text) => {
                addEvent(thread.id, { kind: 'comment', author: asPerson(), text, line: event.line });
                awaitAnswer(thread.id);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}
