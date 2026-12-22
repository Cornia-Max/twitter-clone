import { useState } from 'react';
import { MessageSquare, Search, SquarePen, X } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { ageGroup, searchChats } from '../../engine/chat/store';
import { useApp } from './app';
import { AppDialog, IconButton } from './kit';

export function SearchDialog({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { desk, go, skin } = useApp();
  const [query, setQuery] = useState('');
  const hits = searchChats(desk, query).slice(0, 60);
  const show = (id: string): void => {
    onClose();
    go('chat', id);
  };
  const groups = Object.entries(Object.groupBy(hits, ({ chat }) => ageGroup(chat.updatedAt, clock.now())));
  return (
    <AppDialog
      open
      onClose={onClose}
      label='Search chats'
      placement='top'
      fullScreenOnNarrow
      className='flex! h-[440px] max-w-[640px]! flex-col overflow-hidden! p-0!'
    >
      <form
        className='flex h-14 shrink-0 items-center gap-3 border-b border-(--line) pr-2 pl-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (hits[0]) show(hits[0].chat.id);
        }}
      >
        <Search size={18} strokeWidth={1.7} className='shrink-0 text-(--soft)' />
        <input
          autoFocus
          type='text'
          aria-label='Search chats'
          placeholder='Search chats…'
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          className='h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-(--faint)'
        />
        <IconButton label='Close search' onClick={onClose}>
          <X size={18} />
        </IconButton>
      </form>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto p-2'>
        {!query && (
          <button
            type='button'
            onClick={() => {
              onClose();
              go('home');
            }}
            className='flex h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 text-left hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:outline-none'
          >
            <SquarePen size={17} strokeWidth={1.7} /> {skin.words.newChat}
          </button>
        )}
        {groups.map(([group, found = []]) => (
          <section key={group}>
            <h3 className='px-3 pt-3 pb-1 text-xs text-(--soft)'>{group}</h3>
            {found.map(({ chat, excerpt }) => (
              <button
                key={chat.id}
                type='button'
                onClick={() => show(chat.id)}
                className='flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 text-left hover:bg-(--hover) focus-visible:bg-(--hover) focus-visible:outline-none'
              >
                <MessageSquare size={17} strokeWidth={1.7} className='shrink-0 text-(--soft)' />
                <span className='min-w-0'>
                  <span className='block truncate'>{chat.title}</span>
                  {excerpt && <span className='block truncate text-[13px] text-(--soft)'>{excerpt}</span>}
                </span>
              </button>
            ))}
          </section>
        ))}
        {!hits.length && (
          <p className='px-3 py-10 text-center text-(--soft)'>
            {query ? `No chats contain “${query}”.` : 'No chats yet.'}
          </p>
        )}
      </div>
    </AppDialog>
  );
}
