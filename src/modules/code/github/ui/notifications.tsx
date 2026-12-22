import { useState } from 'react';
import cn from 'clsx';
import { inbox } from '../engine/state';
import { A } from './context';
import { Icon } from './icon';
import { Blank, Button, Counter, IconButton, When } from './kit';
import type { InboxItem } from '../engine/types';
import type { IconName } from './icon';

const ICONS: Record<InboxItem['kind'], IconName> = {
  issue: 'issue-opened',
  pull: 'git-pull-request',
  star: 'star',
  fork: 'repo-forked',
  release: 'tag',
  alert: 'alert'
};
export const setItem = (id: string, change: (item: InboxItem) => void): void =>
  inbox.set((s) => {
    const item = s.items.find((one) => one.id === id);
    if (item) change(item);
  });

export function InboxRow({ item }: { item: InboxItem }): React.JSX.Element {
  return (
    <li
      className={cn(
        'group relative flex items-center gap-3 border-t border-(--c-line-soft) py-2.5 pr-2 pl-4 text-sm first:border-t-0',
        item.unread ? 'bg-(--c-bg)' : 'bg-(--c-muted)'
      )}
    >
      {item.unread && <span className='absolute left-1 size-2 rounded-full bg-(--c-link)' />}
      <Icon
        name={ICONS[item.kind]}
        className={
          item.kind === 'alert'
            ? 'text-(--c-attention)'
            : item.kind === 'issue' || item.kind === 'pull'
              ? 'text-(--c-open)'
              : 'text-(--c-fg2)'
        }
      />
      <A
        to={item.path}
        onClick={() => setItem(item.id, (i) => void (i.unread = false))}
        className='min-w-0 flex-1'
      >
        <span className='block truncate text-xs text-(--c-fg2)'>
          {item.repo} {item.num && `#${item.num}`}
        </span>
        <span className={cn('line-clamp-2', item.unread && 'font-semibold')}>{item.title}</span>
      </A>
      <span className='hidden text-xs text-(--c-fg2) @2xl:block'>{item.reason}</span>
      <span className='shrink-0 text-xs text-(--c-fg2)'>
        <When at={item.at} bare />
      </span>
      <IconButton
        icon={item.done ? 'reply' : 'check'}
        label={item.done ? 'Move to inbox' : 'Done'}
        onClick={() => setItem(item.id, (i) => Object.assign(i, { done: !i.done, unread: false }))}
      />
      <IconButton
        icon={item.unread ? 'mail' : 'dot-fill'}
        label={item.unread ? 'Mark as read' : 'Mark as unread'}
        className='hidden! @lg:grid!'
        onClick={() => setItem(item.id, (i) => void (i.unread = !i.unread))}
      />
    </li>
  );
}

export function NotificationsPage(): React.JSX.Element {
  const { items } = inbox.use((s) => ({ items: s.items }));
  const [view, setView] = useState<'inbox' | 'done'>('inbox');
  const [unread, setUnread] = useState(false);
  const [text, setText] = useState('');
  const open = items.filter((item) => !item.done);
  const shown = (view === 'done' ? items.filter((item) => item.done) : open)
    .filter((item) => !unread || item.unread)
    .filter((item) => `${item.title} ${item.repo}`.toLowerCase().includes(text.trim().toLowerCase()));
  const tab =
    'flex h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-3 text-sm hover:bg-(--c-hover)';
  return (
    <div className='mx-auto flex w-full max-w-[1280px] flex-col @3xl:min-h-full @3xl:flex-row'>
      <aside className='flex shrink-0 gap-1 border-(--c-line) p-4 @3xl:w-64 @3xl:flex-col @3xl:border-r'>
        <button
          type='button'
          onClick={() => setView('inbox')}
          className={cn(tab, view === 'inbox' && 'bg-(--c-hover) font-semibold')}
        >
          <span className='flex items-center gap-2'>
            <Icon name='inbox' className='text-(--c-fg2)' /> Inbox
          </span>
          {open.some((item) => item.unread) && <Counter>{open.filter((item) => item.unread).length}</Counter>}
        </button>
        <button
          type='button'
          onClick={() => setView('done')}
          className={cn(tab, view === 'done' && 'bg-(--c-hover) font-semibold')}
        >
          <span className='flex items-center gap-2'>
            <Icon name='check' className='text-(--c-fg2)' /> Done
          </span>
        </button>
      </aside>
      <div className='min-w-0 flex-1 p-4'>
        <div className='mb-4 flex flex-wrap items-center gap-2'>
          <span className='flex rounded-md border border-(--c-line) text-sm font-medium'>
            {[false, true].map((on) => (
              <button
                key={String(on)}
                type='button'
                onClick={() => setUnread(on)}
                className={cn(
                  'h-8 cursor-pointer px-3 first:rounded-l-md last:rounded-r-md',
                  on === unread && 'bg-[#0969da] text-white'
                )}
              >
                {on ? 'Unread' : 'All'}
              </button>
            ))}
          </span>
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='Search notifications'
            aria-label='Search notifications'
            className='h-8 min-w-0 flex-1 basis-40 rounded-md border border-(--c-line) bg-transparent px-3 text-sm outline-none focus:border-(--c-link)'
          />
          {view === 'inbox' && open.length > 0 && (
            <Button
              icon='check'
              onClick={() =>
                inbox.set((s) =>
                  s.items.forEach((item) => Object.assign(item, { done: true, unread: false }))
                )
              }
            >
              Mark all as done
            </Button>
          )}
        </div>
        {shown.length ? (
          <ul className='overflow-hidden rounded-md border border-(--c-line)'>
            {shown.map((item) => (
              <InboxRow key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          <Blank
            icon='inbox'
            title={
              view === 'done'
                ? 'Nothing is done yet'
                : text || unread
                  ? 'No matching notifications'
                  : 'All caught up!'
            }
          >
            {view === 'inbox' && !text && !unread && 'Take a break, write some code, do what you do best.'}
          </Blank>
        )}
      </div>
    </div>
  );
}
