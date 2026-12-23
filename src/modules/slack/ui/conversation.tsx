import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import cn from 'clsx';
import {
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Hash,
  Headphones,
  Lock,
  MoreVertical,
  Pin,
  X
} from 'lucide-react';
import { useNow, MINUTE } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, useOnScreen } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { Spinner } from '@/ui/spinner';
import { flat } from '../engine/markup';
import { clearNotifications, nameOf } from '../engine/notify';
import { isActive, userOf, zoneName, zoneOf, atWork } from '../engine/people';
import { startHuddle } from '../engine/huddle';
import { joinChannel, toggleMuted, toggleStar } from '../engine/player';
import { openChannel } from '../engine/talk';
import {
  inChannel,
  live,
  markRead,
  messagesIn,
  pathOf,
  readUntil,
  repliesOf,
  useMessages
} from '../engine/state';
import { ME } from '../engine/types';
import { Composer } from './composer';
import { Button, Drop, Face, FaceDot, IconButton, styles, useShell } from './kit';
import { MessageRow } from './message';
import { useSilence, wordsFor } from './trouble';
import type { Id } from '@/contracts/common';
import type { Channel, Message, Workspace } from '../engine/types';

const DAY_NAME = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const dayOf = (at: number): string => new Date(at).toDateString();
function dayName(at: number, now: number): string {
  if (dayOf(at) === dayOf(now)) return 'Today';
  if (dayOf(at) === dayOf(now - 24 * 60 * MINUTE)) return 'Yesterday';
  return DAY_NAME.format(at);
}

/** Keeps the newest in sight while the reader is at the bottom, and stays where they are when not. */
function useStick(dep: unknown): {
  box: React.RefObject<HTMLDivElement | null>;
  away: boolean;
  down: () => void;
  onScroll: () => void;
} {
  const box = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState(false);
  const stuck = useRef(true);
  const down = (): void => {
    stuck.current = true;
    setAway(false);
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  };
  useLayoutEffect(() => {
    if (stuck.current && box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [dep]);
  useEffect(() => {
    const inner = box.current?.firstElementChild;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    // Pictures arrive late, and the keyboard takes half of the screen.
    const watch = new ResizeObserver(() => {
      if (stuck.current && box.current) box.current.scrollTop = box.current.scrollHeight;
    });
    watch.observe(inner);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  return {
    box,
    away,
    down,
    onScroll: () => {
      const el = box.current;
      if (!el) return;
      stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      setAway(el.scrollHeight - el.scrollTop - el.clientHeight > 500);
    }
  };
}

/** Tells the engine what is on the screen, and reads it. */
function useOpen(ws: Workspace, channelId: Id, thread: Id | undefined, count: number): void {
  useEffect(() => {
    live.set((s) => void (s.open = { ws: ws.id, channelId, ...(thread && { thread }) }));
    clearNotifications(channelId);
    return () => {
      live.set((s) => {
        if (s.open?.channelId === channelId) s.open = { ws: ws.id, channelId: null };
      });
    };
  }, [ws.id, channelId, thread]);
  const onScreen = useOnScreen('slack');
  useEffect(() => {
    if (onScreen && document.visibilityState === 'visible') markRead(channelId);
  }, [channelId, count, onScreen]);
}

export function Trouble({ channelId }: { channelId: Id }): React.JSX.Element | null {
  const { problem } = live.use((s) => ({ problem: s.trouble[channelId] }));
  const silence = useSilence();
  const what = problem ?? silence;
  if (!what) return null;
  const { text, settings } = wordsFor(what);
  return (
    <div
      role='status'
      className='mx-4 mb-2 flex items-center gap-3 rounded-xl border border-[var(--s-line)] bg-[var(--s-soft)] px-3 py-2 text-[14px]'
    >
      <span className='min-w-0 flex-1'>{text}</span>
      {settings && (
        <Button className='min-h-8 px-3 text-[13px]' onClick={() => openApp('settings', '/claude')}>
          Settings
        </Button>
      )}
    </div>
  );
}

function Intro({ channel }: { channel: Channel }): React.JSX.Element {
  const { ws, open } = useShell();
  if (channel.kind !== 'channel') {
    const people = channel.members.map((id) => userOf(ws, id));
    const [one] = people;
    return (
      <div className='px-4 pt-6 pb-3'>
        <div className='mb-3 flex -space-x-2'>
          {(people.length ? people : [userOf(ws, ME)]).slice(0, 5).map((u) => (
            <Face key={u.id} user={u} size={64} />
          ))}
        </div>
        <p className='text-[22px] font-black'>{nameOf(ws, channel)}</p>
        <p className='text-[15px] text-[var(--s-dim)]'>
          {!people.length
            ? 'This is your space. Draft messages, keep links and files at hand, or talk to yourself.'
            : people.length === 1
              ? `This conversation is just between ${one.name} and you.`
              : 'This is the beginning of your group message. Everybody in it can read it.'}
        </p>
      </div>
    );
  }
  return (
    <div className='px-4 pt-6 pb-3'>
      <p className='flex items-center gap-1 text-[24px] font-black'>
        {channel.private ? <Lock size={22} /> : <Hash size={24} />}
        {channel.name}
      </p>
      <p className='text-[15px] text-[var(--s-dim)]'>
        {channel.purpose ?? 'This is the very beginning of the channel.'}
      </p>
      <div className='mt-3 flex gap-2'>
        <Button onClick={() => open({ kind: 'add-people', channelId: channel.id })}>Add people</Button>
        <Button onClick={() => open({ kind: 'details', channelId: channel.id })}>Channel details</Button>
      </div>
    </div>
  );
}

const together = (a: Message | undefined, b: Message): boolean =>
  !!a &&
  a.by === b.by &&
  b.at - a.at < 5 * MINUTE &&
  a.kind === 'text' &&
  b.kind === 'text' &&
  !a.onlyMe &&
  !b.onlyMe &&
  dayOf(a.at) === dayOf(b.at);

export function Conversation({
  channel,
  mark,
  onThread
}: {
  channel: Channel;
  mark?: Id;
  onThread?: boolean;
}): React.JSX.Element {
  const { ws, narrow, back, open, to } = useShell();
  const list = useMessages(channel.id);
  const now = useNow(30_000);
  const shown = useMemo(() => list.filter(inChannel), [list]);
  // When many come in at once, one line says so.
  const crowds = useMemo(() => {
    const sizes = new Map<Id, number>();
    let head: Message | undefined;
    for (const m of shown) {
      if (m.kind === 'event' && head && head.text === m.text && dayOf(head.at) === dayOf(m.at)) {
        sizes.set(head.id, (sizes.get(head.id) ?? 0) + 1);
        sizes.set(m.id, -1);
      } else head = m.kind === 'event' ? m : undefined;
    }
    return sizes;
  }, [shown]);
  const { box, away, down, onScroll } = useStick(shown.length);
  const { asking } = live.use((s) => ({ asking: !!s.asking[channel.id] }));
  // Where the red line goes: what was unread when the conversation was opened.
  const [since] = useState(() => readUntil(ws, channel));
  const firstNew = useMemo(
    () => shown.find((m) => m.kind === 'text' && m.at > since && m.by !== ME)?.id,
    [shown, since]
  );
  useOpen(ws, channel.id, undefined, onThread ? -1 : list.length);
  useEffect(() => openChannel(channel.id), [channel.id]);
  useEffect(() => {
    if (mark) document.getElementById(`m-${mark}`)?.scrollIntoView({ block: 'center' });
  }, [mark]);

  const real = tryService('hq')?.inside(ws.id)?.real;
  const direct = channel.kind !== 'channel';
  const [one] = channel.members.map((id) => userOf(ws, id));
  const heads = channel.members.length + channel.more + (channel.joined ? 1 : 0);
  const starred = ws.starred.includes(channel.id);
  const muted = ws.muted.includes(channel.id);
  const pins = channel.pins.flatMap((id) => messagesIn(channel.id).find((m) => m.id === id) ?? []);
  const sleeping =
    channel.kind === 'dm' && one?.active && !isActive(ws, one.id, now) && !atWork(ws, one.id, now);
  const topic = channel.topic;
  const empty = !shown.some((m) => m.kind !== 'event');

  return (
    <section
      aria-label={nameOf(ws, channel)}
      className='flex h-full min-w-0 flex-1 flex-col bg-[var(--s-bg)]'
    >
      <header className='flex h-14 shrink-0 items-center gap-2 border-b border-[var(--s-line)] px-2 @3xl:h-[50px] @3xl:px-4'>
        {narrow && (
          <IconButton label='Back' onClick={back} className='size-10 text-[var(--s-text)]'>
            <ChevronLeft size={24} />
          </IconButton>
        )}
        <button
          type='button'
          onClick={() =>
            channel.kind === 'dm' && one
              ? to(`/user/${encodeURIComponent(one.id)}`)
              : open({ kind: 'details', channelId: channel.id })
          }
          className='flex min-w-0 flex-1 items-center gap-2 rounded-lg bg-[var(--s-soft)] px-2.5 py-1 text-left @3xl:flex-none @3xl:bg-transparent @3xl:px-1.5 @3xl:hover:bg-[var(--s-soft)]'
        >
          {channel.kind === 'dm' && one && <FaceDot ws={ws} user={one} size={28} ring='var(--s-soft)' />}
          <span className='min-w-0'>
            <span className='flex items-center gap-1 text-[16px] leading-[20px] font-black @3xl:text-[18px]'>
              {!direct &&
                (channel.private ? (
                  <Lock size={14} className='shrink-0' />
                ) : (
                  <span className='-mr-0.5'>#</span>
                ))}
              <span className='truncate'>{nameOf(ws, channel)}</span>
              {real && <SimMark provenance='simulated' />}
            </span>
            <span className='flex items-center text-[12px] leading-[15px] text-[var(--s-dim)] @3xl:hidden'>
              {direct
                ? channel.kind === 'dm'
                  ? (one?.title ?? 'Just you')
                  : `${heads} members`
                : `${heads.toLocaleString('en-US')} members`}
              <ChevronRight size={12} />
            </span>
          </span>
        </button>
        {!narrow && topic && (
          <span className='min-w-0 flex-1 truncate text-[13px] text-[var(--s-dim)]'>{topic}</span>
        )}
        <span className='hidden flex-1 @3xl:block' />
        {!narrow && !direct && (
          <button
            type='button'
            onClick={() => open({ kind: 'details', channelId: channel.id, tab: 'members' })}
            className='flex items-center gap-1 rounded-lg border border-[var(--s-line)] p-1 pr-2 text-[13px] font-bold text-[var(--s-dim)]'
          >
            {channel.members.slice(0, 3).map((id) => (
              <Face key={id} user={userOf(ws, id)} size={22} />
            ))}
            {heads.toLocaleString('en-US')}
          </button>
        )}
        {!channel.archived && channel.members.length > 0 && !one?.isTool && (
          <IconButton
            label='Start a huddle'
            onClick={() => startHuddle(channel.id)}
            className='size-10 text-[var(--s-text)]'
          >
            <Headphones size={20} />
          </IconButton>
        )}
        <Drop
          items={[
            channel.kind !== 'dm' && {
              label: 'Open details',
              onSelect: () => open({ kind: 'details', channelId: channel.id })
            },
            channel.kind === 'dm' &&
              !!one && { label: 'View profile', onSelect: () => to(`/user/${encodeURIComponent(one.id)}`) },
            { label: starred ? 'Unstar' : 'Star', onSelect: () => toggleStar(ws.id, channel.id) },
            { label: muted ? 'Unmute' : 'Mute', onSelect: () => void toggleMuted(ws.id, channel.id) },
            {
              label: 'Search in this conversation',
              onSelect: () =>
                to(`/search?q=${encodeURIComponent(`in:${nameOf(ws, channel).split(' ')[0]} `)}`)
            },
            !direct && {
              label: 'Add people',
              onSelect: () => open({ kind: 'add-people', channelId: channel.id })
            }
          ]}
          trigger={
            <IconButton label='More' className='size-10 text-[var(--s-text)]'>
              <MoreVertical size={20} />
            </IconButton>
          }
        />
      </header>
      {pins.length > 0 && (
        <button
          type='button'
          onClick={() => document.getElementById(`m-${pins.at(-1)!.id}`)?.scrollIntoView({ block: 'center' })}
          className='flex shrink-0 items-center gap-2 border-b border-[var(--s-line)] px-4 py-1.5 text-left text-[13px]'
        >
          <Pin size={14} className='shrink-0 text-[var(--s-dim)]' />
          <span className='truncate'>
            <b>{userOf(ws, pins.at(-1)!.by).name}</b> {flat(pins.at(-1)!.text, ws)}
          </span>
        </button>
      )}
      <div className='relative min-h-0 flex-1'>
        <div ref={box} onScroll={onScroll} className={cn('h-full overflow-y-auto', styles.scroll)}>
          <div className='flex min-h-full flex-col justify-end pb-2'>
            <Intro channel={channel} />
            {shown.map((m, i) => {
              const before = shown[i - 1];
              if (crowds.get(m.id) === -1) return null;
              const newDay = !before || dayOf(before.at) !== dayOf(m.at);
              return (
                <div key={m.id}>
                  {newDay && (
                    <div className='relative my-3 flex justify-center'>
                      <span className='absolute inset-x-0 top-1/2 h-px bg-[var(--s-line)]' />
                      <span className='relative rounded-full border border-[var(--s-line)] bg-[var(--s-bg)] px-3.5 py-0.5 text-[13px] font-bold'>
                        {dayName(m.at, now)}
                      </span>
                    </div>
                  )}
                  {m.id === firstNew && i > 0 && (
                    <div className='relative my-1 flex items-center px-4'>
                      <span className='h-px flex-1 bg-[var(--s-red)]' />
                      <span className='pl-2 text-[13px] font-bold text-[var(--s-red)]'>New</span>
                    </div>
                  )}
                  <MessageRow
                    message={m}
                    list={list}
                    others={crowds.get(m.id)}
                    joined={!newDay && m.id !== firstNew && together(before, m)}
                    flash={m.id === mark}
                  />
                </div>
              );
            })}
            {asking && empty && (
              <p className='flex items-center gap-2 px-4 py-3 text-[14px] text-[var(--s-dim)]'>
                <Spinner size={16} /> Loading history
              </p>
            )}
          </div>
        </div>
        {away && (
          <button
            type='button'
            onClick={down}
            className='absolute right-4 bottom-3 flex items-center gap-1.5 rounded-full border border-[var(--s-line)] bg-[var(--s-raised)] px-3 py-1.5 text-[13px] font-bold shadow-md'
          >
            <ArrowDown size={15} /> Latest messages
          </button>
        )}
      </div>
      <Trouble channelId={channel.id} />
      {sleeping && (
        <p className='mx-4 mb-1 text-[13px] text-[var(--s-dim)]'>
          It is {zoneName(zoneOf(ws, one.id), now)} for {one.name.split(' ')[0]}.
        </p>
      )}
      {channel.kind === 'dm' && one && !one.active && !one.isTool ? (
        <p className='border-t border-[var(--s-line)] px-4 py-4 text-center text-[14px] text-[var(--s-dim)]'>
          {one.name}’s account is deactivated.
        </p>
      ) : channel.archived ? (
        <p className='border-t border-[var(--s-line)] px-4 py-4 text-center text-[14px] text-[var(--s-dim)]'>
          This channel is archived.
        </p>
      ) : one?.isTool && direct ? null : !channel.joined ? (
        <div className='flex flex-col items-center gap-2 border-t border-[var(--s-line)] p-4'>
          <p className='text-[14px]'>
            You are viewing <b>#{channel.name}</b>
          </p>
          <Button tone='green' onClick={() => joinChannel(channel.id)}>
            Join channel
          </Button>
        </div>
      ) : (
        <Composer key={channel.id} channel={channel} onSent={down} />
      )}
    </section>
  );
}

export function ThreadView({ channel, rootId }: { channel: Channel; rootId: Id }): React.JSX.Element {
  const { ws, narrow, back, go } = useShell();
  const list = useMessages(channel.id);
  const root = list.find((m) => m.id === rootId);
  const replies = repliesOf(list, rootId);
  const { box, down, onScroll } = useStick(replies.length);
  useOpen(ws, channel.id, rootId, list.length);
  return (
    <section
      aria-label='Thread'
      className={cn(
        'flex h-full min-w-0 flex-col bg-[var(--s-bg)]',
        narrow ? 'flex-1' : 'w-[25rem] shrink-0 border-l border-[var(--s-line)]'
      )}
    >
      <header className='flex h-14 shrink-0 items-center gap-2 border-b border-[var(--s-line)] px-2 @3xl:h-[50px] @3xl:px-4'>
        {narrow && (
          <IconButton label='Back' onClick={back} className='size-10 text-[var(--s-text)]'>
            <ChevronLeft size={24} />
          </IconButton>
        )}
        <div className='min-w-0 flex-1'>
          <h2 className='text-[17px] leading-5 font-black'>Thread</h2>
          <button
            type='button'
            onClick={() => go(pathOf(channel))}
            className='block max-w-full truncate text-[13px] leading-4 text-[var(--s-dim)]'
          >
            {channel.kind === 'channel' ? `#${channel.name}` : nameOf(ws, channel)}
          </button>
        </div>
        {!narrow && (
          <IconButton label='Close thread' onClick={() => go(pathOf(channel))}>
            <X size={20} />
          </IconButton>
        )}
      </header>
      <div ref={box} onScroll={onScroll} className={cn('min-h-0 flex-1 overflow-y-auto', styles.scroll)}>
        <div className='pb-3'>
          {root ? (
            <MessageRow message={root} list={list} inThread />
          ) : (
            <p className='p-4 text-[15px] text-[var(--s-dim)]'>This message is no longer here.</p>
          )}
          {replies.length > 0 && (
            <div className='flex items-center gap-3 px-4 py-2 text-[13px] text-[var(--s-dim)]'>
              {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
              <span className='h-px flex-1 bg-[var(--s-line)]' />
            </div>
          )}
          {replies.map((m, i) => (
            <MessageRow key={m.id} message={m} list={list} inThread joined={together(replies[i - 1], m)} />
          ))}
        </div>
      </div>
      <Trouble channelId={channel.id} />
      {!channel.archived && channel.joined && (
        <Composer key={rootId} channel={channel} thread={rootId} onSent={down} />
      )}
    </section>
  );
}
