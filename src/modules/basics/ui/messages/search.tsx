import { useState } from 'react';
import cn from 'clsx';
import { useNow } from '@/kernel/clock';
import { sms } from '@/world/comms';
import { partsOf } from '../../engine/codes';
import { shownAt } from '../../engine/directory';
import { threadKey } from '../../engine/numbers';
import { threadsState } from '../../engine/threads-state';
import { Chip, Empty, Face, IconBtn, SearchField, TAP } from '../kit';
import { useThreads } from './app';
import { shortTime } from './list';
import type { SmsMessage } from '@/contracts/comms';
import type { SurfaceProps } from '@/contracts/module';
import type { Thread } from '../../engine/threads';
import type { IconName } from '../kit';

type Kind = 'unread' | 'starred' | 'images' | 'links';
const KINDS: [Kind, string, IconName][] = [
  ['unread', 'Unread', 'mark_chat_unread'],
  ['starred', 'Starred', 'star'],
  ['images', 'Images', 'image'],
  ['links', 'Links', 'link']
];

export function SearchMessages({
  threads,
  navigate,
  back
}: {
  threads: Thread[];
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const { starred, media } = threadsState.use();
  const wanted = query.trim().toLowerCase();
  const people = wanted
    ? threads.filter(
        (t) =>
          t.shown.name.toLowerCase().includes(wanted) ||
          (wanted.replace(/\D/g, '').length > 2 && t.key.includes(wanted.replace(/\D/g, '')))
      )
    : [];
  const hits =
    wanted.length > 1 || kind
      ? threads
          .flatMap((t) => t.messages)
          .filter(
            (m) =>
              m.body.toLowerCase().includes(wanted) &&
              (kind !== 'unread' || (m.direction === 'in' && !m.read)) &&
              (kind !== 'starred' || starred.includes(m.id)) &&
              (kind !== 'images' || media[m.id]) &&
              (kind !== 'links' || partsOf(m.body).some(({ url }) => url))
          )
          .sort((a, b) => b.at - a.at)
          .slice(0, 100)
      : [];
  return (
    <section className='flex h-full flex-col bg-(--page)'>
      <SearchField
        value={query}
        onChange={setQuery}
        onClose={back}
        placeholder='Search messages'
        className='m-3 rounded-full bg-(--surface) dark:bg-(--high)'
      />
      <div className='flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]'>
        {KINDS.map(([id, label, icon]) => (
          <Chip key={id} icon={icon} on={kind === id} onClick={() => setKind(kind === id ? null : id)}>
            {label}
          </Chip>
        ))}
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-2 pb-8'>
        {!!people.length && !kind && (
          <>
            <h2 className='px-4 pt-3 pb-1 text-sm font-medium text-(--sub)'>Conversations</h2>
            {people.map((t) => (
              <button
                key={t.key}
                type='button'
                onClick={() => navigate(`/thread/${encodeURIComponent(t.address)}`)}
                className={cn('flex h-16 w-full items-center gap-4 rounded-2xl px-4 text-left', TAP)}
              >
                <Face
                  name={t.shown.name}
                  src={t.shown.avatarUrl}
                  unknown={!t.shown.known}
                  business={t.shown.business}
                />
                <span className='truncate text-base'>{t.shown.name}</span>
              </button>
            ))}
          </>
        )}
        {!!hits.length && (
          <>
            <h2 className='px-4 pt-3 pb-1 text-sm font-medium text-(--sub)'>Messages</h2>
            <MessageRows messages={hits} words={wanted} navigate={navigate} />
          </>
        )}
        {(wanted || kind) && !people.length && !hits.length && (
          <Empty
            icon='search'
            title='No results'
            text={kind ? 'Nothing here matches these filters' : `Nothing matches “${query.trim()}”`}
          />
        )}
      </div>
    </section>
  );
}

export function StarredMessages({
  navigate,
  back
}: {
  navigate: SurfaceProps['navigate'];
  back: () => void;
}): React.JSX.Element {
  useThreads();
  const { starred } = threadsState.use();
  const messages = sms
    .get()
    .messages.filter((m) => starred.includes(m.id))
    .sort((a, b) => b.at - a.at);
  return (
    <section className='flex h-full flex-col bg-(--page)'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Starred</h1>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-2 pb-8'>
        {messages.length ? (
          <MessageRows messages={messages} navigate={navigate} />
        ) : (
          <Empty
            icon='star'
            title='No starred messages'
            text='Touch and hold a message, then tap Star, to find it again here'
          />
        )}
      </div>
    </section>
  );
}

function MessageRows({
  messages,
  words = '',
  navigate
}: {
  messages: SmsMessage[];
  words?: string;
  navigate: SurfaceProps['navigate'];
}): React.JSX.Element {
  const now = useNow(60_000);
  return (
    <>
      {messages.map((m) => {
        const shown = shownAt(m.thread, m.threadName);
        const at = words ? m.body.toLowerCase().indexOf(words) : -1;
        const from = at > 30 ? at - 24 : 0;
        return (
          <button
            key={m.id}
            type='button'
            onClick={() => navigate(`/thread/${encodeURIComponent(threadKey(m.thread))}?message=${m.id}`)}
            className={cn('flex min-h-[72px] w-full items-center gap-4 rounded-2xl px-4 py-2 text-left', TAP)}
          >
            <Face name={shown.name} src={shown.avatarUrl} unknown={!shown.known} business={shown.business} />
            <span className='min-w-0 flex-1'>
              <span className='block truncate text-base'>{shown.name}</span>
              <span className='line-clamp-2 text-sm leading-5 text-(--sub)'>
                {m.direction === 'out' && 'You: '}
                {from > 0 && '…'}
                {at < 0 ? (
                  m.body || 'Photo'
                ) : (
                  <>
                    {m.body.slice(from, at)}
                    <b className='text-(--text)'>{m.body.slice(at, at + words.length)}</b>
                    {m.body.slice(at + words.length)}
                  </>
                )}
              </span>
            </span>
            <span className='self-start pt-1 text-xs text-(--sub)'>{shortTime(m.at, now)}</span>
          </button>
        );
      })}
    </>
  );
}
