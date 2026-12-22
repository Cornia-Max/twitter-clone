import { useMemo } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { count } from '@/ui/format';
import { useLongPress } from '@/ui/gestures';
import { othersIn } from '../engine/dms';
import { onlineCount } from '../engine/catalogue';
import { nameIn, useUser } from '../engine/people';
import { canSee, memberCount } from '../engine/servers';
import { myId, talk, useMe } from '../engine/state';
import { typingAt } from '../engine/burst';
import { AnyEmoji } from './markup';
import { BoostIcon, CrownIcon } from './icons';
import { SCROLL, Tip, useShell } from './kit';
import { statusOf, UserAvatar, UserName, UserTag } from './user-bits';
import type { Channel, Server, UserId } from '../engine/types';
import type { Ms } from '@/contracts/common';

export function MemberRow({
  id,
  server,
  typing
}: {
  id: UserId;
  server?: Server;
  typing?: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const user = useUser(id);
  const offline = statusOf(id) === 'offline';
  const custom = id === myId() ? mine.customStatus : undefined;
  const boosts = server?.boosts.some(({ byId }) => byId === id);
  const press = useLongPress((at) => shell.menu(id, at, server?.id), { contextMenu: true });
  return (
    <button
      type='button'
      {...press}
      className={cn(
        'flex h-[42px] w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-(--d-hover) active:bg-(--d-active)',
        offline && 'opacity-30 hover:opacity-100'
      )}
      onClick={(event) => shell.peek(id, event.currentTarget, server?.id)}
    >
      <UserAvatar id={id} size={32} status={!offline || !server} typing={typing} />
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-1 text-[16px] leading-5 font-medium text-(--d-channel)'>
          <UserName id={id} server={server} className='text-(--d-subtle)' />
          <UserTag id={id} />
          {server?.ownerId === id && (
            <Tip text='Server Owner'>
              <span>
                <CrownIcon size={14} className='text-[#f0b132]' />
              </span>
            </Tip>
          )}
          {boosts && (
            <Tip text='Boosting this server'>
              <span className='ml-auto'>
                <BoostIcon size={14} className='text-[#ff73fa]' />
              </span>
            </Tip>
          )}
        </span>
        {(custom?.text || custom?.emoji) && (
          <span className='flex items-center gap-1 truncate text-[12px] leading-4 text-(--d-muted)'>
            {custom.emoji && <AnyEmoji value={custom.emoji} size={14} />}
            <span className='truncate'>{custom.text}</span>
          </span>
        )}
        <span className='sr-only'>{user.username}</span>
      </span>
    </button>
  );
}

/** Hoisted roles first, then everyone online, then who is away. */
export function groupMembers(
  server: Server,
  channel: Channel,
  now: Ms
): { key: string; name: string; ids: UserId[]; total?: number }[] {
  const seen = Object.keys(server.members).filter((id) => canSee(server, channel, id));
  const sorted = seen.sort((a, b) => nameIn(server, a).localeCompare(nameIn(server, b)));
  const online = sorted.filter((id) => statusOf(id, now) !== 'offline');
  const left = new Set(online);
  const groups: { key: string; name: string; ids: UserId[]; total?: number }[] = [];
  for (const role of server.roles) {
    if (!role.hoist) continue;
    const ids = online.filter((id) => left.has(id) && server.members[id].roleIds.includes(role.id));
    ids.forEach((id) => left.delete(id));
    if (ids.length) groups.push({ key: role.id, name: role.name, ids });
  }
  const rest = online.filter((id) => left.has(id));
  const everyone = onlineCount(server, online.length);
  if (rest.length)
    groups.push({
      key: 'online',
      name: 'Online',
      ids: rest,
      total: Math.max(rest.length, everyone - (online.length - rest.length))
    });
  const away = sorted.filter((id) => !online.includes(id));
  // Large servers do not list who is away.
  if (away.length && memberCount(server) <= 1000)
    groups.push({
      key: 'offline',
      name: 'Offline',
      ids: away,
      total: Math.max(away.length, memberCount(server) - everyone)
    });
  return groups;
}

export function MemberList({
  channel,
  server,
  className
}: {
  channel: Channel;
  server?: Server;
  className?: string;
}): React.JSX.Element {
  const now = useNow(MINUTE);
  const pending = talk.use((s) => ({ list: s.pending[channel.id] })).list;
  const typing = typingAt(pending ?? [], now);
  const groups = useMemo(
    () =>
      server
        ? groupMembers(server, channel, now)
        : [{ key: 'group', name: 'Members', ids: [myId(), ...othersIn(channel)], total: undefined }],
    [server, channel, now]
  );
  const big = server && server.extraMembers > 0;
  return (
    <aside aria-label='Members' className={cn('px-2 pb-4', SCROLL, className)}>
      {groups.map(({ key, name, ids, total }) => (
        <section key={key}>
          <h3 className='truncate px-2 pt-5 pb-1 text-[14px] leading-4 font-medium text-(--d-muted)'>
            {name} — {count(total ?? ids.length)}
          </h3>
          {ids.map((id) => (
            <MemberRow key={id} id={id} server={server} typing={typing.includes(id)} />
          ))}
          {!!total && total > ids.length && big && (
            <p className='px-2 py-1 text-[12px] text-(--d-muted)'>and {count(total - ids.length)} more</p>
          )}
        </section>
      ))}
    </aside>
  );
}
