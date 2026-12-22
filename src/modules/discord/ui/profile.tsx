import { useState } from 'react';
import cn from 'clsx';
import { MINUTE, clock, useNow } from '@/kernel/clock';
import { useMediaUrl } from '@/ui/media-url';
import { copyText } from '@/ui/code-block';
import { hash } from '@/kernel/rng';
import { accountsState } from '@/world/accounts';
import { dmWith, relationTo, sharedServers } from '../engine/dms';
import { befriend, blockUser, unfriend } from '../engine/dm';
import { nameIn, userOf, useUser, zoneOf } from '../engine/people';
import { permissionsIn } from '../engine/permissions';
import { mayModerate, moderate, toggleRole } from '../engine/servers';
import { send } from '../engine/messages';
import { myId, serverOf, setMe, useMe, useServer } from '../engine/state';
import { call } from '../engine/voice';
import {
  AddUserIcon,
  BoostIcon,
  ChatIcon,
  CrownIcon,
  DotsIcon,
  NitroIcon,
  PencilIcon,
  PhoneIcon
} from './icons';
import { Button, DropMenu, IconButton, Modal, Pop, PointMenu, SCROLL, Tip, useShell } from './kit';
import { AnyEmoji, Markup } from './markup';
import { ServerIcon, UserAvatar, UserName, UserTag } from './user-bits';
import { plural } from '@/ui/format';
import type { MenuEntry } from '@/ui/menu';
import type { Server, UserId } from '../engine/types';
import type { Id } from '@/contracts/common';

const day = (at: number): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'medium' });

/** What can be done with somebody, in every place they appear. */
export function useUserMenu(id: UserId, server?: Server): MenuEntry[] {
  const shell = useShell();
  useMe();
  if (id === myId())
    return [
      { label: 'Edit Profile', onSelect: () => shell.open({ kind: 'user-settings', tab: 'profile' }) },
      server && {
        label: 'Change Nickname',
        onSelect: () => shell.open({ kind: 'nickname', serverId: server.id, userId: id })
      }
    ];
  const relation = relationTo(id);
  const mine = server?.members[id] && permissionsIn(server, myId());
  const timedOut = (server?.members[id]?.timeoutUntil ?? 0) > clock.now();
  const assignable =
    mine && (mine.has('manage_roles') || server.ownerId === myId())
      ? server.roles.filter((role) => role.id !== server.id)
      : [];
  const staff = (action: 'kick' | 'ban' | 'timeout'): boolean =>
    !!server?.members[id] && mayModerate(server, id, action);
  return [
    { label: 'Profile', onSelect: () => shell.open({ kind: 'profile', userId: id, serverId: server?.id }) },
    { label: 'Message', onSelect: () => shell.go(`/channels/@me/${dmWith(id).id}`) },
    'divider',
    mine &&
      mine.has('manage_nicks') && {
        label: 'Change Nickname',
        onSelect: () => shell.open({ kind: 'nickname', serverId: server.id, userId: id })
      },
    ...assignable.map((role) => ({
      label: role.name,
      checked: server?.members[id]?.roleIds.includes(role.id) ?? false,
      icon: <span className='size-3 rounded-full' style={{ background: role.color ?? '#81828a' }} />,
      onSelect: () => server && toggleRole(server.id, id, role.id)
    })),
    assignable.length > 0 && 'divider',
    relation === 'friend'
      ? { label: 'Remove Friend', danger: true, onSelect: () => unfriend(id) }
      : relation !== 'blocked' &&
        relation !== 'outgoing' && {
          label: relation === 'incoming' ? 'Accept Friend Request' : 'Add Friend',
          onSelect: () =>
            shell.toast(
              befriend(id) === 'refused'
                ? 'They are not accepting friend requests.'
                : relation === 'incoming'
                  ? 'You are now friends'
                  : 'Friend request sent'
            )
        },
    relation === 'blocked'
      ? { label: 'Unblock', onSelect: () => unfriend(id) }
      : { label: 'Block', danger: true, onSelect: () => blockUser(id) },
    server && (staff('kick') || staff('ban') || staff('timeout')) && 'divider',
    server &&
      staff('timeout') &&
      (timedOut
        ? { label: 'Remove Timeout', onSelect: () => void moderate(server.id, id, 'untimeout') }
        : {
            label: 'Timeout',
            danger: true,
            onSelect: () =>
              shell.open({ kind: 'moderate', serverId: server.id, userId: id, action: 'timeout' })
          }),
    server &&
      staff('kick') && {
        label: 'Kick',
        danger: true,
        onSelect: () => shell.open({ kind: 'moderate', serverId: server.id, userId: id, action: 'kick' })
      },
    server &&
      staff('ban') && {
        label: 'Ban',
        danger: true,
        onSelect: () => shell.open({ kind: 'moderate', serverId: server.id, userId: id, action: 'ban' })
      },
    'divider',
    {
      label: 'Copy Username',
      onSelect: () => void copyText(userOf(id).username).then(() => shell.toast('Username copied'))
    }
  ];
}

export function UserMenu({
  id,
  server,
  at,
  onClose
}: {
  id: UserId;
  server?: Server;
  at: { x: number; y: number } | null;
  onClose: () => void;
}): React.JSX.Element {
  return <PointMenu at={at} onClose={onClose} label='Member' items={useUserMenu(id, server)} />;
}

function Banner({ id, height }: { id: UserId; height: number }): React.JSX.Element {
  const user = useUser(id);
  const mine = useMe();
  const url = useMediaUrl(id === myId() ? mine.bannerUrl : undefined);
  return (
    <div
      className='shrink-0 bg-cover bg-center'
      style={{ height, backgroundColor: user.accent, backgroundImage: url ? `url(${url})` : undefined }}
    />
  );
}

function About({ id, server, full }: { id: UserId; server?: Server; full?: boolean }): React.JSX.Element {
  const user = useUser(id);
  const mine = useMe();
  const now = useNow(MINUTE);
  const member = server?.members[id];
  const self = id === myId();
  const bio = self ? mine.bio : user.actor?.bio;
  const roles = member ? (server?.roles.filter((role) => member.roleIds.includes(role.id)) ?? []) : [];
  const since = self
    ? accountsState.get().accounts[id]?.createdAt
    : user.actor && !user.actor.real
      ? Date.UTC(2017, 0, 1) + (hash(id) % 3000) * 86_400_000
      : undefined;
  const zone = user.actor ? zoneOf(user.actor) : undefined;
  const title = 'mb-1 text-[12px] leading-4 font-semibold text-(--d-strong)';
  return (
    <div className='space-y-3 text-[14px] leading-[18px]'>
      {bio && (
        <section>
          {full && <h3 className={title}>About Me</h3>}
          <Markup text={bio} />
        </section>
      )}
      {user.actor && !user.actor.real && zone && (
        <p className='text-(--d-muted)'>
          {user.actor.location && `${user.actor.location} · `}
          {new Date(now).toLocaleTimeString('en-US', { timeZone: zone, timeStyle: 'short' })} there
        </p>
      )}
      {since && (
        <section>
          <h3 className={title}>Member Since</h3>
          <div className='flex flex-wrap items-center gap-2'>
            <span>{day(Math.min(since, member?.joinedAt ?? since))}</span>
            {member && (
              <>
                <span className='size-1 rounded-full bg-(--d-muted)' />
                <span className='flex items-center gap-1.5'>
                  {server && <ServerIcon server={server} size={16} className='rounded-full' />}
                  {day(member.joinedAt)}
                </span>
              </>
            )}
          </div>
        </section>
      )}
      {roles.length > 0 && (
        <section>
          <h3 className={title}>Roles</h3>
          <div className='flex flex-wrap gap-1'>
            {roles.map((role) => (
              <span
                key={role.id}
                className='flex h-6 items-center gap-1.5 rounded-lg border border-(--d-line) bg-(--d-hover) px-2 text-[12px] font-medium'
              >
                <span className='size-3 rounded-full' style={{ background: role.color ?? '#81828a' }} />
                {role.name}
              </span>
            ))}
          </div>
        </section>
      )}
      {!self && !user.isApp && (
        <section>
          <h3 className={title}>Note</h3>
          <textarea
            aria-label='Note (only visible to you)'
            placeholder='Click to add a note'
            rows={full ? 3 : 1}
            maxLength={256}
            defaultValue={mine.notes[id] ?? ''}
            onBlur={(event) => {
              const { value } = event.target;
              setMe((m) => void (m.notes[id] = value));
            }}
            className='-mx-1 block w-[calc(100%+8px)] resize-none rounded-[4px] bg-transparent p-1 text-[12px] outline-none placeholder:text-(--d-muted) focus:bg-(--d-input)'
          />
        </section>
      )}
    </div>
  );
}

function Badges({ id }: { id: UserId }): React.JSX.Element | null {
  const mine = useMe();
  if (id !== myId() || (mine.nitro.tier === 'none' && !mine.boosts.length)) return null;
  return (
    <span className='flex items-center gap-1 rounded-lg bg-(--d-hover) p-1'>
      {mine.nitro.tier !== 'none' && (
        <Tip text={`Subscriber since ${day(mine.nitro.since ?? 0)}`}>
          <span>
            <NitroIcon size={18} className='text-[#b377f3]' />
          </span>
        </Tip>
      )}
      {mine.boosts.length > 0 && (
        <Tip text='Server boosting'>
          <span>
            <BoostIcon size={18} className='text-[#ff73fa]' />
          </span>
        </Tip>
      )}
    </span>
  );
}

function NameBlock({
  id,
  server,
  large,
  onOpen
}: {
  id: UserId;
  server?: Server;
  large?: boolean;
  onOpen?: () => void;
}): React.JSX.Element {
  const user = useUser(id);
  const mine = useMe();
  return (
    <div>
      <div
        className={cn(
          'flex items-center gap-1.5 font-bold text-(--d-strong)',
          large ? 'text-[24px] leading-[30px]' : 'text-[20px] leading-6'
        )}
      >
        {onOpen ? (
          <button type='button' className='min-w-0 truncate hover:underline' onClick={onOpen}>
            <UserName id={id} server={server} plain />
          </button>
        ) : (
          <UserName id={id} server={server} plain />
        )}
        <UserTag id={id} />
        {server?.ownerId === id && <CrownIcon size={16} className='shrink-0 text-[#f0b132]' />}
      </div>
      <div className='mt-0.5 flex flex-wrap items-center gap-1.5 text-[14px] leading-[18px]'>
        <span>{user.username}</span>
        {id === myId() && mine.pronouns && <span className='text-(--d-subtle)'>· {mine.pronouns}</span>}
        <Badges id={id} />
      </div>
    </div>
  );
}

const CustomStatus = ({ id }: { id: UserId }): React.JSX.Element | null => {
  const { customStatus } = useMe();
  if (id !== myId() || !customStatus) return null;
  return (
    <div className='flex items-center gap-1.5 text-[14px]'>
      {customStatus.emoji && <AnyEmoji value={customStatus.emoji} size={16} />}
      {customStatus.text}
    </div>
  );
};

/** The small card next to a name. */
export function ProfilePop({
  peek,
  onClose
}: {
  peek: { userId: UserId; anchor: Element; serverId?: Id } | null;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Pop
      open={peek !== null}
      anchor={peek?.anchor ?? null}
      onClose={onClose}
      side='right'
      align='start'
      label='Profile'
      className='w-[300px]! max-w-[calc(100cqw-16px)] overflow-hidden'
    >
      {peek && <ProfileCard key={peek.userId} id={peek.userId} serverId={peek.serverId} onClose={onClose} />}
    </Pop>
  );
}
function ProfileCard({
  id,
  serverId,
  onClose
}: {
  id: UserId;
  serverId?: Id;
  onClose: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const mine = useMe();
  const server = useServer(serverId);
  const user = useUser(id);
  const [text, setText] = useState('');
  const self = id === myId();
  const items = useUserMenu(id, server);
  const openFull = (): void => {
    onClose();
    shell.open({ kind: 'profile', userId: id, serverId });
  };
  return (
    <div className={cn('max-h-[88cqh]', SCROLL)}>
      <div className='relative'>
        <Banner id={id} height={105} />
        {!self && !user.isApp && (
          <div className='absolute top-3 right-3 flex gap-2'>
            {!relationTo(id) && (
              <button
                type='button'
                aria-label='Add Friend'
                className='grid size-8 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60'
                onClick={() =>
                  shell.toast(
                    befriend(id) === 'refused'
                      ? 'They are not accepting friend requests.'
                      : 'Friend request sent'
                  )
                }
              >
                <AddUserIcon size={18} />
              </button>
            )}
            <DropMenu
              label='More'
              items={items}
              trigger={
                <button
                  type='button'
                  aria-label='More'
                  className='grid size-8 place-items-center rounded-full bg-black/40 text-white hover:bg-black/60'
                >
                  <DotsIcon size={18} />
                </button>
              }
            />
          </div>
        )}
        <button
          type='button'
          aria-label='View Full Profile'
          className='absolute top-[60px] left-4 rounded-full border-[6px] border-(--d-high)'
          onClick={openFull}
        >
          <UserAvatar id={id} size={80} status />
        </button>
      </div>
      <div className='space-y-3 px-4 pt-[52px] pb-4'>
        <NameBlock id={id} server={server} onOpen={openFull} />
        <CustomStatus id={id} />
        <About id={id} server={server} />
        {self ? (
          <div className='rounded-lg border border-(--d-line-muted) bg-(--d-hover) p-1 *:flex *:h-9 *:w-full *:items-center *:gap-2 *:rounded-[4px] *:px-2 *:text-left *:text-[14px] *:font-medium *:hover:bg-(--d-active)'>
            <button
              type='button'
              onClick={() => (onClose(), shell.open({ kind: 'user-settings', tab: 'profile' }))}
            >
              <PencilIcon size={16} /> Edit Profile
            </button>
            <button type='button' onClick={() => (onClose(), shell.open({ kind: 'status' }))}>
              <span className='grid w-4 place-items-center'>
                <span
                  className='size-3 rounded-full'
                  style={{
                    background: {
                      online: 'var(--d-online)',
                      idle: '#ca9654',
                      dnd: '#da3e44',
                      invisible: '#82838b'
                    }[mine.status]
                  }}
                />
              </span>
              {{ online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', invisible: 'Invisible' }[mine.status]}
              <span className='ml-auto truncate text-(--d-muted)'>
                {mine.customStatus ? 'Edit Custom Status' : 'Set Custom Status'}
              </span>
            </button>
          </div>
        ) : (
          !user.isApp && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!text.trim()) return;
                const channel = dmWith(id);
                send(channel.id, { text });
                onClose();
                shell.go(`/channels/@me/${channel.id}`);
              }}
            >
              <input
                aria-label={`Message ${user.name}`}
                placeholder={`Message @${user.name}`}
                maxLength={2000}
                value={text}
                onChange={(event) => setText(event.target.value)}
                className='h-10 w-full rounded-lg border border-(--d-line) bg-(--d-input) px-3 text-[14px] outline-none placeholder:text-(--d-placeholder) focus:border-[#5865f2]'
              />
            </form>
          )
        )}
      </div>
    </div>
  );
}

/** Beside a direct message. */
export function ProfileSide({ id }: { id: UserId }): React.JSX.Element {
  const shell = useShell();
  return (
    <aside
      aria-label='Profile'
      className={cn('flex w-[340px] shrink-0 flex-col border-l border-(--d-line-muted) bg-(--d-low)', SCROLL)}
    >
      <div className='relative'>
        <Banner id={id} height={120} />
        <span className='absolute top-[76px] left-4 rounded-full border-[6px] border-(--d-low)'>
          <UserAvatar id={id} size={80} status />
        </span>
      </div>
      <div className='space-y-3 px-4 pt-14 pb-4'>
        <NameBlock id={id} />
        <div className='rounded-lg bg-(--d-hover) p-3'>
          <About id={id} />
        </div>
        <Mutual id={id} />
      </div>
      <button
        type='button'
        className='mt-auto h-12 shrink-0 border-t border-(--d-line-muted) text-[14px] font-medium hover:bg-(--d-hover)'
        onClick={() => shell.open({ kind: 'profile', userId: id })}
      >
        View Full Profile
      </button>
    </aside>
  );
}
function Mutual({ id }: { id: UserId }): React.JSX.Element | null {
  const shell = useShell();
  const servers = sharedServers(id);
  if (!servers.length) return null;
  return (
    <section>
      <h3 className='mb-1 text-[12px] font-semibold text-(--d-strong)'>Mutual Servers — {servers.length}</h3>
      {servers.map((serverId) => {
        const server = serverOf(serverId);
        return server ? (
          <button
            key={serverId}
            type='button'
            className='flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left hover:bg-(--d-hover)'
            onClick={() => {
              shell.open(null);
              shell.go(`/channels/${serverId}`);
            }}
          >
            <ServerIcon server={server} size={32} className='rounded-lg' />
            <span className='min-w-0'>
              <span className='block truncate text-[14px] font-medium text-(--d-strong)'>{server.name}</span>
              {server.members[id]?.nick && (
                <span className='block truncate text-[12px] text-(--d-muted)'>{nameIn(server, id)}</span>
              )}
            </span>
          </button>
        ) : null;
      })}
    </section>
  );
}

export function ProfileModal({
  userId: id,
  serverId,
  onClose
}: {
  userId: UserId;
  serverId?: Id;
  onClose: () => void;
}): React.JSX.Element {
  const shell = useShell();
  const server = useServer(serverId);
  const user = useUser(id);
  const mine = useMe();
  const [tab, setTab] = useState<'about' | 'mutual'>('about');
  const self = id === myId();
  const relation = mine.relations[id]?.kind;
  const items = useUserMenu(id, server);
  const channel = (): string => `/channels/@me/${dmWith(id).id}`;
  return (
    <Modal
      open
      onClose={onClose}
      label={`Profile of ${user.name}`}
      className='w-[600px] overflow-hidden'
      fullScreenOnNarrow
    >
      <div className={SCROLL}>
        <div className='relative'>
          <Banner id={id} height={shell.narrow ? 140 : 210} />
          <span className='absolute bottom-[-60px] left-5 rounded-full border-[8px] border-(--d-high)'>
            <UserAvatar id={id} size={shell.narrow ? 88 : 120} status />
          </span>
          <button
            type='button'
            aria-label='Close'
            className='absolute top-3 right-3 grid size-9 place-items-center rounded-full bg-black/45 text-[20px] text-white'
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <div className='flex min-h-[60px] flex-wrap items-center justify-end gap-2 px-4 pt-3 pl-[150px]'>
          {self ? (
            <Button onClick={() => shell.open({ kind: 'user-settings', tab: 'profile' })}>
              <PencilIcon size={16} /> Edit Profile
            </Button>
          ) : (
            !user.isApp && (
              <>
                {relation === 'friend' ? null : relation === 'outgoing' ? (
                  <Button disabled>Request Sent</Button>
                ) : relation !== 'blocked' ? (
                  <Button
                    onClick={() =>
                      befriend(id) === 'refused' && shell.toast('They are not accepting friend requests.')
                    }
                  >
                    <AddUserIcon size={16} /> {relation === 'incoming' ? 'Accept' : 'Add Friend'}
                  </Button>
                ) : (
                  <Button look='plain' onClick={() => unfriend(id)}>
                    Unblock
                  </Button>
                )}
                <Button
                  look='plain'
                  onClick={() => {
                    onClose();
                    shell.go(channel());
                  }}
                >
                  <ChatIcon size={16} /> Message
                </Button>
                {relation === 'friend' && (
                  <IconButton
                    label='Start Voice Call'
                    onClick={() => {
                      onClose();
                      call(dmWith(id));
                      shell.go(channel());
                    }}
                  >
                    <PhoneIcon size={20} />
                  </IconButton>
                )}
                <DropMenu
                  label='More'
                  items={items}
                  trigger={
                    <button
                      type='button'
                      aria-label='More'
                      className='grid size-8 place-items-center rounded-lg text-(--d-subtle) hover:bg-(--d-hover)'
                    >
                      <DotsIcon size={20} />
                    </button>
                  }
                />
              </>
            )
          )}
        </div>
        <div className='space-y-4 px-5 pt-3 pb-6'>
          <NameBlock id={id} server={server} large />
          <CustomStatus id={id} />
          {!self && (
            <div role='tablist' className='flex gap-6 border-b border-(--d-line)'>
              {(['about', 'mutual'] as const).map((key) => (
                <button
                  key={key}
                  type='button'
                  role='tab'
                  aria-selected={tab === key}
                  className={cn(
                    '-mb-px border-b-2 pb-3 text-[14px] font-medium',
                    tab === key
                      ? 'border-(--d-strong) text-(--d-strong)'
                      : 'border-transparent text-(--d-subtle)'
                  )}
                  onClick={() => setTab(key)}
                >
                  {key === 'about' ? 'User Info' : plural(sharedServers(id).length, 'Mutual Server')}
                </button>
              ))}
            </div>
          )}
          {tab === 'about' || self ? <About id={id} server={server} full /> : <Mutual id={id} />}
          {tab === 'mutual' && !sharedServers(id).length && (
            <p className='text-(--d-muted)'>No servers in common</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
