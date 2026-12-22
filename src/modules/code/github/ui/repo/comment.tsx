import { useState } from 'react';
import cn from 'clsx';
import { toast } from '@/os/api';
import { copyText } from '@/ui/code-block';
import { clock } from '@/kernel/clock';
import { asPerson, useMe } from '../../engine/account';
import { patchThread } from '../../engine/state';
import { pathOf, react } from '../../engine/threads';
import { usePage } from '../context';
import { Icon } from '../icon';
import { Button, Dropdown, Face, IconButton, PersonLink, Pill, When } from '../kit';
import { Composer } from './composer';
import { useRepo } from './context';
import { RepoMarkdown } from './readme';
import type { Thread, ThreadEvent } from '../../engine/types';

const EMOJI = ['👍', '👎', '😄', '🎉', '😕', '❤️', '🚀', '👀'];

/** The eight reactions of GitHub, under a comment or a release. The names behind a number are in its title. */
export function Reactions({
  given,
  onToggle
}: {
  given: Record<string, string[]> | undefined;
  onToggle: (emoji: string, login: string) => void;
}): React.JSX.Element {
  const account = useMe();
  const { navigate } = usePage();
  const all = Object.entries(given ?? {});
  const toggle = (emoji: string): void => (account ? onToggle(emoji, account.username) : navigate('/login'));
  return (
    <div className='flex flex-wrap items-center gap-1.5 px-4 pb-3'>
      <Dropdown
        align='start'
        label='Add your reaction'
        className='min-w-0! p-1!'
        trigger={
          <button
            type='button'
            aria-label='Add your reaction'
            className='grid size-7 cursor-pointer place-items-center rounded-full border border-(--c-line-soft) bg-(--c-muted) text-(--c-fg2) hover:bg-(--c-hover)'
          >
            <Icon name='smiley' />
          </button>
        }
      >
        {(close) => (
          <div className='flex'>
            {EMOJI.map((emoji) => (
              <button
                key={emoji}
                type='button'
                aria-label={emoji}
                onClick={() => {
                  toggle(emoji);
                  close();
                }}
                className='size-8 cursor-pointer rounded-md text-lg hover:bg-(--c-hover)'
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </Dropdown>
      {all.map(([emoji, logins]) => (
        <button
          key={emoji}
          type='button'
          title={logins.join(', ')}
          onClick={() => toggle(emoji)}
          className={cn(
            'flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-2 text-xs',
            account && logins.includes(account.username)
              ? 'border-(--c-link) bg-(--c-chip)'
              : 'border-(--c-line-soft)'
          )}
        >
          {emoji} {logins.length}
        </button>
      ))}
    </div>
  );
}

/** One comment. Without a thread it is only to read. */
export function Comment({
  thread,
  event,
  description,
  inline
}: {
  thread?: Thread;
  event: ThreadEvent;
  description?: boolean;
  inline?: boolean;
}): React.JSX.Element {
  const { repo, mine } = useRepo();
  const { navigate } = usePage();
  const [editing, setEditing] = useState<string | null>(null);
  const { author, text = '' } = event;
  const own = author.provenance === 'player';
  const isOwner = author.login.toLowerCase() === repo.owner.toLowerCase();
  const isAuthor = thread && author.login === thread.author.login && !isOwner;
  const change = (next: string): void => {
    if (!thread) return;
    patchThread(thread.id, (t) => {
      const target = t.events.find(({ id }) => id === event.id);
      if (!target) return;
      target.text = next;
      target.editedAt = clock.now();
    });
  };
  const remove = (): void => {
    if (thread) patchThread(thread.id, (t) => void (t.events = t.events.filter(({ id }) => id !== event.id)));
  };
  return (
    <article className={cn('flex gap-4', !inline && 'pb-4')}>
      {!inline && (
        <span className='hidden pt-0.5 @3xl:block'>
          <Face person={author} size={40} />
        </span>
      )}
      <div
        className={cn(
          'min-w-0 flex-1 rounded-md border bg-(--c-bg)',
          own ? 'border-[#54aeff66] dark:border-[#388bfd66]' : 'border-(--c-line)'
        )}
      >
        <header
          className={cn(
            'flex min-h-9 items-center gap-2 rounded-t-md border-b py-0.5 pr-1 pl-3 text-sm text-(--c-fg2)',
            own
              ? 'border-[#54aeff66] bg-(--c-chip) dark:border-[#388bfd66]'
              : 'border-(--c-line) bg-(--c-muted)'
          )}
        >
          <span className={cn(!inline && '@3xl:hidden')}>
            <Face person={author} size={20} />
          </span>
          <span className='flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5'>
            <PersonLink person={author} className='text-(--c-fg)' />
            <span>
              {event.kind === 'reviewed' ? 'reviewed' : description ? 'opened' : 'commented'}{' '}
              <When at={event.at} />
              {event.editedAt && ' · edited'}
            </span>
          </span>
          {(isOwner || isAuthor) && (
            <Pill className='hidden @lg:inline-block'>{isOwner ? 'Owner' : 'Author'}</Pill>
          )}
          {thread && (
            <Dropdown
              label='Comment menu'
              trigger={<IconButton icon='kebab-horizontal' label='Show options' />}
              items={[
                {
                  label: 'Copy link',
                  onSelect: () =>
                    void copyText(`https://github.com${pathOf(thread)}`).then(() => toast('Copied!'))
                },
                { label: 'Copy Markdown', onSelect: () => void copyText(text).then(() => toast('Copied!')) },
                mine &&
                  thread.kind === 'issue' &&
                  !own && {
                    label: 'Reference in new issue',
                    onSelect: () =>
                      navigate(
                        `/${repo.fullName}/issues/new?body=${encodeURIComponent(`${text.replace(/^/gm, '> ')}\n\n#${thread.num}`)}`
                      )
                  },
                own && 'divider',
                own && { label: 'Edit', onSelect: () => setEditing(text) },
                (own || mine) && !description && { label: 'Delete', danger: true, onSelect: remove }
              ]}
            />
          )}
        </header>
        {editing !== null ? (
          <div className='grid gap-3 p-3'>
            <Composer autoFocus value={editing} onChange={setEditing} />
            <div className='flex justify-end gap-2'>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button
                look='primary'
                disabled={!description && !editing.trim()}
                onClick={() => {
                  change(editing.trim());
                  setEditing(null);
                }}
              >
                Update comment
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className='p-4 text-sm break-words'>
              {text.trim() ? (
                <RepoMarkdown text={text} ref_={repo.defaultBranch} />
              ) : (
                <i className='text-(--c-fg2)'>No description provided.</i>
              )}
            </div>
            {thread && (
              <Reactions
                given={event.reactions}
                onToggle={(emoji, login) => react(thread.id, event.id, emoji, login)}
              />
            )}
          </>
        )}
      </div>
    </article>
  );
}

/** The player writes back below a line of code. */
export function ReplyBox({
  placeholder = 'Reply…',
  onSend
}: {
  placeholder?: string;
  onSend: (text: string) => void;
}): React.JSX.Element {
  const account = useMe();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open)
    return (
      <button
        type='button'
        onClick={() => setOpen(true)}
        className='flex w-full cursor-pointer items-center gap-2 rounded-md border border-(--c-line) px-3 py-1.5 text-left text-sm text-(--c-fg2)'
      >
        <Face person={asPerson(account)} /> {placeholder}
      </button>
    );
  return (
    <div className='grid gap-2'>
      <Composer autoFocus rows={3} value={text} onChange={setText} />
      <div className='flex justify-end gap-2'>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
        <Button
          look='primary'
          disabled={!text.trim()}
          onClick={() => {
            onSend(text.trim());
            setText('');
            setOpen(false);
          }}
        >
          Comment
        </Button>
      </div>
    </div>
  );
}
