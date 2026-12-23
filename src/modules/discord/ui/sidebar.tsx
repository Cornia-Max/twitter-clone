import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ChevronDown, Plus, X } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { useLongPress } from '@/ui/gestures';
import { count } from '@/ui/format';
import { useMediaUrl } from '@/ui/media-url';
import { SimMark } from '@/ui/sim-mark';
import { copyText } from '@/ui/code-block';
import { closeDm, dmName, openDms, othersIn } from '../engine/dms';
import { markRead } from '../engine/messages';
import { nameIn } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { publicServer } from '../engine/catalogue';
import {
  boostCount,
  boostLevel,
  canSee,
  channelsOf,
  deleteChannel,
  memberCount,
  moveChannel,
  threadsOf
} from '../engine/servers';
import { channelOf, guilds, live, messages, myId, setMe, useMe } from '../engine/state';
import { hangUp, joinVoice, toggleDeafen, toggleMute, voiceMap } from '../engine/voice';
import {
  AddUserIcon,
  BoostIcon,
  ChannelIcon,
  ChannelsRolesIcon,
  FriendsIcon,
  GearIcon,
  HangUpIcon,
  HeadphonesIcon,
  HeadphonesOffIcon,
  MicIcon,
  MicOffIcon,
  NitroIcon
} from './icons';
import { DropMenu, IconButton, PointMenu, SCROLL, Tip, useShell } from './kit';
import { EventsRow } from './events';
import { AnyEmoji } from './markup';
import { Badge } from './rail';
import { FOREVER, setChannelNotify } from './server-actions';
import { ServerBadge, UserAvatar, UserName, UserTag } from './user-bits';
import type { MenuEntry } from '@/ui/menu';
import type { Badges } from './use-badges';
import type { Channel, Server } from '../engine/types';
import type { Id } from '@/contracts/common';

/* ------------------------------------------------------- servers -------------------------------------------------- */

export function serverMenu(server: Server, shell: ReturnType<typeof useShell>): MenuEntry[] {
  const mine = permissionsIn(server, myId());
  return [
    {
      label: 'Server Boost',
      icon: <BoostIcon size={18} className='text-[#ff73fa]' />,
      onSelect: () => shell.open({ kind: 'boost', serverId: server.id })
    },
    'divider',
    server.kind === 'public' && {
      label: 'About This Server',
      onSelect: () => shell.open({ kind: 'about', serverId: server.id })
    },
    mine.has('create_invite') && {
      label: 'Invite to Server',
      icon: <AddUserIcon size={18} />,
      onSelect: () => shell.open({ kind: 'invite', serverId: server.id })
    },
    mine.has('manage_server') && {
      label: 'Server Settings',
      icon: <GearIcon size={18} />,
      onSelect: () => shell.open({ kind: 'server-settings', serverId: server.id })
    },
    mine.has('manage_channels') && {
      label: 'Create Channel',
      icon: <Plus size={18} />,
      onSelect: () => shell.open({ kind: 'create-channel', serverId: server.id })
    },
    mine.has('manage_channels') && {
      label: 'Create Category',
      icon: <Plus size={18} />,
      onSelect: () => shell.open({ kind: 'create-channel', serverId: server.id, category: true })
    },
    'divider',
    {
      label: 'Notification Settings',
      onSelect: () => shell.open({ kind: 'server-notifications', serverId: server.id })
    },
    {
      label: 'Edit Server Profile',
      onSelect: () => shell.open({ kind: 'nickname', serverId: server.id, userId: myId() })
    },
    server.ownerId !== myId() && 'divider',
    server.ownerId !== myId() && {
      label: 'Leave Server',
      danger: true,
      onSelect: () => shell.open({ kind: 'leave', serverId: server.id })
    }
  ];
}

export function ServerSidebar({
  server,
  currentId,
  badges,
  narrow
}: {
  server: Server;
  currentId?: Id;
  badges: Badges;
  narrow?: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const now = useNow(MINUTE);
  const banner = useMediaUrl(server.bannerUrl);
  const { channels } = guilds.use((s) => ({ channels: s.channels }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- people move between rooms with the time
  const voices = useMemo(() => voiceMap(server, now), [server, now, channels]);
  const visible = useMemo(() => {
    const all = Object.values(channels)
      .filter((channel) => channel.serverId === server.id && channel.kind !== 'thread')
      .sort((a, b) => a.position - b.position);
    return all.filter((channel) => channel.kind === 'category' || canSee(server, channel, myId()));
  }, [channels, server]);
  // Text first, voice below, inside every group.
  const inside = (parentId?: Id): Channel[] =>
    visible
      .filter(
        (channel) =>
          channel.kind !== 'category' &&
          channel.parentId === parentId &&
          (!mine.hidden?.includes(channel.id) || channel.id === currentId)
      )
      .sort((a, b) => Number(a.kind === 'voice') - Number(b.kind === 'voice'));
  const manage = permissionsIn(server, myId()).has('manage_channels');
  const level = boostLevel(server);
  const entry = publicServer(server.catalogueId);
  const row = (channel: Channel): React.JSX.Element => (
    <ChannelRow
      key={channel.id}
      channel={channel}
      server={server}
      current={currentId === channel.id}
      currentId={currentId}
      badges={badges}
      people={voices.get(channel.id) ?? []}
    />
  );
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      <header
        className={cn(
          'relative shrink-0',
          !narrow && 'border-b border-(--d-line-muted)',
          banner && 'h-[136px]'
        )}
      >
        {banner && (
          <>
            <img
              src={banner}
              alt=''
              referrerPolicy='no-referrer'
              className='absolute inset-0 size-full object-cover'
            />
            <div className='absolute inset-0 bg-linear-to-b from-black/60 via-black/30 to-black/5' />
          </>
        )}
        <div className={cn('relative flex items-center gap-2', narrow ? 'px-4 pt-4 pb-2' : 'h-12 px-2')}>
          <DropMenu
            label='Server actions'
            align='start'
            className='w-[220px]'
            items={serverMenu(server, shell)}
            trigger={
              <button
                type='button'
                className={cn(
                  'flex min-w-0 items-center gap-1 rounded-lg px-2 py-1 text-left font-semibold',
                  banner ? 'text-white' : 'text-(--d-strong)',
                  narrow
                    ? '-ml-2 text-[20px] leading-6 font-bold'
                    : 'text-[16px] leading-5 hover:bg-(--d-hover)'
                )}
              >
                <ServerBadge of={entry?.real ?? { community: server.community || !!entry }} />
                {level > 0 && (
                  <Tip text={`Level ${level}`} side='bottom'>
                    <span>
                      <BoostIcon size={16} className='text-[#ff73fa]' />
                    </span>
                  </Tip>
                )}
                <span className='truncate'>{server.name}</span>
                <ChevronDown size={18} className='shrink-0' />
              </button>
            }
          />
          <span className='flex-1' />
          {permissionsIn(server, myId()).has('create_invite') && (
            <IconButton
              label='Invite to Server'
              side='bottom'
              className={cn(narrow && 'size-9 rounded-full! bg-(--d-active)')}
              onClick={() => shell.open({ kind: 'invite', serverId: server.id })}
            >
              <AddUserIcon size={20} />
            </IconButton>
          )}
        </div>
        {(narrow || entry?.real) && server.kind === 'public' && (
          <button
            type='button'
            className={cn(
              'relative flex max-w-full items-center gap-1.5 text-left text-[13px]',
              banner && narrow ? 'text-white/90' : 'text-(--d-subtle)',
              narrow
                ? 'px-4 pb-3'
                : banner
                  ? 'absolute! bottom-2 left-2 rounded-lg bg-(--d-lowest)/85 px-2 py-0.5'
                  : 'px-4 pb-2'
            )}
            onClick={() => shell.open({ kind: 'about', serverId: server.id })}
          >
            <span className='truncate'>
              {count(memberCount(server))} Members{server.community ? ' · Community' : ''}
            </span>
            {entry?.real && <SimMark provenance='simulated' />}
          </button>
        )}
      </header>
      <div className={cn('flex-1 pt-3 pb-24', SCROLL)}>
        {boostCount(server) > 0 && level < 3 && (
          <button
            type='button'
            className='mx-2 mb-2 block w-[calc(100%-16px)] rounded-lg px-2 py-1.5 text-left text-[14px] text-(--d-channel) hover:bg-(--d-hover)'
            onClick={() => shell.open({ kind: 'boost', serverId: server.id })}
          >
            <span className='flex justify-between'>
              <span className='font-medium'>Boost Goal</span>
              <span>
                {boostCount(server)}/{[2, 7, 14][level]} Boosts
              </span>
            </span>
            <span className='mt-1.5 block h-2 overflow-hidden rounded-full bg-(--d-selected)'>
              <span
                className='block h-full rounded-full bg-gradient-to-r from-[#8547c6] to-[#ff73fa]'
                style={{ width: `${(boostCount(server) / [2, 7, 14][level]) * 100}%` }}
              />
            </span>
          </button>
        )}
        <EventsRow
          serverId={server.id}
          manage={permissionsIn(server, myId()).has('manage_server')}
          onOpen={() => shell.open({ kind: 'events', serverId: server.id })}
        />
        {entry?.real && (
          <>
            <button
              type='button'
              aria-current={currentId === 'customize' ? 'page' : undefined}
              className={cn(
                'mx-2 mb-0.5 flex h-8 w-[calc(100%-16px)] items-center gap-1.5 rounded-lg px-2 text-left text-[16px] font-medium @max-[44rem]:h-10',
                currentId === 'customize'
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-channel) hover:bg-(--d-hover) hover:text-(--d-strong)'
              )}
              onClick={() => shell.go(`/channels/${server.id}/customize`)}
            >
              <ChannelsRolesIcon size={20} className='shrink-0' /> Channels &amp; Roles
            </button>
            <div className='mx-4 my-2 h-px bg-(--d-line-muted)' />
          </>
        )}
        {inside(undefined).map(row)}
        {visible
          .filter(({ kind }) => kind === 'category')
          .map((category) => {
            const closed = mine.collapsed.includes(category.id);
            const children = inside(category.id);
            // Closed categories still show what is unread and where one is.
            const shown = closed
              ? children.filter(
                  ({ id }) => id === currentId || (badges.channel[id]?.unread && !badges.channel[id]?.muted)
                )
              : children;
            if (!children.length && !manage) return null;
            return (
              <section key={category.id} className='mt-4'>
                <CategoryHeader category={category} closed={closed} manage={manage} />
                {shown.map(row)}
              </section>
            );
          })}
      </div>
    </div>
  );
}

function CategoryHeader({
  category,
  closed,
  manage
}: {
  category: Channel;
  closed: boolean;
  manage: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useLongPress(setMenu, { contextMenu: true, disabled: !manage });
  return (
    <div className='group/cat flex h-6 items-center pr-3 pl-4' {...press}>
      <button
        type='button'
        aria-expanded={!closed}
        className='flex min-w-0 flex-1 items-center gap-0.5 text-left text-[14px] leading-4 font-medium text-(--d-channel) hover:text-(--d-strong)'
        onClick={() =>
          setMe(
            (m) =>
              void (m.collapsed = closed
                ? m.collapsed.filter((id) => id !== category.id)
                : [...m.collapsed, category.id])
          )
        }
      >
        <span className='truncate'>{category.name}</span>
        <ChevronDown
          size={12}
          strokeWidth={2.6}
          className={cn('shrink-0 transition-transform', closed && '-rotate-90')}
        />
      </button>
      {manage && (
        <IconButton
          bare
          label='Create Channel'
          className='opacity-0 group-hover/cat:opacity-100 focus-visible:opacity-100 @max-[44rem]:opacity-100'
          onClick={() =>
            shell.open({ kind: 'create-channel', serverId: category.serverId ?? '', parentId: category.id })
          }
        >
          <Plus size={18} />
        </IconButton>
      )}
      <PointMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={[
          {
            label: 'Edit Category',
            onSelect: () => shell.open({ kind: 'channel-settings', channelId: category.id })
          },
          { label: 'Move Up', onSelect: () => moveChannel(category.id, -1) },
          { label: 'Move Down', onSelect: () => moveChannel(category.id, 1) },
          'divider',
          {
            label: 'Delete Category',
            danger: true,
            onSelect: () =>
              shell.open({
                kind: 'confirm',
                title: 'Delete Category',
                text: `Are you sure you want to delete "${category.name}"? Its channels stay.`,
                action: 'Delete Category',
                danger: true,
                run: () => deleteChannel(category.id)
              })
          }
        ]}
      />
    </div>
  );
}

function ChannelRow({
  channel,
  server,
  current,
  currentId,
  badges,
  people
}: {
  channel: Channel;
  server: Server;
  current: boolean;
  currentId?: Id;
  badges: Badges;
  people: Id[];
}): React.JSX.Element {
  const shell = useShell();
  const { notify } = useMe();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useLongPress(setMenu, { contextMenu: true });
  const voice = live.use((s) => ({ voice: s.voice })).voice;
  const badge = badges.channel[channel.id];
  const bright = current || (badge?.unread && !badge.muted);
  const mine = permissionsIn(server, myId(), channel);
  const locked = channel.overwrites.some(({ id, deny }) => id === server.id && deny.includes('view'));
  const isVoice = channel.kind === 'voice';
  const here = voice?.channelId === channel.id;
  const inside = isVoice ? [...(here ? [myId(), ...voice.memberIds] : people)] : [];
  const muted = !!notify[server.id]?.channels?.[channel.id]?.mutedUntil;
  const threads = isVoice
    ? []
    : threadsOf(channel.id).filter(
        (thread) =>
          channel.kind !== 'forum' &&
          !thread.archived &&
          (thread.id === currentId ||
            (badges.channel[thread.id]?.unread ?? false) ||
            thread.ownerId === myId())
      );
  const open = (): void => {
    if (isVoice && mine.has('connect')) joinVoice(channel.id);
    shell.go(`/channels/${server.id}/${channel.id}`);
  };
  return (
    <div className='relative px-2'>
      {bright && !current && (
        <span aria-hidden className='absolute top-3 left-0 h-2 w-1 rounded-r-full bg-(--d-strong)' />
      )}
      <div
        {...press}
        className={cn(
          'group/ch my-px flex items-center rounded-lg pr-2',
          current ? 'bg-(--d-selected)' : 'hover:bg-(--d-hover) active:bg-(--d-active)',
          badge?.muted && !current && 'opacity-50'
        )}
      >
        <button
          type='button'
          aria-current={current ? 'page' : undefined}
          aria-label={`${channel.name}${badge?.mentions ? `, ${badge.mentions} mentions` : badge?.unread ? ', unread' : ''}`}
          className='flex h-8 min-w-0 flex-1 items-center gap-1.5 pl-2 text-left @max-[44rem]:h-10'
          onClick={open}
        >
          <ChannelIcon
            kind={channel.kind}
            locked={locked}
            size={20}
            className={current ? 'text-(--d-subtle)' : 'text-(--d-channel)'}
          />
          <span
            className={cn(
              'truncate text-[16px] leading-5 font-medium',
              bright ? 'text-(--d-strong)' : 'text-(--d-channel) group-hover/ch:text-(--d-text)'
            )}
          >
            {channel.name}
          </span>
        </button>
        <Badge n={badge?.mentions ?? 0} />
        {isVoice && !!channel.userLimit && (
          <span className='rounded-[4px] bg-(--d-lowest) px-1 text-[12px] text-(--d-muted) tabular-nums'>
            {String(inside.length).padStart(2, '0')} / {String(channel.userLimit).padStart(2, '0')}
          </span>
        )}
        {mine.has('manage_channels') && (
          <IconButton
            bare
            label='Edit Channel'
            className={cn('ml-1.5', current ? '@max-[44rem]:hidden' : 'hidden group-hover/ch:grid')}
            onClick={() => shell.open({ kind: 'channel-settings', channelId: channel.id })}
          >
            <GearIcon size={16} />
          </IconButton>
        )}
      </div>
      {threads.map((thread) => (
        <button
          key={thread.id}
          type='button'
          className={cn(
            'ml-[30px] flex h-8 w-[calc(100%-30px)] items-center rounded-lg px-2 text-left text-[15px] font-medium',
            thread.id === currentId
              ? 'bg-(--d-selected) text-(--d-strong)'
              : 'text-(--d-channel) hover:bg-(--d-hover)'
          )}
          onClick={() => shell.go(`/channels/${server.id}/${thread.id}`)}
        >
          <span className='flex-1 truncate'>{thread.name}</span>
          <Badge n={badges.channel[thread.id]?.mentions ?? 0} />
        </button>
      ))}
      {inside.length > 0 && (
        <ul className='mb-2 pl-8'>
          {inside.map((id) => (
            <li key={id}>
              <button
                type='button'
                className='flex h-8 w-full items-center gap-2 rounded-lg px-2 text-left text-[14px] font-medium text-(--d-channel) hover:bg-(--d-hover) hover:text-(--d-text)'
                onClick={(event) => shell.peek(id, event.currentTarget, server.id)}
              >
                <VoiceAvatar id={id} channelId={channel.id} />
                <span className='min-w-0 flex-1 truncate'>{nameIn(server, id)}</span>
                {id === myId() && voice?.muted && <MicOffIcon size={14} />}
              </button>
            </li>
          ))}
        </ul>
      )}
      <PointMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={[
          { label: 'Mark As Read', disabled: !badge?.unread, onSelect: () => markRead(channel.id) },
          'divider',
          mine.has('create_invite') && {
            label: 'Invite to Channel',
            onSelect: () => shell.open({ kind: 'invite', serverId: server.id, channelId: channel.id })
          },
          {
            label: 'Copy Link',
            onSelect: () =>
              void copyText(`https://discord.com/channels/${server.id}/${channel.id}`).then(() =>
                shell.toast('Link copied')
              )
          },
          'divider',
          {
            label: muted ? 'Unmute Channel' : 'Mute Channel',
            onSelect: () =>
              setChannelNotify(server.id, channel.id, { mutedUntil: muted ? undefined : FOREVER })
          },
          {
            label: 'Notification Settings',
            onSelect: () => shell.open({ kind: 'server-notifications', serverId: server.id })
          },
          mine.has('manage_channels') && 'divider',
          mine.has('manage_channels') && {
            label: 'Edit Channel',
            onSelect: () => shell.open({ kind: 'channel-settings', channelId: channel.id })
          },
          mine.has('manage_channels') && { label: 'Move Up', onSelect: () => moveChannel(channel.id, -1) },
          mine.has('manage_channels') && { label: 'Move Down', onSelect: () => moveChannel(channel.id, 1) },
          mine.has('manage_channels') && {
            label: 'Delete Channel',
            danger: true,
            onSelect: () =>
              shell.open({
                kind: 'confirm',
                title: 'Delete Channel',
                text: `Are you sure you want to delete #${channel.name}? This cannot be undone.`,
                action: 'Delete Channel',
                danger: true,
                run: () => {
                  deleteChannel(channel.id);
                  if (current)
                    shell.go(
                      `/channels/${server.id}/${channelsOf(server.id).find(({ kind }) => kind === 'text')?.id ?? ''}`,
                      { replace: true }
                    );
                }
              })
          }
        ]}
      />
    </div>
  );
}

function VoiceAvatar({ id, channelId }: { id: Id; channelId: Id }): React.JSX.Element {
  const now = useNow(500);
  const voice = live.use((s) => ({ voice: s.voice })).voice;
  const speaking =
    voice?.channelId === channelId &&
    voice.lines.some((line) => line.userId === id && line.at <= now && now < line.endsAt);
  return <UserAvatar id={id} size={24} ring={speaking} />;
}

/* --------------------------------------------------- direct messages --------------------------------------------- */

export function DmSidebar({
  currentId,
  tab,
  badges,
  narrow
}: {
  currentId?: Id;
  tab?: string;
  badges: Badges;
  narrow?: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  guilds.use((s) => ({ channels: s.channels }));
  messages.use((s) => ({ by: s.byChannel }));
  const incoming = Object.values(mine.relations).filter(({ kind }) => kind === 'incoming').length;
  const list = openDms();
  const link = 'flex h-[42px] w-full items-center gap-3 rounded-lg px-2 text-left text-[16px] font-medium';
  return (
    <div className='flex min-h-0 flex-1 flex-col'>
      {narrow ? (
        <header className='px-4 pt-4 pb-1'>
          <h1 className='text-[20px] leading-6 font-bold text-(--d-strong)'>Messages</h1>
          <div className='mt-3 flex gap-2'>
            <button
              type='button'
              className='flex h-9 flex-1 items-center gap-2 rounded-full bg-(--d-active) px-4 text-[15px] text-(--d-muted)'
              onClick={() => shell.open({ kind: 'switcher' })}
            >
              Search
            </button>
            <button
              type='button'
              className='flex h-9 items-center gap-2 rounded-full bg-(--d-active) px-4 text-[14px] font-medium'
              onClick={() => shell.go('/channels/@me/friends/add')}
            >
              <AddUserIcon size={18} /> Add Friends
            </button>
          </div>
        </header>
      ) : (
        <header className='flex h-12 shrink-0 items-center border-b border-(--d-line-muted) p-2'>
          <button
            type='button'
            className='h-8 w-full rounded-lg bg-(--d-active) px-2 text-center text-[14px] font-medium text-(--d-text) hover:bg-(--d-selected)'
            onClick={() => shell.open({ kind: 'switcher' })}
          >
            Find or start a conversation
          </button>
        </header>
      )}
      <div className={cn('flex-1 px-2 pt-2 pb-24', SCROLL)}>
        <button
          type='button'
          aria-current={tab === 'friends' ? 'page' : undefined}
          className={cn(
            link,
            tab === 'friends'
              ? 'bg-(--d-selected) text-(--d-strong)'
              : 'text-(--d-channel) hover:bg-(--d-hover) hover:text-(--d-text)'
          )}
          onClick={() => shell.go('/channels/@me/friends')}
        >
          <span className='grid w-8 place-items-center'>
            <FriendsIcon />
          </span>
          <span className='flex-1'>Friends</span>
          <Badge n={incoming} />
        </button>
        <button
          type='button'
          aria-current={tab === 'store' ? 'page' : undefined}
          className={cn(
            link,
            tab === 'store'
              ? 'bg-(--d-selected) text-(--d-strong)'
              : 'text-(--d-channel) hover:bg-(--d-hover) hover:text-(--d-text)'
          )}
          onClick={() => shell.go('/store')}
        >
          <span className='grid w-8 place-items-center'>
            <NitroIcon />
          </span>
          Nitro
        </button>
        <div className='group/dm mt-3 flex h-8 items-center border-t border-(--d-line-muted) px-2 pt-3 pb-1 text-[14px] font-medium text-(--d-channel)'>
          <h2 className='flex-1'>Direct Messages</h2>
          <IconButton bare label='Create DM' onClick={() => shell.open({ kind: 'new-group' })}>
            <Plus size={16} />
          </IconButton>
        </div>
        <ul className='mt-2'>
          {list.map((channel) => (
            <DmRow
              key={channel.id}
              channel={channel}
              current={channel.id === currentId}
              unread={badges.dms[channel.id] ?? 0}
            />
          ))}
        </ul>
        {!list.length && (
          <p className='px-2 py-6 text-center text-[14px] text-(--d-muted)'>
            No conversations yet. Write to someone from a server you share, or add a friend.
          </p>
        )}
      </div>
    </div>
  );
}

function DmRow({
  channel,
  current,
  unread
}: {
  channel: Channel;
  current: boolean;
  unread: number;
}): React.JSX.Element {
  const shell = useShell();
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const press = useLongPress(setMenu, { contextMenu: true });
  const others = othersIn(channel);
  const group = channel.kind === 'group';
  const close = (): void => {
    closeDm(channel.id);
    if (current) shell.go('/channels/@me/friends', { replace: true });
  };
  const muted = !!useMe().notify['@me']?.channels?.[channel.id]?.mutedUntil;
  return (
    <li
      className={cn(
        'group/row my-px flex items-center rounded-lg pr-2',
        current ? 'bg-(--d-selected)' : 'hover:bg-(--d-hover) active:bg-(--d-active)',
        muted && 'opacity-50'
      )}
      {...press}
    >
      <button
        type='button'
        aria-current={current ? 'page' : undefined}
        className='flex h-[42px] min-w-0 flex-1 items-center gap-3 px-2 text-left'
        onClick={() => shell.go(`/channels/@me/${channel.id}`)}
      >
        {group ? <GroupIcon channel={channel} size={32} /> : <UserAvatar id={others[0]} size={32} status />}
        <span className='min-w-0 flex-1'>
          <span
            className={cn(
              'flex items-center gap-1 text-[16px] leading-5 font-medium',
              current || unread ? 'text-(--d-strong)' : 'text-(--d-channel) group-hover/row:text-(--d-text)'
            )}
          >
            <span className='truncate'>{dmName(channel)}</span>
            {!group && <UserTag id={others[0]} />}
          </span>
          {group && (
            <span className='block text-[12px] leading-4 text-(--d-muted)'>{others.length + 1} Members</span>
          )}
        </span>
      </button>
      {unread > 0 ? (
        <Badge n={unread} />
      ) : (
        <button
          type='button'
          aria-label={group ? 'Leave Group' : 'Close DM'}
          className='text-(--d-muted) opacity-0 group-hover/row:opacity-100 hover:text-(--d-strong) focus-visible:opacity-100'
          onClick={close}
        >
          <X size={16} />
        </button>
      )}
      <PointMenu
        at={menu}
        onClose={() => setMenu(null)}
        items={[
          { label: 'Mark As Read', disabled: !unread, onSelect: () => markRead(channel.id) },
          'divider',
          !group && { label: 'Profile', onSelect: () => shell.open({ kind: 'profile', userId: others[0] }) },
          group && {
            label: 'Add Friends to Group',
            onSelect: () => shell.open({ kind: 'new-group', channelId: channel.id })
          },
          {
            label: muted ? 'Unmute' : 'Mute',
            onSelect: () => setChannelNotify('@me', channel.id, { mutedUntil: muted ? undefined : FOREVER })
          },
          { label: group ? 'Leave Group' : 'Close DM', danger: group, onSelect: close }
        ]}
      />
    </li>
  );
}

export function GroupIcon({ channel, size }: { channel: Channel; size: number }): React.JSX.Element {
  const [a, b] = othersIn(channel);
  const small = Math.round(size * 0.68);
  return (
    <span className='relative shrink-0' style={{ width: size, height: size }}>
      {a && <UserAvatar id={a} size={small} className='absolute! top-0 left-0' />}
      {b && (
        <UserAvatar
          id={b}
          size={small}
          className='absolute! right-0 bottom-0 rounded-full border-2 border-(--d-lowest)'
        />
      )}
    </span>
  );
}

/* --------------------------------------------------- the player's panel ------------------------------------------- */

const STATUS_TEXT = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do Not Disturb',
  invisible: 'Invisible'
} as const;

export function UserPanel(): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const id = myId();
  const { voice, muted, deafened } = live.use((s) => ({ voice: !!s.voice, ...s.mic }));
  return (
    <section
      aria-label='User area'
      className='absolute inset-x-2 bottom-2 z-10 rounded-lg border border-(--d-line-muted) bg-(--d-low) shadow-[0_4px_12px_rgb(0_0_0/.12)]'
    >
      {voice && <VoicePanel />}
      <div className='flex h-[56px] items-center px-2'>
        <button
          type='button'
          className='group/me flex min-w-0 flex-1 items-center gap-2 rounded-lg py-1 pr-2 pl-0.5 text-left hover:bg-(--d-hover)'
          onClick={(event) => shell.peek(id, event.currentTarget)}
        >
          <UserAvatar id={id} size={32} status />
          <span className='min-w-0'>
            <UserName
              id={id}
              plain
              className='block text-[14px] leading-[18px] font-semibold text-(--d-strong)'
            />
            <span className='flex items-center gap-1 truncate text-[12px] leading-[14px] text-(--d-muted)'>
              {mine.customStatus?.emoji && <AnyEmoji value={mine.customStatus.emoji} size={12} />}
              <span className='truncate'>{mine.customStatus?.text || STATUS_TEXT[mine.status]}</span>
            </span>
          </span>
        </button>
        <IconButton
          label={muted ? 'Unmute' : 'Mute'}
          className={muted ? 'text-(--d-critical)!' : ''}
          onClick={toggleMute}
        >
          {muted ? <MicOffIcon size={20} /> : <MicIcon size={20} />}
        </IconButton>
        <IconButton
          label={deafened ? 'Undeafen' : 'Deafen'}
          className={deafened ? 'text-(--d-critical)!' : ''}
          onClick={toggleDeafen}
        >
          {deafened ? <HeadphonesOffIcon size={20} /> : <HeadphonesIcon size={20} />}
        </IconButton>
        <IconButton label='User Settings' onClick={() => shell.open({ kind: 'user-settings' })}>
          <GearIcon size={20} />
        </IconButton>
      </div>
    </section>
  );
}

function VoicePanel(): React.JSX.Element | null {
  const shell = useShell();
  const voice = live.use((s) => ({ voice: s.voice })).voice;
  const channel = channelOf(voice?.channelId);
  const server = guilds.use((s) => ({ server: s.servers[channel?.serverId ?? ''] })).server;
  if (!voice || !channel) return null;
  return (
    <div className='flex items-center gap-2 border-b border-(--d-line-muted) p-2'>
      <button
        type='button'
        className='min-w-0 flex-1 rounded-lg px-1 text-left'
        onClick={() => shell.go(`/channels/${server?.id ?? '@me'}/${channel.id}`)}
      >
        <span className='flex items-center gap-1 text-[14px] font-semibold text-(--d-positive)'>
          <svg viewBox='0 0 16 16' width={16} height={16} fill='currentColor' aria-hidden>
            <path d='M2 11h2v3H2zM6 8h2v6H6zM10 5h2v9h-2zM14 2h1.500v12H14z' />
          </svg>
          {voice.call === 'ringing' ? 'Calling…' : 'Voice Connected'}
        </span>
        <span className='block truncate text-[12px] text-(--d-muted) hover:underline'>
          {server ? `${channel.name} / ${server.name}` : dmName(channel)}
        </span>
      </button>
      <IconButton label='Disconnect' onClick={() => hangUp()}>
        <HangUpIcon size={20} />
      </IconButton>
    </div>
  );
}
