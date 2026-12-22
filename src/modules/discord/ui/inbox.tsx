import { useMemo, useState } from 'react';
import cn from 'clsx';
import { CheckCheck } from 'lucide-react';
import { markRead } from '../engine/messages';
import { dmName, othersIn } from '../engine/dms';
import { pathOf } from '../engine/notify';
import { canSee } from '../engine/servers';
import { guilds, messageOf, messages, myId, useMe } from '../engine/state';
import { firstUnread, mentions } from '../engine/unread';
import { ChannelIcon, InboxIcon } from './icons';
import { Empty, IconButton, SCROLL, useShell } from './kit';
import { MessageCard } from './panels';
import { useBadges } from './use-badges';
import { ServerIcon, UserAvatar } from './user-bits';
import { plural } from '@/ui/format';
import type { Channel, Message, Server } from '../engine/types';

const Where = ({ channel, server }: { channel: Channel; server?: Server }): React.JSX.Element => (
  <span className='flex min-w-0 items-center gap-2'>
    {server ? (
      <span className='overflow-hidden rounded-lg'>
        <ServerIcon server={server} size={32} />
      </span>
    ) : (
      <UserAvatar id={othersIn(channel)[0]} size={32} />
    )}
    <span className='min-w-0'>
      <span className='flex items-center gap-1 truncate text-[16px] leading-5 font-semibold text-(--d-strong)'>
        {server && <ChannelIcon kind={channel.kind} size={16} />}
        {server ? channel.name : dmName(channel)}
      </span>
      {server && <span className='block truncate text-[12px] text-(--d-muted)'>{server.name}</span>}
    </span>
  </span>
);

/** Unread channels and recent mentions, in the popover on desktop and as the Notifications tab on the phone. */
export function Inbox({ onClose, full }: { onClose?: () => void; full?: boolean }): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const badges = useBadges();
  const [tab, setTab] = useState<'unread' | 'mentions'>(full ? 'mentions' : 'unread');
  const { servers, channels } = guilds.use((s) => s);
  const byChannel = messages.use((s) => ({ all: s.byChannel })).all;

  const reachable = useMemo(
    () =>
      Object.values(channels).filter((channel) => {
        if (channel.kind === 'dm' || channel.kind === 'group')
          return channel.accountId === myId() && !channel.closed;
        const server = servers[channel.serverId ?? ''];
        return !!server && mine.servers.includes(server.id) && canSee(server, channel, myId());
      }),
    [channels, servers, mine.servers]
  );
  const mentioned = useMemo(() => {
    const out: { message: Message; channel: Channel }[] = [];
    for (const channel of reachable) {
      const reader = { id: myId(), roleIds: servers[channel.serverId ?? '']?.members[myId()]?.roleIds ?? [] };
      for (const message of byChannel[channel.id] ?? [])
        if (
          message.kind === 'text' &&
          channel.serverId &&
          mentions(message, reader, {
            repliedAuthorId: message.pingReply
              ? messageOf(channel.id, message.replyToId)?.authorId
              : undefined
          })
        )
          out.push({ message, channel });
    }
    return out.sort((a, b) => b.message.at - a.message.at).slice(0, 40);
  }, [reachable, byChannel, servers]);
  const unread = reachable
    .filter(({ id }) => badges.channel[id]?.unread && !badges.channel[id].muted)
    .sort(
      (a, b) =>
        badges.channel[b.id].mentions - badges.channel[a.id].mentions ||
        (byChannel[b.id]?.at(-1)?.at ?? 0) - (byChannel[a.id]?.at(-1)?.at ?? 0)
    )
    .slice(0, 20);

  const jump = (message: Message, channel: Channel): void => {
    onClose?.();
    shell.go(`${pathOf(channel)}/${message.id}`);
  };
  return (
    <div className={cn('flex flex-col', full ? 'min-h-0 flex-1' : 'max-h-[80cqh]')}>
      <header className={cn('shrink-0 px-4 pt-4', !full && 'bg-(--d-low)')}>
        <h2 className='flex items-center gap-2 text-[20px] leading-6 font-bold text-(--d-strong)'>
          {!full && <InboxIcon size={24} />}
          {full ? 'Notifications' : 'Inbox'}
        </h2>
        <div role='tablist' className='mt-3 flex gap-5 border-b border-(--d-line-muted)'>
          {(['unread', 'mentions'] as const).map((id) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              className={cn(
                '-mb-px border-b-2 pb-2.5 text-[16px] font-medium',
                tab === id
                  ? 'border-[#5865f2] text-(--d-strong)'
                  : 'border-transparent text-(--d-muted) hover:text-(--d-text)'
              )}
              onClick={() => setTab(id)}
            >
              {id === 'unread' ? 'Unreads' : 'Mentions'}
            </button>
          ))}
        </div>
      </header>
      <div className={cn('min-h-[240px] flex-1 space-y-4 p-4', full && 'pb-24', SCROLL)}>
        {tab === 'mentions'
          ? mentioned.map(({ message, channel }) => (
              <div key={message.id} className='space-y-2'>
                <Where channel={channel} server={servers[channel.serverId ?? '']} />
                <MessageCard
                  message={message}
                  server={servers[channel.serverId ?? '']}
                  onJump={() => jump(message, channel)}
                />
              </div>
            ))
          : unread.map((channel) => {
              const list = byChannel[channel.id] ?? [];
              const from = Math.max(0, firstUnread(list, mine.read[channel.id] ?? 0, myId()));
              const server = servers[channel.serverId ?? ''];
              return (
                <div key={channel.id} className='space-y-2'>
                  <div className='flex items-center gap-2'>
                    <button
                      type='button'
                      className='min-w-0 flex-1 text-left'
                      onClick={() => {
                        onClose?.();
                        shell.go(pathOf(channel));
                      }}
                    >
                      <Where channel={channel} server={server} />
                    </button>
                    <IconButton label='Mark as read' onClick={() => markRead(channel.id)}>
                      <CheckCheck size={18} />
                    </IconButton>
                  </div>
                  {list
                    .slice(from, from + 3)
                    .map(
                      (message) =>
                        message.kind === 'text' && (
                          <MessageCard
                            key={message.id}
                            message={message}
                            server={server}
                            onJump={() => jump(message, channel)}
                          />
                        )
                    )}
                  {list.length - from > 3 && (
                    <p className='pl-2 text-[13px] text-(--d-muted)'>
                      {plural(list.length - from, 'unread message')}
                    </p>
                  )}
                </div>
              );
            })}
        {tab === 'mentions' && !mentioned.length && (
          <Empty
            icon={<InboxIcon size={64} />}
            title='Nothing here yet'
            text='Whenever someone mentions you, it will show up here.'
          />
        )}
        {tab === 'unread' && !unread.length && (
          <Empty
            icon={<CheckCheck size={64} strokeWidth={1.4} />}
            title="You're all caught up!"
            text='You have no unread messages.'
          />
        )}
      </div>
    </div>
  );
}
