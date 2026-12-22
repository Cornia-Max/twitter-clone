import { useState } from 'react';
import cn from 'clsx';
import { BrandLogo } from '@/ui/brand-logo';
import { useLongPress } from '@/ui/gestures';
import { firstChannel } from '../engine/servers';
import { channelOf, live, myId, setMe, useMe, useMyServers, useServer } from '../engine/state';
import { permissionsIn } from '../engine/permissions';
import { CompassIcon, SpeakerIcon } from './icons';
import { PointMenu, SCROLL, Tip, useShell } from './kit';
import { markServerRead, muteServer } from './server-actions';
import { ServerIcon, UserAvatar } from './user-bits';
import { dmName, othersIn } from '../engine/dms';
import type { Badges } from './use-badges';
import type { Server } from '../engine/types';
import type { Id } from '@/contracts/common';

/** White pill at the edge: small for unread, half for hover, tall for the open one. */
const Pill = ({ open, unread }: { open: boolean; unread: boolean }): React.JSX.Element => (
  <span
    aria-hidden
    className={cn(
      'absolute top-1/2 left-0 w-1 -translate-y-1/2 rounded-r-full bg-(--d-strong) transition-[height,opacity] duration-150',
      open
        ? 'h-10'
        : unread
          ? 'h-2 group-hover/pill:h-5'
          : 'h-0 opacity-0 group-hover/pill:h-5 group-hover/pill:opacity-100'
    )}
  />
);
export const Badge = ({ n, className }: { n: number; className?: string }): React.JSX.Element | null =>
  n > 0 ? (
    <span
      className={cn(
        'grid h-4 min-w-4 place-items-center rounded-full bg-[#d22d39] px-1 text-[12px] leading-none font-bold text-white',
        className
      )}
    >
      {n > 99 ? '99+' : n}
    </span>
  ) : null;

const TILE =
  'relative grid size-10 place-items-center overflow-hidden rounded-xl transition-colors duration-150';

function RailItem({
  label,
  open,
  unread,
  mentions = 0,
  onClick,
  onMenu,
  children,
  tile,
  extra
}: {
  label: string;
  open: boolean;
  unread?: boolean;
  mentions?: number;
  onClick: () => void;
  onMenu?: (at: { x: number; y: number }) => void;
  children: React.ReactNode;
  tile?: string;
  extra?: React.ReactNode;
}): React.JSX.Element {
  const press = useLongPress((point) => onMenu?.(point), { contextMenu: true, disabled: !onMenu });
  return (
    <div className='group/pill relative flex h-12 w-full items-center justify-center'>
      <Pill open={open} unread={!!unread} />
      <Tip text={<b className='text-[16px]'>{label}</b>} side='right'>
        <button
          type='button'
          aria-label={mentions ? `${label}, ${mentions} mentions` : unread ? `${label}, unread` : label}
          aria-current={open ? 'page' : undefined}
          className='relative'
          onClick={onClick}
          {...(onMenu ? press : {})}
        >
          <span className={cn(TILE, tile)}>{children}</span>
          {mentions > 0 && (
            <Badge
              n={mentions}
              className='absolute -right-1 -bottom-1 box-content border-3 border-(--d-lowest)'
            />
          )}
          {extra}
        </button>
      </Tip>
    </div>
  );
}

export function Rail({
  current,
  badges,
  className
}: {
  current: string;
  badges: Badges;
  className?: string;
}): React.JSX.Element {
  const shell = useShell();
  const servers = useMyServers();
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; server: Server } | null>(null);
  const [dragged, setDragged] = useState<Id | null>(null);
  const voice = live.use((s) => ({ channelId: s.voice?.channelId })).channelId;
  useMe();
  const drop = (before: Id): void => {
    if (!dragged || dragged === before) return;
    setMe((m) => {
      const rest = m.servers.filter((id) => id !== dragged);
      rest.splice(rest.indexOf(before), 0, dragged);
      m.servers = rest;
    });
  };
  return (
    <nav
      aria-label='Servers'
      className={cn('w-[72px] shrink-0 pt-1 pb-3 [scrollbar-width:none]!', SCROLL, className)}
    >
      <RailItem
        label='Direct Messages'
        open={current === '@me'}
        onClick={() => shell.go('/channels/@me')}
        tile={cn(
          current === '@me'
            ? 'bg-[#5865f2] text-white'
            : 'bg-(--d-active) text-(--d-text) group-hover/pill:bg-[#5865f2] group-hover/pill:text-white'
        )}
      >
        <BrandLogo brand='discord' mono size={24} />
      </RailItem>
      {Object.entries(badges.dms).map(([id, n]) => {
        const channel = channelOf(id);
        const [other] = channel ? othersIn(channel) : [];
        return channel ? (
          <RailItem
            key={id}
            label={dmName(channel)}
            open={false}
            unread
            mentions={n}
            onClick={() => shell.go(`/channels/@me/${id}`)}
            tile='rounded-full!'
          >
            <UserAvatar id={other ?? ''} size={40} />
          </RailItem>
        ) : null;
      })}
      <div className='mx-auto my-1 h-px w-8 bg-(--d-line)' />
      {servers.map((server) => (
        <div
          key={server.id}
          draggable
          onDragStart={() => setDragged(server.id)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={() => drop(server.id)}
          onDragEnd={() => setDragged(null)}
        >
          <RailItem
            label={server.name}
            open={current === server.id}
            unread={badges.server[server.id]?.unread && !badges.server[server.id]?.muted}
            mentions={badges.server[server.id]?.mentions}
            onClick={() =>
              shell.go(
                shell.narrow
                  ? `/channels/${server.id}`
                  : `/channels/${server.id}/${firstChannel(server)?.id ?? ''}`
              )
            }
            onMenu={(at) => setMenu({ at, server })}
            tile={
              current === server.id
                ? '[&>span]:bg-[#5865f2]! [&>span]:text-white!'
                : 'hover:[&>span]:bg-[#5865f2]! hover:[&>span]:text-white!'
            }
            extra={
              voice && channelOf(voice)?.serverId === server.id ? (
                <span className='absolute -top-1 -right-1 grid size-5 place-items-center rounded-full border-3 border-(--d-lowest) bg-(--d-online) text-white'>
                  <SpeakerIcon size={10} />
                </span>
              ) : undefined
            }
          >
            <ServerIcon server={server} />
          </RailItem>
        </div>
      ))}
      <RailItem
        label='Add a Server'
        open={false}
        onClick={() => shell.open({ kind: 'create-server' })}
        tile='bg-(--d-active) text-(--d-positive) group-hover/pill:bg-(--d-online) group-hover/pill:text-white'
      >
        <svg
          viewBox='0 0 24 24'
          width={20}
          height={20}
          fill='none'
          stroke='currentColor'
          strokeWidth={2.4}
          strokeLinecap='round'
          aria-hidden
        >
          <path d='M12 4v16M4 12h16' />
        </svg>
      </RailItem>
      <RailItem
        label='Discover'
        open={current === 'discover'}
        onClick={() => shell.go('/discover')}
        tile={
          current === 'discover'
            ? 'bg-(--d-online) text-white'
            : 'bg-(--d-active) text-(--d-positive) group-hover/pill:bg-(--d-online) group-hover/pill:text-white'
        }
      >
        <CompassIcon size={20} />
      </RailItem>
      <ServerPointMenu menu={menu} onClose={() => setMenu(null)} />
    </nav>
  );
}

function ServerPointMenu({
  menu,
  onClose
}: {
  menu: { at: { x: number; y: number }; server: Server } | null;
  onClose: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const server = useServer(menu?.server.id);
  const mine = server && permissionsIn(server, myId());
  const { notify } = useMe();
  const muted = !!server && !!notify[server.id]?.mutedUntil;
  return (
    <PointMenu
      at={menu?.at ?? null}
      onClose={onClose}
      label='Server menu'
      items={
        server
          ? [
              { label: 'Mark As Read', onSelect: () => markServerRead(server.id) },
              'divider',
              mine?.has('create_invite') && {
                label: 'Invite People',
                onSelect: () => shell.open({ kind: 'invite', serverId: server.id })
              },
              {
                label: muted ? 'Unmute Server' : 'Mute Server',
                onSelect: () => muteServer(server.id, !muted)
              },
              {
                label: 'Notification Settings',
                onSelect: () => shell.open({ kind: 'server-notifications', serverId: server.id })
              },
              'divider',
              mine?.has('manage_server') && {
                label: 'Server Settings',
                onSelect: () => shell.open({ kind: 'server-settings', serverId: server.id })
              },
              mine?.has('manage_channels') && {
                label: 'Create Channel',
                onSelect: () => shell.open({ kind: 'create-channel', serverId: server.id })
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
            ]
          : []
      }
    />
  );
}
