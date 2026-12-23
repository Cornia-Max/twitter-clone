import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, Search, X } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { useLongPress } from '@/ui/gestures';
import { dmWith } from '../engine/dms';
import { acceptFriend, requestFriend, unfriend } from '../engine/dm';
import { useUser, userOf } from '../engine/people';
import { useMe } from '../engine/state';
import { ChatIcon, DotsIcon, FriendsIcon } from './icons';
import { Button, Empty, Field, IconButton, SCROLL, useShell } from './kit';
import { statusOf, UserAvatar, UserTag } from './user-bits';
import type { FriendResult } from '../engine/dm';
import type { Relationship, UserId } from '../engine/types';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';
const TABS: { id: Tab; label: string }[] = [
  { id: 'online', label: 'Online' },
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'blocked', label: 'Blocked' }
];
export const asTab = (text: string | undefined): Tab =>
  [...TABS.map(({ id }) => id), 'add' as const].find((id) => id === text) ?? 'online';

export function Friends({ tab, onBack }: { tab: Tab; onBack?: () => void }): React.JSX.Element {
  const shell = useShell();
  const { relations } = useMe();
  const [query, setQuery] = useState('');
  useNow(MINUTE);
  const incoming = Object.values(relations).filter(({ kind }) => kind === 'incoming').length;
  const list = Object.entries(relations)
    .filter(([id, { kind }]) => {
      const user = userOf(id);
      if (!`${user.name} ${user.username}`.toLowerCase().includes(query.toLowerCase())) return false;
      if (tab === 'pending') return kind === 'incoming' || kind === 'outgoing';
      if (tab === 'blocked') return kind === 'blocked';
      return kind === 'friend' && (tab === 'all' || statusOf(id) !== 'offline');
    })
    .sort(([a, x], [b, y]) =>
      tab === 'pending' ? y.at - x.at : userOf(a).name.localeCompare(userOf(b).name)
    );
  const go = (id: Tab): void => shell.go(`/channels/@me/friends/${id}`, { replace: true });
  return (
    <section aria-label='Friends' className='flex min-h-0 min-w-0 flex-1 flex-col'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 border-b border-(--d-line-muted) px-2',
          shell.narrow ? 'h-14' : 'h-12'
        )}
      >
        {onBack ? (
          <IconButton label='Back' side='bottom' className='size-10' onClick={onBack}>
            <ArrowLeft />
          </IconButton>
        ) : (
          <FriendsIcon className='ml-2 text-(--d-muted)' />
        )}
        <h1 className='text-[16px] font-semibold text-(--d-strong)'>Friends</h1>
        <span aria-hidden className='mx-1 text-(--d-muted)'>
          •
        </span>
        <div role='tablist' className='flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]'>
          {TABS.map(({ id, label }) => (
            <button
              key={id}
              type='button'
              role='tab'
              aria-selected={tab === id}
              className={cn(
                'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-[16px] font-medium @max-[44rem]:px-2.5 @max-[44rem]:text-[14px]',
                tab === id
                  ? 'bg-(--d-selected) text-(--d-strong)'
                  : 'text-(--d-subtle) hover:bg-(--d-hover) hover:text-(--d-strong)'
              )}
              onClick={() => go(id)}
            >
              {label}
              {id === 'pending' && incoming > 0 && (
                <span className='grid h-4 min-w-4 place-items-center rounded-full bg-[#d22d39] px-1 text-[12px] leading-none font-bold text-white'>
                  {incoming}
                </span>
              )}
            </button>
          ))}
          <button
            type='button'
            role='tab'
            aria-selected={tab === 'add'}
            className={cn(
              'h-8 shrink-0 rounded-lg px-3 text-[14px] font-medium',
              tab === 'add'
                ? 'bg-[#5865f2]/20 text-(--d-brandtext)'
                : 'bg-[#5865f2] text-white hover:bg-[#4752c4]'
            )}
            onClick={() => go('add')}
          >
            Add Friend
          </button>
        </div>
      </header>
      <div className='flex min-h-0 flex-1'>
        {tab === 'add' ? (
          <AddFriend />
        ) : (
          <div className={cn('flex-1 px-5 pt-3 pb-24 @max-[44rem]:px-3', SCROLL)}>
            <Field
              aria-label='Search'
              placeholder='Search'
              prefix={<Search size={18} />}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              inputClassName='h-10!'
            />
            <h2 className='mt-4 mb-2 px-2 text-[14px] font-medium text-(--d-muted)'>
              {{ online: 'Online', all: 'All friends', pending: 'Pending', blocked: 'Blocked', add: '' }[tab]}{' '}
              — {list.length}
            </h2>
            {list.map(([id, { kind }]) => (
              <Row key={id} id={id} kind={kind} />
            ))}
            {!list.length && (
              <Empty
                icon={<FriendsIcon size={72} />}
                title={
                  query
                    ? 'Nobody matches'
                    : {
                        online: "No one's around to play with Wumpus.",
                        all: 'No friends yet',
                        pending: 'There are no pending friend requests.',
                        blocked: "You can't unblock nobody.",
                        add: ''
                      }[tab]
                }
                text={
                  !query && tab === 'all'
                    ? 'People you meet in servers can become friends: open their profile, or add them by username.'
                    : undefined
                }
              >
                {tab === 'all' && !query && <Button onClick={() => go('add')}>Add Friend</Button>}
              </Empty>
            )}
          </div>
        )}
        <aside className='hidden w-[360px] shrink-0 border-l border-(--d-line-muted) p-4 @min-[75rem]:block'>
          <h2 className='mt-2 mb-4 text-[20px] leading-6 font-semibold text-(--d-strong)'>Active Now</h2>
          <div className='p-4 text-center'>
            <h3 className='text-[16px] leading-5 font-semibold text-(--d-strong)'>It’s quiet for now…</h3>
            <p className='mt-1 text-[14px] leading-[18px] text-(--d-subtle)'>
              When a friend starts an activity, like playing a game or hanging out on voice, we’ll show it
              here!
            </p>
          </div>
        </aside>
      </div>
    </section>
  );
}

function Row({ id, kind }: { id: UserId; kind: Relationship }): React.JSX.Element {
  const shell = useShell();
  const user = useUser(id);
  const status = statusOf(id);
  const text =
    kind === 'incoming'
      ? 'Incoming Friend Request'
      : kind === 'outgoing'
        ? 'Outgoing Friend Request'
        : kind === 'blocked'
          ? 'Blocked'
          : { online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline' }[status];
  const press = useLongPress((at) => shell.menu(id, at), { contextMenu: true });
  const round = 'size-9 rounded-full! bg-(--d-active)';
  return (
    <div
      {...press}
      className='group/fr flex h-[62px] items-center gap-3 rounded-lg border-t border-(--d-line-muted) px-2 hover:border-transparent hover:bg-(--d-hover)'
    >
      <button
        type='button'
        className='flex min-w-0 flex-1 items-center gap-3 text-left'
        onClick={() =>
          kind === 'friend'
            ? shell.go(`/channels/@me/${dmWith(id).id}`)
            : shell.open({ kind: 'profile', userId: id })
        }
      >
        <UserAvatar id={id} size={32} status />
        <span className='min-w-0'>
          <span className='flex items-center gap-1.5 text-[16px] leading-5 font-semibold text-(--d-strong)'>
            <span className='truncate'>{user.name}</span>
            <UserTag id={id} />
            <span className='truncate text-[14px] font-normal text-(--d-muted) opacity-0 group-hover/fr:opacity-100'>
              {user.username}
            </span>
          </span>
          <span className='block text-[14px] leading-[18px] text-(--d-muted)'>{text}</span>
        </span>
      </button>
      {kind === 'friend' && (
        <>
          <IconButton
            label='Message'
            className={round}
            onClick={() => shell.go(`/channels/@me/${dmWith(id).id}`)}
          >
            <ChatIcon size={20} />
          </IconButton>
          <IconButton
            label='More'
            className={round}
            onClick={(event) => {
              const { left, bottom } = event.currentTarget.getBoundingClientRect();
              shell.menu(id, { x: left, y: bottom });
            }}
          >
            <DotsIcon size={20} />
          </IconButton>
        </>
      )}
      {kind === 'incoming' && (
        <IconButton
          label='Accept'
          className={cn(round, 'hover:text-(--d-positive)!')}
          onClick={() => acceptFriend(id)}
        >
          <Check size={20} />
        </IconButton>
      )}
      {kind !== 'friend' && (
        <IconButton
          label={{ incoming: 'Ignore', outgoing: 'Cancel', blocked: 'Unblock' }[kind]}
          className={cn(round, 'hover:text-(--d-critical)!')}
          onClick={() => unfriend(id)}
        >
          <X size={20} />
        </IconButton>
      )}
    </div>
  );
}

const SAYS: Record<Exclude<FriendResult, 'sent' | 'accepted'>, string> = {
  unknown: "Hm, didn't work. Double check that the username is correct.",
  self: "You can't add yourself as a friend.",
  already: "You're already friends with that user!",
  refused: "Hm, didn't work. This person is not accepting friend requests."
};
function AddFriend(): React.JSX.Element {
  const [name, setName] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className='border-b border-(--d-line-muted) px-7 py-5 @max-[44rem]:px-4'>
      <h2 className='text-[20px] font-semibold text-(--d-strong)'>Add Friend</h2>
      <p className='mt-1 text-[14px] text-(--d-subtle)'>You can add friends with their Discord username.</p>
      <form
        className={cn(
          'mt-4 flex items-center rounded-lg border bg-(--d-input) p-2.5 focus-within:border-[#5865f2]',
          result ? (result.ok ? 'border-(--d-positive)' : 'border-(--d-critical)') : 'border-(--d-line)'
        )}
        onSubmit={(event) => {
          event.preventDefault();
          const outcome = requestFriend(name);
          const ok = outcome === 'sent' || outcome === 'accepted';
          setResult({
            ok,
            text: ok
              ? outcome === 'sent'
                ? `Success! Your friend request to ${name.replace(/^@/, '')} was sent.`
                : `You and ${name.replace(/^@/, '')} are now friends.`
              : SAYS[outcome]
          });
          if (ok) setName('');
        }}
      >
        <input
          autoFocus
          aria-label='Username'
          placeholder='Username'
          value={name}
          maxLength={40}
          onChange={(event) => {
            setName(event.target.value);
            setResult(null);
          }}
          className='min-w-0 flex-1 bg-transparent px-2 text-[16px] outline-none placeholder:text-(--d-placeholder)'
        />
        <Button size='sm' type='submit' disabled={!name.trim()}>
          Send Friend Request
        </Button>
      </form>
      {result && (
        <p
          role='alert'
          className={cn('mt-2 text-[14px]', result.ok ? 'text-(--d-positive)' : 'text-(--d-critical)')}
        >
          {result.text}
        </p>
      )}
    </div>
  );
}
