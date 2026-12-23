import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { Dialog } from '@/ui/dialog';
import { EmojiPicker } from '@/ui/emoji-picker';
import { Markdown } from '@/ui/markdown';
import { SimMark } from '@/ui/sim-mark';
import { mayPost } from '../../engine/account';
import { awaitAnswer, merge } from '../../engine/community';
import { asPerson, lockOf, useMe } from '../../engine/me';
import {
  addEvent,
  editEvent,
  react,
  retitle,
  setLocked,
  setPinned,
  setStatus,
  threadPath
} from '../../engine/threads';
import {
  A,
  btn,
  btnDark,
  Drop,
  Face,
  Icon,
  input,
  line,
  link,
  Notice,
  Time,
  useFollow,
  useNav,
  wrap
} from '../kit';
import { textDiff } from './changes';
import prose from '../prose.module.css';
import { ThreadHeader } from './community';
import { Diffs } from './diff';
import type { ReactNode } from 'react';
import type { Person, Thread, ThreadEvent } from '../../engine/types';
import type { MenuEntry } from '@/ui/menu';
import type { RepoView } from './view';

export function Prose({ text }: { text: string }): React.JSX.Element {
  const follow = useFollow();
  return (
    <Markdown
      text={text}
      onLink={(url) => (follow(url), true)}
      resolveUrl={(url) => (url.startsWith('/') ? `https://huggingface.co${url}` : url)}
      className={cn(prose.code, prose.prose, prose.small)}
    />
  );
}

const head =
  'flex min-h-[38px] items-center rounded-t-lg border-b bg-linear-to-t from-gray-100 to-white px-3 py-1.5 dark:from-gray-900 dark:to-[#101623]';

/** One comment. A null text was hidden by a maintainer. */
export function Bubble({
  author,
  at,
  badge,
  text,
  edited,
  reactions = {},
  onReact,
  mine,
  menu,
  children
}: {
  author: Person;
  at: number;
  badge?: string;
  text: string | null;
  edited?: boolean;
  reactions?: Record<string, string[]>;
  onReact?: (emoji: string) => void;
  mine?: string;
  menu?: MenuEntry[];
  children?: ReactNode;
}): React.JSX.Element {
  const list = Object.entries(reactions);
  return (
    <article className={cn('rounded-lg border', line)}>
      <header className={cn(head, line)}>
        <Face src={author.avatarUrl} name={author.name} size={16} className='mr-2' />
        <A to={`/${author.name}`} className='truncate font-semibold hover:underline'>
          {author.name}
        </A>
        <SimMark provenance={author.provenance} className='ml-1.5' />
        {badge && (
          <span className={cn('ml-2 rounded-sm border px-1 text-xs text-gray-500', line)}>{badge}</span>
        )}
        <Time at={at} style='list' className='ml-2 shrink-0 text-sm text-gray-400' />
        {edited && <span className='ml-1.5 text-sm text-gray-400'>edited</span>}
        {menu && menu.length > 0 && (
          <span className='ml-auto'>
            <Drop
              label='Comment actions'
              align='end'
              items={menu}
              trigger={
                <button
                  type='button'
                  aria-label='Comment actions'
                  className='cursor-pointer p-1 text-gray-500'
                >
                  <Icon name='dots' />
                </button>
              }
            />
          </span>
        )}
      </header>
      <div className='px-3.5 py-3'>
        {children ||
          (text === null ? (
            <p className='text-gray-400 italic'>This comment has been hidden</p>
          ) : (
            <Prose text={text} />
          ))}
        {(list.length > 0 || onReact) && text !== null && !children && (
          <div className='mt-3 flex flex-wrap items-center gap-1.5'>
            {list.map(([emoji, users]) => {
              const look = cn(
                'flex h-7 items-center gap-1 rounded-full border px-2 text-sm',
                mine && users.includes(mine)
                  ? 'border-blue-300 bg-blue-50 dark:border-blue-800 dark:bg-blue-950'
                  : line
              );
              const names = users.slice(0, 12).join(', ');
              return onReact ? (
                <button
                  key={emoji}
                  type='button'
                  title={names}
                  onClick={() => onReact(emoji)}
                  className={cn(look, 'cursor-pointer')}
                >
                  {emoji} {users.length}
                </button>
              ) : (
                <span key={emoji} title={names} className={look}>
                  {emoji} {users.length}
                </span>
              );
            })}
            {onReact && (
              <EmojiPicker
                align='start'
                onPick={onReact}
                trigger={
                  <button
                    type='button'
                    aria-label='Add reaction'
                    className={cn(
                      'flex size-7 cursor-pointer items-center justify-center rounded-full border text-gray-500 hover:text-gray-800 dark:hover:text-gray-200',
                      line
                    )}
                  >
                    <Icon name='reaction' />
                  </button>
                }
              />
            )}
          </div>
        )}
      </div>
    </article>
  );
}

export function EventLine({
  author,
  at,
  text,
  commit
}: {
  author: Person;
  at: number;
  text: string;
  commit?: string;
}): React.JSX.Element {
  return (
    <p className='flex flex-wrap items-center gap-1.5 pl-3 text-[.95rem] text-gray-500'>
      <Icon name={commit ? 'branch' : 'clock-small'} className='text-gray-400' />
      <Face src={author.avatarUrl} name={author.name} />
      <A to={`/${author.name}`} className='font-semibold text-gray-700 hover:underline dark:text-gray-300'>
        {author.name}
      </A>
      <SimMark provenance={author.provenance} />
      <span className='min-w-0 break-words'>{text}</span>
      {commit && (
        <code className='rounded-sm border border-gray-200 px-1 text-xs dark:border-gray-700'>
          {commit.slice(0, 7)}
        </code>
      )}
      <Time at={at} style='list' className='text-sm text-gray-400' />
    </p>
  );
}

const SAYS: Record<Exclude<ThreadEvent['kind'], 'comment'>, (text: string) => string> = {
  status: (text) =>
    text === 'merged' ? 'changed pull request status to merged' : `changed discussion status to ${text}`,
  title: (text) => {
    const [from, to] = text.split('\n');
    return `changed discussion title from "${from}" to "${to}"`;
  },
  pin: (text) => `${text} this discussion`,
  lock: (text) => `${text} this discussion`,
  commit: () => 'merged these changes as'
};

export function OwnThread({ repo, thread }: { repo: RepoView; thread: Thread }): React.JSX.Element {
  const me = useMe();
  const { query, navigate } = useNav();
  const [editing, setEditing] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const files = thread.pull && query.get('tab') === 'files';
  const started = !!me && thread.author.provenance === 'player' && thread.author.name === me.username;
  const may = repo.mine || started;
  const open = thread.status === 'open';
  const who = asPerson(me);
  const actions: MenuEntry[] = [
    may && { label: 'Edit title', onSelect: () => setNaming(thread.title) },
    repo.mine && {
      label: thread.pinned ? 'Unpin discussion' : 'Pin discussion',
      onSelect: () => setPinned(thread.id, !thread.pinned, who)
    },
    repo.mine && {
      label: thread.locked ? 'Unlock discussion' : 'Lock discussion',
      onSelect: () => setLocked(thread.id, !thread.locked, who)
    },
    {
      label: 'Copy link',
      onSelect: () =>
        void copyText(`https://huggingface.co${threadPath(thread)}`).then(
          (done) => done && toast('Link copied')
        )
    }
  ];
  return (
    <>
      <ThreadHeader
        repo={repo}
        num={thread.num}
        title={thread.title}
        pull={thread.pull}
        status={thread.status}
        author={thread.author}
        at={thread.createdAt}
        files={files}
      >
        <Drop
          label='Discussion actions'
          align='end'
          items={actions}
          trigger={
            <button type='button' aria-label='Discussion actions' className={cn(btn, 'px-1.5! py-1.5!')}>
              <Icon name='dots' />
            </button>
          }
        />
      </ThreadHeader>
      <section className={cn(wrap, 'flex-1 space-y-6 pt-8 pb-16')}>
        {!files &&
          !(thread.events[0]?.kind === 'comment' && thread.events[0].author.name === thread.author.name) && (
            <Bubble author={thread.author} at={thread.createdAt} text=''>
              <p className='text-gray-400 italic'>No description provided.</p>
            </Bubble>
          )}
        {files ? (
          <Diffs
            repo={repo}
            files={[
              ...(thread.patch ?? []).map(({ path, before, after }) =>
                textDiff(path, before, after, !before ? 'added' : after ? 'modified' : 'deleted')
              ),
              ...(thread.files ?? []).map(({ path, size }) => ({
                path,
                kind: 'added' as const,
                hunks: [],
                added: 0,
                removed: 0,
                binary: true,
                sizeAfter: size
              }))
            ]}
          />
        ) : (
          thread.events.map((event) =>
            event.kind !== 'comment' ? (
              <EventLine
                key={event.id}
                author={event.author}
                at={event.at}
                text={SAYS[event.kind](event.text)}
                commit={event.kind === 'commit' ? event.text : undefined}
              />
            ) : (
              <Bubble
                key={event.id}
                author={event.author}
                at={event.at}
                badge={
                  event.author.name === repo.owner || (event.author.provenance === 'player' && repo.mine)
                    ? 'Owner'
                    : undefined
                }
                text={event.hidden ? null : event.text}
                edited={!!event.editedAt}
                reactions={event.reactions}
                mine={me?.username}
                onReact={me ? (emoji) => react(thread.id, event.id, emoji, me.username) : undefined}
                menu={[
                  !!me &&
                    event.author.provenance === 'player' &&
                    event.author.name === me.username && {
                      label: 'Edit',
                      onSelect: () => setEditing(event.id)
                    },
                  repo.mine && {
                    label: event.hidden ? 'Show comment' : 'Hide comment',
                    onSelect: () => editEvent(thread.id, event.id, null)
                  },
                  {
                    label: 'Copy text',
                    onSelect: () => void copyText(event.text).then((done) => done && toast('Copied'))
                  }
                ]}
              >
                {editing === event.id && (
                  <Composer
                    start={event.text}
                    action='Save'
                    onCancel={() => setEditing(null)}
                    onSend={(text) => {
                      editEvent(thread.id, event.id, text);
                      setEditing(null);
                    }}
                  />
                )}
              </Bubble>
            )
          )
        )}
        {thread.pull && open && repo.mine && !files && (
          <div
            className={cn(
              'flex flex-wrap items-center gap-3 rounded-lg border border-green-200 bg-green-50/60 px-4 py-3 dark:border-green-900 dark:bg-green-950/30'
            )}
          >
            <Icon name='branch' className='text-lg text-green-600' />
            <span className='mr-auto'>
              {`This pull request changes ${[...(thread.patch ?? []), ...(thread.files ?? [])].map(({ path }) => path).join(', ')}. `}
              <A to={`${threadPath(thread)}?tab=files`} className={link}>
                Review the changes
              </A>
            </span>
            <button
              type='button'
              className={btnDark}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const problem = await merge(thread.id, who);
                setBusy(false);
                if (problem) toast(problem);
              }}
            >
              Merge
            </button>
          </div>
        )}
        {!files &&
          (!me ? (
            <p className={cn('rounded-lg border px-4 py-6 text-center', line)}>
              <A to={`/join?next=${threadPath(thread)}`} className={link}>
                Sign up
              </A>{' '}
              or{' '}
              <A to={`/login?next=${threadPath(thread)}`} className={link}>
                log in
              </A>{' '}
              to comment
            </p>
          ) : thread.locked && !repo.mine ? (
            <Notice tone='yellow'>This discussion has been locked. Only maintainers can comment.</Notice>
          ) : !mayPost(me) ? (
            <Confirm />
          ) : (
            <Composer
              action='Comment'
              onSend={(text) => {
                addEvent(thread.id, { kind: 'comment', author: who, text });
                awaitAnswer(thread.id);
              }}
              extra={(text, clear) =>
                may && thread.status !== 'merged' ? (
                  <button
                    type='button'
                    className={btn}
                    onClick={() => {
                      if (text.trim())
                        addEvent(thread.id, { kind: 'comment', author: who, text: text.trim() });
                      clear();
                      setStatus(thread.id, open ? 'closed' : 'open', who);
                    }}
                  >
                    {open
                      ? text.trim()
                        ? 'Comment and close'
                        : thread.pull
                          ? 'Close PR'
                          : 'Close'
                      : thread.pull
                        ? 'Reopen PR'
                        : 'Reopen'}
                  </button>
                ) : null
              }
            />
          ))}
        {repo.provenance === 'mirrored' && !files && (
          <p className='text-sm text-gray-400'>
            Only this world sees this conversation. Nothing is sent to the real Hugging Face.
          </p>
        )}
      </section>
      <Dialog
        open={naming !== null}
        onClose={() => setNaming(null)}
        label='Edit title'
        className='w-full max-w-lg! rounded-xl bg-white p-5 font-source dark:bg-[#101623] dark:text-gray-200'
      >
        <h2 className='mb-3 text-lg font-semibold'>Edit title</h2>
        <input
          aria-label='Title'
          className={input}
          value={naming ?? ''}
          onChange={(event) => setNaming(event.target.value)}
        />
        <div className='mt-4 flex justify-end gap-2'>
          <button type='button' className={btn} onClick={() => setNaming(null)}>
            Cancel
          </button>
          <button
            type='button'
            className={btnDark}
            disabled={!naming?.trim()}
            onClick={() => {
              retitle(thread.id, naming ?? '', who);
              setNaming(null);
              navigate(threadPath(thread), { replace: true });
            }}
          >
            Save
          </button>
        </div>
      </Dialog>
    </>
  );
}

/** Why somebody signed in may not post. */
export function Confirm(): React.JSX.Element {
  const locked = lockOf(useMe());
  return (
    <Notice tone='yellow'>
      {locked ? (
        <>
          Your account is locked: no new repositories and no discussions, but you can still correct or delete
          what is there. {locked} Answer the mail Hugging Face sent you to have it looked at again.
        </>
      ) : (
        <>
          Confirm your email address first. The link is in the mail Hugging Face sent you;{' '}
          <A to='/settings/account' className={link}>
            send it again
          </A>{' '}
          if it is gone.
        </>
      )}
    </Notice>
  );
}

export function Composer({
  start = '',
  action,
  onSend,
  onCancel,
  extra,
  placeholder = 'Leave a comment',
  allowEmpty
}: {
  start?: string;
  action: string;
  /** Returning false keeps the text: something is still wrong. */
  onSend: (text: string) => boolean | void;
  onCancel?: () => void;
  extra?: (text: string, clear: () => void) => ReactNode;
  placeholder?: string;
  allowEmpty?: boolean;
}): React.JSX.Element {
  const [text, setText] = useState(start);
  const [preview, setPreview] = useState(false);
  const tab = (on: boolean): string =>
    cn(
      'cursor-pointer px-4 py-1.5',
      on ? cn('-mb-px border-r bg-white font-semibold dark:bg-[#0b0f19]', line) : cn('border-r', line)
    );
  return (
    <div className={cn('rounded-lg border', line)}>
      <div
        className={cn(
          'flex rounded-t-lg border-b bg-linear-to-t from-gray-100 to-white dark:from-gray-900 dark:to-[#101623]',
          line
        )}
      >
        <button
          type='button'
          aria-pressed={!preview}
          className={cn(tab(!preview), 'rounded-tl-lg')}
          onClick={() => setPreview(false)}
        >
          Edit
        </button>
        <button
          type='button'
          aria-pressed={preview}
          className={tab(preview)}
          onClick={() => setPreview(true)}
        >
          Preview
        </button>
      </div>
      <div className='p-4'>
        {preview ? (
          <div className='min-h-24'>
            {text.trim() ? <Prose text={text} /> : <p className='text-gray-400'>Nothing to preview</p>}
          </div>
        ) : (
          <textarea
            aria-label={placeholder}
            placeholder={placeholder}
            rows={5}
            value={text}
            onChange={(event) => setText(event.target.value)}
            className={cn(input, 'h-auto min-h-24 resize-y border py-2')}
          />
        )}
        <div className='mt-3 flex flex-wrap items-center justify-end gap-2'>
          <span className='mr-auto text-sm text-gray-400 @max-lg:hidden'>Markdown is supported</span>
          {extra?.(text, () => setText(''))}
          {onCancel && (
            <button type='button' className={btn} onClick={onCancel}>
              Cancel
            </button>
          )}
          <button
            type='button'
            className={btnDark}
            disabled={!allowEmpty && !text.trim()}
            onClick={() => {
              if (onSend(text.trim()) === false) return;
              setText('');
              setPreview(false);
            }}
          >
            {action}
          </button>
        </div>
      </div>
    </div>
  );
}
