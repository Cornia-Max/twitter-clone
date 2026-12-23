import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, X } from 'lucide-react';
import { openApp, useOnScreen } from '@/os/api';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { Spinner } from '@/ui/spinner';
import { markRead } from '../engine/messages';
import { othersIn, relationTo, sharedServers, dmName } from '../engine/dms';
import { befriend, blockUser, unfriend } from '../engine/dm';
import { fetchHistory } from '../engine/talk';
import { permissionsIn } from '../engine/permissions';
import { useUser } from '../engine/people';
import { channelOf, live, messageOf, myId, useMe, useMessages } from '../engine/state';
import { firstUnread, isSameDay, mentions, startsGroup } from '../engine/unread';
import { ChannelIcon } from './icons';
import { MessageCard } from './panels';
import { Button, SCROLL, useShell } from './kit';
import { MessageRow, stamp } from './message';
import { troubleText, useSilence } from './trouble';
import { UserAvatar, UserTag } from './user-bits';
import type { Channel, Message, Server } from '../engine/types';
import type { Ms } from '@/contracts/common';

const PAGE = 60;
/** How far back a public channel can be read. */
const OLDER_BATCHES = 6;

/** Follows the newest message as long as the reader is at the bottom, and keeps the place when older ones arrive. */
export function MessageList({
  channel,
  server,
  jumpTo,
  editing,
  onEdit,
  onReply,
  canWrite
}: {
  channel: Channel;
  server?: Server;
  jumpTo?: string;
  editing: string | null;
  onEdit: (id: string | null) => void;
  onReply: (message: Message) => void;
  canWrite: boolean;
}): React.JSX.Element {
  const shell = useShell();
  const all = useMessages(channel.id);
  const mine = useMe();
  const scroller = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(PAGE);
  const [atBottom, setAtBottom] = useState(true);
  const lastTop = useRef(0);
  const [mark, setMark] = useState<string | null>(null);
  const place = useRef<{ height: number; top: number } | null>(null);
  const { loading, failed } = live.use((s) => ({
    loading: s.loading[channel.id],
    failed: s.failed[channel.id]
  }));
  useNow(MINUTE);

  const list = useMemo(() => all.slice(-shown), [all, shown]);
  // The line marks what came while nobody was looking. It stays until the player answers or marks something unread.
  const read = mine.read[channel.id] ?? 0;
  const unreadId = all[firstUnread(all, read, myId())]?.id;
  // What the app tells only the player, right after their message, belongs to that message.
  const latest = all.findLast(({ ephemeral }) => !ephemeral);
  const [line, setLine] = useState<string | undefined>(unreadId);
  const [lastRead, setLastRead] = useState<Ms>(read);
  if (read !== lastRead) {
    setLastRead(read);
    if (read < lastRead) setLine(unreadId);
  } else if (line && latest?.authorId === myId()) setLine(undefined);
  else if (!line && unreadId && latest?.authorId !== myId() && (!atBottom || document.hidden))
    setLine(unreadId);
  const firstNew = line ? all.findIndex(({ id }) => id === line) : -1;
  const newId = firstNew >= 0 ? line : undefined;
  const newCount =
    firstNew >= 0 ? all.slice(firstNew).filter(({ authorId }) => authorId !== myId()).length : 0;
  const [barHidden, setBarHidden] = useState(false);
  /** The line is further up than what is on screen. */
  const [newAbove, setNewAbove] = useState(false);
  useEffect(() => {
    if (newId) setNewAbove(isAbove(scroller.current, newId));
  }, [newId]);

  const bottom = useCallback((smooth = false): void => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
    lastTop.current = el.scrollTop;
  }, []);

  const lastId = all.at(-1)?.id;
  const lastMine = latest?.authorId === myId();
  // Whoever writes is looking at the end.
  const [endId, setEndId] = useState(lastId);
  if (endId !== lastId) {
    setEndId(lastId);
    if (lastMine) setAtBottom(true);
  }
  useLayoutEffect(() => {
    if (atBottom || lastMine) bottom();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when something was added at the end
  }, [lastId, bottom]);
  // Pictures and previews change the height later; whoever reads the end stays at the end.
  useEffect(() => {
    const content = scroller.current?.firstElementChild;
    if (!content || !atBottom) return;
    const observer = new ResizeObserver(() => bottom());
    observer.observe(content);
    if (scroller.current) observer.observe(scroller.current);
    return () => observer.disconnect();
  }, [atBottom, bottom]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && place.current) el.scrollTop = el.scrollHeight - place.current.height + place.current.top;
    place.current = null;
  }, [list.length]);

  const onScreen = useOnScreen('discord');
  useEffect(() => {
    if (atBottom && onScreen && !document.hidden && lastId)
      markRead(channel.id, Math.max(clock.now(), channel.createdAt));
  }, [atBottom, lastId, onScreen, channel.id, channel.createdAt]);

  const jump = useCallback(
    (id: string): void => {
      const index = all.findIndex((message) => message.id === id);
      if (index < 0) return shell.toast('That message is no longer available.');
      setShown((n) => Math.max(n, all.length - index + 20));
      setMark(id);
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          scroller.current?.querySelector(`#msg-${CSS.escape(id)}`)?.scrollIntoView({ block: 'center' })
        )
      );
      setTimeout(() => setMark((current) => (current === id ? null : current)), 2 * SECOND);
    },
    [all, shell]
  );
  const wanted = useRef<string>(undefined);
  useEffect(() => {
    if (!jumpTo || wanted.current === jumpTo) return;
    wanted.current = jumpTo;
    jump(jumpTo);
  }, [jumpTo, jump]);

  const more = all.length > list.length;
  const older =
    server?.kind === 'public' &&
    ['text', 'announcement'].includes(channel.kind) &&
    (channel.olderBatches ?? 0) < OLDER_BATCHES &&
    all.length > 0;
  const onScroll = (): void => {
    const el = scroller.current;
    if (!el) return;
    const end = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    // Content that grows below must not count as scrolling away from the end.
    if (end || el.scrollTop < lastTop.current) setAtBottom(end);
    lastTop.current = el.scrollTop;
    if (newId) setNewAbove(isAbove(el, newId));
    if (el.scrollTop > 320 || loading) return;
    if (more) {
      place.current = { height: el.scrollHeight, top: el.scrollTop };
      setShown(shown + PAGE);
    } else if (older && !failed && el.scrollTop < 160 && el.scrollHeight > el.clientHeight + 200) {
      place.current = { height: el.scrollHeight, top: el.scrollTop };
      setShown(shown + PAGE);
      void fetchHistory(channel.id, 'older');
    }
  };

  const reader = useMemo(() => ({ id: myId(), roleIds: server?.members[myId()]?.roleIds ?? [] }), [server]);
  const allowed = useMemo(() => {
    const home = channel.kind === 'thread' ? channelOf(channel.parentId) : channel;
    const set = server && permissionsIn(server, myId(), home, clock.now());
    return {
      react: !set || set.has('react'),
      pin: !set || set.has('pin') || set.has('manage_messages'),
      remove: !!set?.has('manage_messages'),
      thread: !!set?.has('create_threads') && channel.kind !== 'thread' && channel.kind !== 'forum',
      write: canWrite
    };
  }, [server, channel, canWrite]);
  const trouble = failed ? troubleText(failed) : null;
  // Said by anyone; 'Mika joined the party' is not a conversation.
  const heard = all.some(({ kind, authorId }) => kind !== 'join' && authorId !== myId());
  const silence = useSilence();
  const unanswered =
    silence &&
    !trouble &&
    latest?.authorId === myId() &&
    latest.kind === 'text' &&
    hasOthers(channel, server);
  const retry = (): void => {
    live.set((s) => void delete s.failed[channel.id]);
    void fetchHistory(channel.id, all.length ? 'older' : 'initial');
  };

  return (
    <div className='relative min-h-0 flex-1'>
      <div
        ref={scroller}
        onScroll={onScroll}
        className={`h-full overflow-x-hidden [overflow-anchor:none] ${SCROLL}`}
        tabIndex={-1}
      >
        <div className='flex min-h-full flex-col justify-end pb-1'>
          {loading === 'initial' && !all.length ? (
            <Skeleton />
          ) : (
            <>
              {loading === 'older' ? (
                <div className='grid h-16 place-items-center text-(--d-muted)'>
                  <Spinner size={24} />
                </div>
              ) : more || (older && !trouble) ? (
                <div className='h-16' />
              ) : trouble && heard ? (
                <div className='flex items-center justify-center gap-3 p-4 text-[14px] text-(--d-muted)'>
                  {trouble.title}
                  <Button size='sm' look='plain' onClick={retry}>
                    Try Again
                  </Button>
                </div>
              ) : (
                <Beginning channel={channel} server={server} />
              )}
              {trouble && !heard && <Trouble trouble={trouble} onRetry={retry} />}
            </>
          )}
          {list.map((message, i) => {
            const previous = list[i - 1];
            const newDay = !previous || !isSameDay(previous.at, message.at);
            const isNew = message.id === newId;
            const blocked = relationTo(message.authorId) === 'blocked';
            const replied = message.pingReply
              ? messageOf(channel.id, message.replyToId)?.authorId
              : undefined;
            return (
              <Fragment key={message.id}>
                {newDay && <DayLine at={message.at} isNew={isNew} />}
                {isNew && !newDay && <NewLine />}
                {blocked ? (
                  relationTo(previous?.authorId ?? '') !== 'blocked' && (
                    <BlockedNote count={blockedRun(list, i)} />
                  )
                ) : (
                  <MessageRow
                    message={message}
                    channel={channel}
                    server={server}
                    first={newDay || isNew || startsGroup(message, previous)}
                    mentioned={mentions(message, reader, { repliedAuthorId: replied })}
                    can={allowed}
                    editing={editing === message.id}
                    highlighted={mark === message.id}
                    onEdit={onEdit}
                    onReply={onReply}
                    onJump={jump}
                  />
                )}
              </Fragment>
            );
          })}
          {unanswered && (
            <div className='mt-4'>
              <Trouble trouble={troubleText(silence)} />
            </div>
          )}
        </div>
      </div>
      {newId && !barHidden && newCount > 0 && firstNew < all.length - 8 && newAbove && (
        <div className='absolute inset-x-4 top-0 z-10 flex h-8 items-center rounded-b-lg bg-[#5865f2] text-[14px] font-semibold text-white shadow-[0_2px_6px_rgb(0_0_0/.24)]'>
          <button
            type='button'
            className='min-w-0 flex-1 truncate px-3 text-left'
            onClick={() => jump(newId)}
          >
            {newCount > 50 ? '50+' : newCount} new message{newCount === 1 ? '' : 's'} since{' '}
            {stamp(all[firstNew].at)}
          </button>
          <button
            type='button'
            className='flex h-full items-center gap-1 px-3'
            onClick={() => {
              setBarHidden(true);
              setLine(undefined);
              markRead(channel.id);
            }}
          >
            Mark as Read <X size={16} />
          </button>
        </div>
      )}
      {!atBottom && (
        <button
          type='button'
          className='absolute inset-x-4 bottom-0 z-10 flex h-8 items-center justify-between rounded-t-lg border border-b-0 border-(--d-line) bg-(--d-high) px-3 text-[14px] font-medium text-(--d-text) @max-[44rem]:inset-x-auto @max-[44rem]:right-4 @max-[44rem]:bottom-3 @max-[44rem]:size-10 @max-[44rem]:justify-center @max-[44rem]:rounded-full @max-[44rem]:border-b @max-[44rem]:p-0 @max-[44rem]:shadow-lg'
          onClick={() => {
            setShown(PAGE);
            requestAnimationFrame(() => bottom());
          }}
        >
          <span className='@max-[44rem]:hidden'>You&apos;re viewing older messages</span>
          <span className='flex items-center gap-1.5'>
            <span className='@max-[44rem]:sr-only'>Jump To Present</span>
            <ArrowDown size={18} />
          </span>
        </button>
      )}
    </div>
  );
}
const hasOthers = (channel: Channel, server?: Server): boolean =>
  server ? Object.keys(server.members).length > 1 : othersIn(channel).length > 0;

function Trouble({
  trouble,
  onRetry
}: {
  trouble: ReturnType<typeof troubleText>;
  onRetry?: () => void;
}): React.JSX.Element {
  return (
    <div className='mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-(--d-line) bg-(--d-high) p-4'>
      <div className='min-w-[200px] flex-1'>
        <div className='font-semibold text-(--d-strong)'>{trouble.title}</div>
        <div className='text-[14px] text-(--d-subtle)'>{trouble.text}</div>
      </div>
      {trouble.settings && (
        <Button size='sm' onClick={() => openApp('settings', '/claude')}>
          Open Settings
        </Button>
      )}
      {onRetry && (
        <Button size='sm' look='plain' onClick={onRetry}>
          Try Again
        </Button>
      )}
    </div>
  );
}
const isAbove = (scroller: HTMLElement | null, id: string): boolean => {
  const row = scroller?.querySelector(`#msg-${CSS.escape(id)}`);
  return !row || !scroller || row.getBoundingClientRect().top < scroller.getBoundingClientRect().top;
};
function blockedRun(list: Message[], from: number): number {
  let n = 0;
  while (list[from + n] && relationTo(list[from + n].authorId) === 'blocked') n++;
  return n;
}
const BlockedNote = ({ count }: { count: number }): React.JSX.Element => (
  <div className='py-1 pl-[72px] text-[14px] text-(--d-muted)'>
    {count} blocked message{count === 1 ? '' : 's'}
  </div>
);

const DayLine = ({ at, isNew }: { at: Ms; isNew: boolean }): React.JSX.Element => (
  <div
    className='relative mx-4 mt-6 mb-2 flex h-0 items-center justify-center border-t'
    style={{ borderColor: isNew ? '#d22d39' : 'var(--d-line)' }}
    role='separator'
  >
    <span
      className='-mt-px bg-(--d-lower) px-1 text-[12px] font-semibold text-(--d-muted)'
      style={{ color: isNew ? '#d22d39' : undefined }}
    >
      {new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' })}
    </span>
    {isNew && <NewFlag />}
  </div>
);
const NewLine = (): React.JSX.Element => (
  <div
    className='relative mx-4 mt-3 -mb-1 h-0 border-t border-[#d22d39]'
    role='separator'
    aria-label='New messages'
  >
    <NewFlag />
  </div>
);
const NewFlag = (): React.JSX.Element => (
  <span className='absolute -top-[7px] -right-0.5 rounded-[4px] bg-[#d22d39] px-1 text-[10px] leading-[14px] font-bold text-white'>
    NEW
  </span>
);

const WIDTHS = [62, 38, 74, 50, 28, 66, 44, 58];
const Skeleton = (): React.JSX.Element => (
  <div className='space-y-5 px-4 py-6' role='status' aria-label='Loading messages'>
    {WIDTHS.map((width, i) => (
      <div key={i} className='flex animate-pulse gap-4' style={{ animationDelay: `${i * 90}ms` }}>
        <div className='size-10 shrink-0 rounded-full bg-(--d-selected)' />
        <div className='flex-1 space-y-2 pt-1'>
          <div className='h-3.5 rounded-full bg-(--d-selected)' style={{ width: 80 + width }} />
          <div className='h-3.5 rounded-full bg-(--d-active)' style={{ width: `${width}%` }} />
          {i % 3 === 0 && (
            <div className='h-3.5 rounded-full bg-(--d-active)' style={{ width: `${width * 0.6}%` }} />
          )}
        </div>
      </div>
    ))}
  </div>
);

function Beginning({ channel, server }: { channel: Channel; server?: Server }): React.JSX.Element | null {
  const shell = useShell();
  if (channel.kind === 'dm') return <DmBeginning id={othersIn(channel)[0]} />;
  if (channel.kind === 'group')
    return (
      <div className='px-4 pt-4 pb-2'>
        <h2 className='text-[28px] leading-9 font-bold text-(--d-strong)'>{dmName(channel)}</h2>
        <p className='mt-1 text-(--d-subtle)'>Welcome to the beginning of the {dmName(channel)} group.</p>
      </div>
    );
  if (channel.kind === 'thread' && channelOf(channel.parentId)?.kind === 'forum')
    return (
      <h2 className='px-4 pt-6 text-[24px] leading-[30px] font-bold break-words text-(--d-strong)'>
        {channel.name}
      </h2>
    );
  const mayEdit =
    server && permissionsIn(server, myId(), channel).has('manage_channels') && channel.kind !== 'thread';
  const starter = channel.parentId ? messageOf(channel.parentId, channel.starterId) : undefined;
  return (
    <div className='px-4 pt-4 pb-2'>
      <div className='mb-2 grid size-[68px] place-items-center rounded-full bg-(--d-selected) text-(--d-strong)'>
        <ChannelIcon kind={channel.kind} size={42} />
      </div>
      <h2 className='my-2 text-[28px] leading-9 font-bold break-words text-(--d-strong)'>
        {channel.kind === 'thread' ? channel.name : `Welcome to #${channel.name}!`}
      </h2>
      <p className='text-(--d-subtle)'>
        {channel.kind === 'thread'
          ? `Started by ${channel.ownerId === myId() ? 'you' : ''}`
          : `This is the start of the #${channel.name} channel.`}
        {channel.kind === 'thread' && channel.ownerId !== myId() && <Owner id={channel.ownerId ?? ''} />}{' '}
        {channel.topic}
      </p>
      {starter && (
        <div className='mt-3'>
          <MessageCard
            message={starter}
            server={server}
            onJump={() => shell.go(`/channels/${channel.serverId}/${channel.parentId}/${starter.id}`)}
          />
        </div>
      )}
      {mayEdit && (
        <button
          type='button'
          className='mt-2 text-[14px] text-(--d-link) hover:underline'
          onClick={() => shell.open({ kind: 'channel-settings', channelId: channel.id })}
        >
          Edit Channel
        </button>
      )}
    </div>
  );
}
const Owner = ({ id }: { id: string }): React.JSX.Element => <b>{useUser(id).name}</b>;

function DmBeginning({ id }: { id: string }): React.JSX.Element {
  const shell = useShell();
  const user = useUser(id);
  useMe();
  const relation = relationTo(id);
  const shared = sharedServers(id).length;
  return (
    <div className='px-4 pt-6 pb-2'>
      <UserAvatar id={id} size={80} />
      <h2 className='mt-2 flex items-center gap-2 text-[32px] leading-10 font-bold text-(--d-strong)'>
        <span className='truncate'>{user.name}</span>
        <UserTag id={id} />
      </h2>
      <p className='text-[20px] font-medium text-(--d-strong)'>{user.username}</p>
      <p className='mt-4 text-(--d-subtle)'>
        This is the beginning of your direct message history with{' '}
        <b className='text-(--d-text)'>{user.name}</b>
        {!user.name.endsWith('.') && '.'}
      </p>
      <div className='mt-4 flex flex-wrap items-center gap-3 text-[14px] text-(--d-subtle)'>
        <button
          type='button'
          className='hover:text-(--d-strong) hover:underline'
          onClick={() => shell.open({ kind: 'profile', userId: id })}
        >
          {shared ? `${shared} Mutual Server${shared === 1 ? '' : 's'}` : 'No servers in common'}
        </button>
        {relation === 'friend' ? (
          <Button look='plain' size='sm' onClick={() => unfriend(id)}>
            Remove Friend
          </Button>
        ) : relation === 'outgoing' ? (
          <Button size='sm' disabled>
            Friend Request Sent
          </Button>
        ) : relation === 'blocked' ? null : (
          <Button
            size='sm'
            onClick={() =>
              befriend(id) === 'refused' &&
              shell.toast('Hm, that did not work. They are not accepting friend requests.')
            }
          >
            {relation === 'incoming' ? 'Accept Friend Request' : 'Add Friend'}
          </Button>
        )}
        <Button
          look='plain'
          size='sm'
          onClick={() => (relation === 'blocked' ? unfriend(id) : blockUser(id))}
        >
          {relation === 'blocked' ? 'Unblock' : 'Block'}
        </Button>
      </div>
    </div>
  );
}
