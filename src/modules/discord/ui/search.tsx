import { useDeferredValue, useMemo, useState } from 'react';
import cn from 'clsx';
import { Search } from 'lucide-react';
import { plural } from '@/ui/format';
import { nameIn, userOf } from '../engine/people';
import { preview } from '../engine/notify';
import { canSee } from '../engine/servers';
import { guilds, messages, myId } from '../engine/state';
import { ChannelIcon } from './icons';
import { Empty, Field, SCROLL, useShell } from './kit';
import { MessageCard } from './panels';
import type { Channel, Message, Server } from '../engine/types';

export interface Query {
  words: string[];
  from?: string;
  in?: string;
  has?: string;
  before?: number;
  after?: number;
}
/** 'from: mika in: general has: link memory leak', with or without spaces after the colon. */
export function parseQuery(text: string): Query {
  const query: Query = { words: [] };
  const rest = text.replace(
    /\b(from|in|has|before|after|during):\s*("[^"]+"|\S+)/gi,
    (_, key: string, raw: string) => {
      const value = raw.replace(/^"|"$/g, '').replace(/^[@#]/, '').toLowerCase();
      const day = Date.parse(value);
      if (key === 'before' && day) query.before = day;
      else if (key === 'after' && day) query.after = day + 86_400_000;
      else if (key === 'during' && day) Object.assign(query, { after: day, before: day + 86_400_000 });
      else if (key === 'from' || key === 'in' || key === 'has') query[key] = value;
      return ' ';
    }
  );
  query.words = rest.toLowerCase().split(/\s+/).filter(Boolean);
  return query;
}
const HAS: Record<string, (message: Message) => boolean> = {
  link: ({ text }) => /https?:\/\//.test(text),
  embed: ({ embeds }) => !!embeds?.length,
  file: ({ attachments }) => !!attachments?.length,
  image: ({ attachments }) =>
    !!attachments?.some(({ kind }) => kind === 'image' || kind === 'gif' || kind === 'svg'),
  video: ({ attachments }) => !!attachments?.some(({ kind }) => kind === 'video'),
  poll: ({ poll }) => !!poll,
  pin: ({ pinnedAt }) => !!pinnedAt
};
const FILTERS: [string, string][] = [
  ['from:', 'user'],
  ['in:', 'channel'],
  ['has:', 'link, embed, file, image, video, poll or pin'],
  ['before:', 'specific date'],
  ['after:', 'specific date'],
  ['during:', 'specific date']
];

export function SearchPanel({
  channel,
  server,
  onJump,
  className
}: {
  channel: Channel;
  server?: Server;
  onClose: () => void;
  onJump: (id: string) => void;
  className?: string;
}): React.JSX.Element {
  const shell = useShell();
  const [text, setText] = useState('');
  const [oldest, setOldest] = useState(false);
  const wanted = useDeferredValue(text);
  const byChannel = messages.use((s) => ({ all: s.byChannel })).all;
  const channels = guilds.use((s) => ({ all: s.channels })).all;

  const hits = useMemo(() => {
    const query = parseQuery(wanted);
    if (
      !wanted.trim() ||
      (!query.words.length && !query.from && !query.in && !query.has && !query.before && !query.after)
    )
      return null;
    const where = server
      ? Object.values(channels).filter((c) => c.serverId === server.id && canSee(server, c, myId()))
      : [channel];
    const out: { message: Message; channel: Channel }[] = [];
    for (const place of where) {
      if (query.in && !place.name.toLowerCase().includes(query.in)) continue;
      for (const message of byChannel[place.id] ?? []) {
        if (message.kind !== 'text' && message.kind !== 'app') continue;
        if (query.before && message.at >= query.before) continue;
        if (query.after && message.at < query.after) continue;
        if (query.has && !(HAS[query.has]?.(message) ?? false)) continue;
        if (
          query.from &&
          !userOf(message.authorId).username.toLowerCase().includes(query.from) &&
          !nameIn(server, message.authorId).toLowerCase().includes(query.from)
        )
          continue;
        const haystack =
          `${preview(message, server)} ${message.embeds?.map((e) => `${e.title ?? ''} ${e.description ?? ''}`).join(' ') ?? ''}`.toLowerCase();
        if (query.words.every((word) => haystack.includes(word))) out.push({ message, channel: place });
      }
    }
    return out.sort((a, b) => (oldest ? 1 : -1) * (a.message.at - b.message.at)).slice(0, 100);
  }, [wanted, byChannel, channels, channel, server, oldest]);

  const add = (filter: string): void => setText(`${text.trim()} ${filter} `.trimStart());
  return (
    <aside aria-label='Search' className={cn('flex flex-col bg-(--d-lower)', className)}>
      <div className='shrink-0 border-b border-(--d-line-muted) p-3'>
        <Field
          autoFocus
          aria-label='Search'
          placeholder='Search'
          prefix={<Search size={18} />}
          value={text}
          onChange={(event) => setText(event.target.value)}
          inputClassName='h-9!'
        />
        {hits && (
          <div className='mt-3 flex items-center text-[14px] text-(--d-subtle)'>
            <span className='flex-1'>{hits.length ? plural(hits.length, 'Result') : 'No Results'}</span>
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type='button'
                aria-pressed={oldest === value}
                className={cn(
                  'rounded-[4px] px-2 py-1 font-medium',
                  oldest === value ? 'bg-(--d-selected) text-(--d-strong)' : 'hover:bg-(--d-hover)'
                )}
                onClick={() => setOldest(value)}
              >
                {value ? 'Old' : 'New'}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className={cn('flex-1 space-y-2 p-3', SCROLL)}>
        {!hits ? (
          <>
            <h3 className='px-2 pt-1 text-[12px] font-semibold text-(--d-muted)'>Search Options</h3>
            {FILTERS.map(([filter, hint]) => (
              <button
                key={filter}
                type='button'
                className='flex h-9 w-full items-center gap-2 rounded-[4px] px-2 text-left text-[15px] hover:bg-(--d-hover)'
                onClick={() => add(filter)}
              >
                <b className='font-semibold text-(--d-strong)'>{filter}</b>
                <span className='truncate text-(--d-muted)'>{hint}</span>
              </button>
            ))}
          </>
        ) : hits.length ? (
          hits.map(({ message, channel: place }, i) => (
            <div key={message.id}>
              {server && hits[i - 1]?.channel.id !== place.id && (
                <h3 className='flex items-center gap-1 px-1 pt-2 pb-1 text-[14px] font-semibold text-(--d-subtle)'>
                  <ChannelIcon kind={place.kind} size={16} />
                  {place.name}
                </h3>
              )}
              <MessageCard
                message={message}
                server={server}
                onJump={() =>
                  place.id === channel.id
                    ? onJump(message.id)
                    : shell.go(`/channels/${server?.id ?? '@me'}/${place.id}/${message.id}`)
                }
              />
            </div>
          ))
        ) : (
          <Empty
            icon={<Search size={56} strokeWidth={1.4} />}
            title='No results'
            text='We searched far and wide. Unfortunately, no results were found.'
          />
        )}
      </div>
    </aside>
  );
}
