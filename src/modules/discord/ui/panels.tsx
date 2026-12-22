import { useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { pinsIn, togglePin } from '../engine/messages';
import { preview } from '../engine/notify';
import { permissionsIn } from '../engine/permissions';
import { threadsOf } from '../engine/servers';
import { guilds, messagesIn, myId, useMessages } from '../engine/state';
import { Attachments } from './attachments';
import { EmbedCard } from './embeds';
import { PinIcon, ThreadIcon } from './icons';
import { Button, Empty, Field, IconButton, SCROLL, useShell } from './kit';
import { Markup } from './markup';
import { stamp } from './message';
import { UserAvatar, UserName, UserTag } from './user-bits';
import type { Channel, Message, Server } from '../engine/types';

/** A message outside its channel: pins, search results, inbox. */
export function MessageCard({
  message,
  server,
  onJump,
  children
}: {
  message: Message;
  server?: Server;
  onJump: () => void;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className='group/card relative rounded-lg border border-(--d-line-muted) bg-(--d-low) p-2 hover:bg-(--d-hover)'>
      <div className='flex gap-3'>
        <UserAvatar id={message.authorId} size={40} />
        <div className='min-w-0 flex-1'>
          <div className='flex items-baseline gap-1.5'>
            <UserName
              id={message.authorId}
              server={server}
              className='text-[16px] font-medium text-(--d-strong)'
            />
            <UserTag id={message.authorId} className='self-center' />
            <span className='shrink-0 text-[12px] text-(--d-muted)'>{stamp(message.at)}</span>
          </div>
          <div className='line-clamp-6 text-[15px] leading-[1.375rem] break-words'>
            <Markup text={message.text} server={server} />
          </div>
          {message.attachments && <Attachments items={message.attachments.slice(0, 1)} />}
          {!message.text && message.embeds?.[0] && <EmbedCard embed={message.embeds[0]} server={server} />}
        </div>
      </div>
      <div className='absolute top-2 right-2 flex gap-1 opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 @max-[44rem]:opacity-100'>
        <button
          type='button'
          className='rounded-[4px] bg-(--d-highest) px-2 py-0.5 text-[12px] font-medium text-(--d-text) shadow hover:bg-(--d-selected)'
          onClick={onJump}
        >
          Jump
        </button>
        {children}
      </div>
    </div>
  );
}

export function Pins({
  channel,
  server,
  onJump
}: {
  channel: Channel;
  server?: Server;
  onJump: (id: string) => void;
}): React.JSX.Element {
  useMessages(channel.id);
  const pins = pinsIn(channel.id);
  const mayPin = !server || permissionsIn(server, myId(), channel).has('pin');
  return (
    <div className='flex max-h-[70cqh] flex-col'>
      <header className='flex h-12 shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-4'>
        <PinIcon size={20} />
        <h2 className='text-[16px] font-semibold text-(--d-strong)'>Pinned Messages</h2>
      </header>
      <div className={`space-y-2 p-3 ${SCROLL}`}>
        {pins.map((message) => (
          <MessageCard key={message.id} message={message} server={server} onJump={() => onJump(message.id)}>
            {mayPin && (
              <button
                type='button'
                aria-label='Unpin message'
                className='grid size-6 place-items-center rounded-[4px] bg-(--d-highest)'
                onClick={() => togglePin(channel.id, message.id)}
              >
                <X size={14} />
              </button>
            )}
          </MessageCard>
        ))}
        {!pins.length && (
          <Empty icon={<PinIcon size={56} />} title="This channel doesn't have any pinned messages… yet." />
        )}
      </div>
    </div>
  );
}

export function Threads({
  channel,
  server,
  onClose
}: {
  channel: Channel;
  server: Server;
  onClose: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const [query, setQuery] = useState('');
  guilds.use((s) => ({ channels: s.channels }));
  const threads = threadsOf(channel.id)
    .filter(({ name }) => name.toLowerCase().includes(query.toLowerCase()))
    .sort(
      (a, b) => (messagesIn(b.id).at(-1)?.at ?? b.createdAt) - (messagesIn(a.id).at(-1)?.at ?? a.createdAt)
    );
  const mayCreate = permissionsIn(server, myId(), channel).has('create_threads');
  const create = (): void => {
    onClose();
    shell.open({ kind: 'thread', channelId: channel.id });
  };
  return (
    <div className='flex max-h-[70cqh] flex-col'>
      <header className='flex h-14 shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-4'>
        <ThreadIcon size={20} />
        <h2 className='text-[16px] font-semibold text-(--d-strong)'>Threads</h2>
        <Field
          className='mx-2 min-w-0 flex-1'
          aria-label='Search for Thread Name'
          placeholder='Search for Thread Name'
          prefix={<Search size={16} />}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          inputClassName='h-8! text-[14px]!'
        />
        {mayCreate && (
          <Button size='sm' onClick={create}>
            Create
          </Button>
        )}
        <IconButton label='Close' onClick={onClose}>
          <X size={18} />
        </IconButton>
      </header>
      <div className={`space-y-2 p-4 ${SCROLL}`}>
        {threads.map((thread) => {
          const last = messagesIn(thread.id).at(-1);
          return (
            <button
              key={thread.id}
              type='button'
              className='block w-full rounded-lg border border-(--d-line-muted) bg-(--d-low) p-4 text-left hover:bg-(--d-hover)'
              onClick={() => {
                onClose();
                shell.go(`/channels/${server.id}/${thread.id}`);
              }}
            >
              <span className='block truncate font-semibold text-(--d-strong)'>{thread.name}</span>
              <span className='mt-1 flex items-center gap-1.5 text-[14px] text-(--d-subtle)'>
                <UserAvatar id={last?.authorId ?? thread.ownerId ?? myId()} size={16} />
                <span className='min-w-0 truncate'>
                  {last ? preview(last, server) : 'Started this thread'}
                </span>
                <span className='ml-auto shrink-0 text-[12px] text-(--d-muted)'>
                  {stamp(last?.at ?? thread.createdAt)}
                </span>
              </span>
            </button>
          );
        })}
        {!threads.length && (
          <Empty
            icon={<ThreadIcon size={56} />}
            title='There are no threads.'
            text='Stay focused on a conversation with a thread, a temporary text channel.'
          >
            {mayCreate && (
              <Button onClick={create}>
                <Plus size={16} /> Create Thread
              </Button>
            )}
          </Empty>
        )}
      </div>
    </div>
  );
}
