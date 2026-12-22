import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import {
  AlarmClock,
  Check,
  Hash,
  Headphones,
  Lock,
  Mail,
  MessageCircle,
  MoreVertical,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { clock, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl } from '@/os/api';
import { fullDate, timeAgo } from '@/ui/format';
import { Media } from '@/ui/media';
import { SimMark } from '@/ui/sim-mark';
import { startHuddle } from '../engine/huddle';
import { flat } from '../engine/markup';
import { nameOf, preview } from '../engine/notify';
import { atWork, isActive, staffOf, userOf, zoneName, zoneOf } from '../engine/people';
import { cancelLater, deactivate, joinChannel, search } from '../engine/player';
import { dmWith } from '../engine/setup';
import { chats, editWs, inChannel, markRead, messageOf, pathOf, plans, readUntil } from '../engine/state';
import { ME } from '../engine/types';
import { aboutLine, Nothing, Page } from './home';
import { Button, Dot, Drop, Face, FaceDot, FIELD, IconButton, useShell } from './kit';
import { MessageRow } from './message';
import type { Lists } from './home';
import type { Id } from '@/contracts/common';

export function Threads({ lists }: { lists: Lists }): React.JSX.Element {
  const { ws, to } = useShell();
  // The number goes away because the player has seen them now.
  useEffect(() => void editWs(ws.id, (w) => void (w.activityAt = clock.now())), [ws.id]);
  const byChannel = chats.use().byChannel;
  return (
    <Page title='Threads'>
      {!lists.threads.length && (
        <Nothing title='No threads yet' text='Threads you take part in are collected here.' />
      )}
      {lists.threads.slice(0, 30).map(({ channel, root, replies }) => (
        <article key={root.id} className='border-b-8 border-[var(--s-soft)] py-3'>
          <button
            type='button'
            onClick={() => to(`/${channel.id}/thread/${root.id}`)}
            className='px-4 text-left'
          >
            <span className='block text-[15px] font-black'>
              {channel.kind === 'channel' ? `#${channel.name}` : nameOf(ws, channel)}
            </span>
          </button>
          <MessageRow message={root} list={byChannel[channel.id] ?? []} inThread />
          {replies.length > 2 && (
            <button
              type='button'
              onClick={() => to(`/${channel.id}/thread/${root.id}`)}
              className='px-4 py-1 pl-15 text-[13px] font-bold text-[var(--s-link)]'
            >
              Show {replies.length - 2} more {replies.length === 3 ? 'reply' : 'replies'}
            </button>
          )}
          {replies.slice(-2).map((m) => (
            <MessageRow key={m.id} message={m} list={[]} inThread />
          ))}
          <div className='px-4 pt-2'>
            <Button onClick={() => to(`/${channel.id}/thread/${root.id}`)}>Reply</Button>
          </div>
        </article>
      ))}
    </Page>
  );
}

export function Later(): React.JSX.Element {
  const { ws, go, open } = useShell();
  const [done, setDone] = useState(false);
  const items = ws.saved.filter((s) => !!s.done === done);
  return (
    <Page title='Later'>
      <div className='flex gap-2 px-4 py-3'>
        {[false, true].map((d) => (
          <button
            key={String(d)}
            type='button'
            aria-pressed={done === d}
            onClick={() => setDone(d)}
            className={cn(
              'h-9 rounded-full border px-4 text-[14px] font-bold',
              done === d
                ? 'border-transparent bg-[var(--s-text)] text-[var(--s-bg)]'
                : 'border-[var(--s-line)]'
            )}
          >
            {d ? 'Completed' : 'In progress'}
          </button>
        ))}
      </div>
      {!items.length && (
        <Nothing
          title={done ? 'Nothing completed' : 'Nothing saved'}
          text='Hold a message and choose Save for later. It waits here until you are done with it.'
        />
      )}
      {items.map((s) => {
        const message = messageOf(s.channelId, s.messageId);
        const channel = ws.channels[s.channelId];
        if (!message || !channel) return null;
        const user = userOf(ws, message.by);
        const set = (recipe: (item: typeof s) => void): void =>
          void editWs(ws.id, (w) => {
            const item = w.saved.find((x) => x.messageId === s.messageId);
            if (item) recipe(item);
          });
        return (
          <div
            key={s.messageId}
            className='flex items-start gap-3 border-b border-[var(--s-faint)] px-4 py-3'
          >
            <Face user={user} />
            <button
              type='button'
              className='min-w-0 flex-1 text-left'
              onClick={() => go(`${pathOf(channel, message.thread)}?m=${message.id}`)}
            >
              <span className='block truncate text-[13px] text-[var(--s-dim)]'>
                {channel.kind === 'channel' ? `#${channel.name}` : 'Direct message'}
                {s.due && !s.done && ` · ${s.reminded ? 'Reminded' : 'Due'} ${fullDate(s.due)}`}
              </span>
              <span className='block text-[15px] font-black'>{user.name}</span>
              <span className='line-clamp-3 text-[15px]'>{preview(message, ws)}</span>
            </button>
            <IconButton label='Remind me' onClick={() => open({ kind: 'remind', message })}>
              <AlarmClock size={19} />
            </IconButton>
            <IconButton
              label={s.done ? 'Move back to in progress' : 'Mark complete'}
              onClick={() => set((x) => void (x.done = !x.done))}
            >
              <Check size={20} />
            </IconButton>
          </div>
        );
      })}
    </Page>
  );
}

export function Drafts(): React.JSX.Element {
  const { ws, go } = useShell();
  const { scheduled } = plans.use((s) => ({ scheduled: s.scheduled }));
  const { byChannel } = chats.use();
  const waiting = Object.values(scheduled)
    .filter((s) => s.ws === ws.id)
    .sort((a, b) => a.at - b.at);
  const drafts = Object.entries(ws.drafts).filter(([key]) => ws.channels[key.split('/')[0]]);
  const sent = Object.keys(ws.channels)
    .flatMap((id) => (byChannel[id] ?? []).filter((m) => m.by === ME && m.kind === 'text'))
    .sort((a, b) => b.at - a.at)
    .slice(0, 25);
  const line = (
    key: string,
    channelId: Id,
    text: string,
    note: string,
    path: string,
    drop?: () => void
  ): React.JSX.Element => (
    <div key={key} className='flex items-center gap-2 border-b border-[var(--s-faint)] px-4 py-3'>
      <button type='button' className='min-w-0 flex-1 text-left' onClick={() => go(path)}>
        <span className='flex gap-2 text-[14px]'>
          <b className='min-w-0 flex-1 truncate'>
            {ws.channels[channelId].kind === 'channel'
              ? `#${ws.channels[channelId].name}`
              : nameOf(ws, ws.channels[channelId])}
          </b>
          <span className='text-[var(--s-dim)]'>{note}</span>
        </span>
        <span className='line-clamp-2 text-[15px]'>{flat(text, ws)}</span>
      </button>
      {drop && (
        <IconButton label='Delete' onClick={drop}>
          <Trash2 size={18} />
        </IconButton>
      )}
    </div>
  );
  return (
    <Page title='Drafts & sent'>
      {!waiting.length && !drafts.length && !sent.length && (
        <Nothing
          title='Nothing here'
          text='What you type and do not send, what is sent later, and what you sent.'
        />
      )}
      {waiting.length > 0 && <h2 className='px-4 pt-4 pb-1 text-[15px] font-black'>Scheduled</h2>}
      {waiting.map((s) =>
        line(s.id, s.channelId, s.text, fullDate(s.at), pathOf({ id: s.channelId }), () => cancelLater(s.id))
      )}
      {drafts.length > 0 && <h2 className='px-4 pt-4 pb-1 text-[15px] font-black'>Drafts</h2>}
      {drafts.map(([key, text]) => {
        const [channelId, thread] = key.split('/');
        return line(
          key,
          channelId,
          text,
          thread ? 'in a thread' : '',
          pathOf({ id: channelId }, thread),
          () => void editWs(ws.id, (w) => void delete w.drafts[key])
        );
      })}
      {sent.length > 0 && <h2 className='px-4 pt-4 pb-1 text-[15px] font-black'>Sent</h2>}
      {sent.map((m) =>
        line(
          m.id,
          m.channelId,
          m.text || preview(m, ws),
          timeAgo(m.at),
          pathOf({ id: m.channelId }, m.thread)
        )
      )}
    </Page>
  );
}

/** All that is new, one conversation after the other: read it, or keep it for later. */
export function CatchUp({ lists }: { lists: Lists }): React.JSX.Element {
  const { ws, to } = useShell();
  const { byChannel } = chats.use();
  // The pile stays as it was when it was opened.
  const [pile] = useState(() =>
    [...lists.direct, ...lists.channels]
      .filter((c) => lists.unread.get(c.id)?.any)
      .map(({ id }) => ({ id, since: readUntil(ws, ws.channels[id]) }))
  );
  const [at, setAt] = useState(0);
  const item = pile[at];
  if (!item)
    return (
      <Page title='Catch up'>
        <Nothing
          title='You are all caught up'
          text={
            pile.length
              ? `You went through ${pile.length} ${pile.length === 1 ? 'conversation' : 'conversations'}.`
              : 'There is nothing new.'
          }
        />
      </Page>
    );
  const channel = ws.channels[item.id];
  const list = byChannel[item.id] ?? [];
  const fresh = list.filter((m) => m.at > item.since && m.by !== ME && inChannel(m) && m.kind !== 'event');
  return (
    <Page title='Catch up' action={<span className='text-[14px]'>{pile.length - at} left</span>}>
      <div className='flex h-full flex-col p-3'>
        <div className='flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[var(--s-line)] shadow-md'>
          <button
            type='button'
            onClick={() => to(`/${channel.id}`)}
            className='flex items-center gap-2 border-b border-[var(--s-line)] px-4 py-3 text-left text-[17px] font-black'
          >
            {channel.kind === 'channel' ? channel.private ? <Lock size={16} /> : <Hash size={18} /> : null}
            <span className='min-w-0 flex-1 truncate'>{nameOf(ws, channel)}</span>
            <span className='text-[13px] font-normal text-[var(--s-dim)]'>{fresh.length} new</span>
          </button>
          <div className='min-h-0 flex-1 overflow-y-auto py-2'>
            {fresh.map((m) => (
              <MessageRow key={m.id} message={m} list={list} />
            ))}
          </div>
        </div>
        <div className='flex gap-3 pt-3'>
          <Button className='min-h-12 flex-1' onClick={() => setAt(at + 1)}>
            Keep unread
          </Button>
          <Button
            tone='green'
            className='min-h-12 flex-1'
            onClick={() => {
              markRead(channel.id);
              setAt(at + 1);
            }}
          >
            Mark as read
          </Button>
        </div>
      </div>
    </Page>
  );
}

export function AllFiles(): React.JSX.Element {
  const { ws, go } = useShell();
  const { byChannel } = chats.use();
  const files = Object.values(ws.channels)
    .filter((c) => c.joined || !c.private)
    .flatMap((c) => (byChannel[c.id] ?? []).flatMap((m) => (m.files ?? []).map((file) => ({ file, m, c }))))
    .sort((a, b) => b.m.at - a.m.at)
    .slice(0, 80);
  return (
    <Page title='Files' tab>
      {!files.length && (
        <Nothing title='No files yet' text='Pictures and files that people send are collected here.' />
      )}
      {files.map(({ file, m, c }) => (
        <button
          key={file.id}
          type='button'
          onClick={() => go(`${pathOf(c, m.thread)}?m=${m.id}`)}
          className='flex w-full items-center gap-3 border-b border-[var(--s-faint)] px-4 py-3 text-left hover:bg-[var(--s-hover)]'
        >
          {file.kind === 'file' || file.kind === 'audio' ? (
            <span className='grid size-11 place-items-center rounded-lg bg-[var(--s-link)] text-[11px] font-black text-white uppercase'>
              {file.name?.split('.').pop()?.slice(0, 4) ?? 'file'}
            </span>
          ) : (
            <Media item={file} className='size-11 rounded-lg object-cover' />
          )}
          <span className='min-w-0'>
            <span className='block truncate text-[15px] font-bold'>{file.name ?? 'Image'}</span>
            <span className='block truncate text-[13px] text-[var(--s-dim)]'>
              {userOf(ws, m.by).name}, {timeAgo(m.at, { style: 'long' })}
            </span>
          </span>
        </button>
      ))}
    </Page>
  );
}

export function SearchPage({ query }: { query: string }): React.JSX.Element {
  const { ws, go, to } = useShell();
  const [text, setText] = useState(query);
  const slow = useDeferredValue(text);
  const found = useMemo(() => (slow.trim().length > 1 ? search(ws, slow) : []), [ws, slow]);
  const word = slow.trim().toLowerCase().replace(/^[#@]/, '');
  const channels = word
    ? Object.values(ws.channels)
        .filter((c) => c.kind === 'channel' && c.name.includes(word))
        .slice(0, 5)
    : [];
  const people = word
    ? staffOf(ws)
        .map((s) => userOf(ws, s.actorId))
        .filter((u) => `${u.name} ${u.title} ${u.department}`.toLowerCase().includes(word))
        .slice(0, 6)
    : [];
  const keep = (): void => {
    const q = text.trim();
    if (q) editWs(ws.id, (w) => void (w.searches = [q, ...w.searches.filter((s) => s !== q)].slice(0, 12)));
  };
  return (
    <Page title='Search'>
      <div className='sticky top-0 z-10 bg-[var(--s-bg)] p-3'>
        <label className='relative block'>
          <Search size={18} className='absolute top-3.5 left-3 text-[var(--s-dim)]' />
          <input
            autoFocus
            type='search'
            value={text}
            aria-label='Search'
            placeholder={`Search ${ws.name}`}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && keep()}
            className={cn(FIELD, 'pl-10')}
          />
        </label>
        <div className='mt-2 flex gap-2 overflow-x-auto'>
          {['from:me', 'in:#', 'has:file', 'has:link', 'has:pin'].map((s) => (
            <button
              key={s}
              type='button'
              onClick={() => setText(`${text.trim()} ${s}`.trim())}
              className='h-8 shrink-0 rounded-full border border-[var(--s-line)] px-3 text-[13px] font-bold'
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      {!text.trim() &&
        (ws.searches.length ? (
          <>
            <h2 className='px-4 py-1 text-[14px] font-black'>Recent searches</h2>
            {ws.searches.map((s) => (
              <button
                key={s}
                type='button'
                onClick={() => setText(s)}
                className='block w-full truncate px-4 py-2.5 text-left text-[16px]'
              >
                {s}
              </button>
            ))}
          </>
        ) : (
          <Nothing title='Find anything' text='Messages, files, channels and people of this workspace.' />
        ))}
      {people.map((u) => (
        <button
          key={u.id}
          type='button'
          onClick={() => (keep(), to(`/user/${encodeURIComponent(u.id)}`))}
          className='flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--s-hover)]'
        >
          <Face user={u} size={32} />
          <span className='min-w-0'>
            <b className='block truncate text-[15px]'>{u.name}</b>
            <span className='block truncate text-[13px] text-[var(--s-dim)]'>{u.title}</span>
          </span>
        </button>
      ))}
      {channels.map((c) => (
        <button
          key={c.id}
          type='button'
          onClick={() => (keep(), to(`/${c.id}`))}
          className='flex w-full items-center gap-3 px-4 py-2.5 text-left text-[15px] font-bold hover:bg-[var(--s-hover)]'
        >
          {c.private ? <Lock size={18} /> : <Hash size={18} />} {c.name}
        </button>
      ))}
      {found.length > 0 && <h2 className='px-4 pt-3 text-[14px] font-black'>Messages</h2>}
      {found.map(({ message, channel }) => (
        <div key={message.id} className='border-b border-[var(--s-faint)]' onClickCapture={keep}>
          <MessageRow message={message} list={[]} inThread where />
          <button
            type='button'
            onClick={() => go(`${pathOf(channel, message.thread)}?m=${message.id}`)}
            className='px-4 pb-2 pl-15 text-[13px] font-bold text-[var(--s-link)]'
          >
            View in {channel.kind === 'channel' ? 'channel' : 'conversation'}
          </button>
        </div>
      ))}
      {word.length > 1 && !found.length && !people.length && !channels.length && (
        <Nothing title='Nothing found' text='Try fewer or other words.' />
      )}
    </Page>
  );
}

export function People(): React.JSX.Element {
  const { ws, to } = useShell();
  const [text, setText] = useState('');
  const now = useNow(60_000);
  const inside = tryService('hq')?.inside(ws.id);
  const all = staffOf(ws)
    .map(({ actorId }) => userOf(ws, actorId))
    .filter((u) => `${u.name} ${u.title} ${u.department}`.toLowerCase().includes(text.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));
  const rest = Math.max(0, (inside?.headcount ?? 0) - staffOf(ws).length);
  return (
    <Page title='People'>
      <div className='p-3'>
        <input
          type='search'
          value={text}
          aria-label='Search people'
          placeholder='Name, title or team'
          onChange={(event) => setText(event.target.value)}
          className={FIELD}
        />
      </div>
      {all.map((u) => (
        <button
          key={u.id}
          type='button'
          onClick={() => to(`/user/${encodeURIComponent(u.id)}`)}
          className='flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-[var(--s-hover)]'
        >
          <FaceDot ws={ws} user={u} size={40} />
          <span className='min-w-0 flex-1'>
            <b className='block truncate text-[15px]'>
              {u.name} {u.profile.status?.emoji}
            </b>
            <span className='block truncate text-[13px] text-[var(--s-dim)]'>
              {u.title}
              {u.department && `, ${u.department}`}
            </span>
          </span>
          <span className='text-[12px] text-[var(--s-dim)]'>{zoneName(zoneOf(ws, u.id), now)}</span>
        </button>
      ))}
      {!all.length && (
        <Nothing
          title='Nobody found'
          text={
            staffOf(ws).length
              ? 'Try another name, title or team.'
              : 'Nobody works here yet. Hire somebody, and they show up here.'
          }
        />
      )}
      {rest > 0 && !text && (
        <p className='px-4 py-5 text-[14px] text-[var(--s-dim)]'>
          And {rest.toLocaleString('en-US')} more who work here and have not written yet.
        </p>
      )}
    </Page>
  );
}

export function AllChannels(): React.JSX.Element {
  const { ws, to, open } = useShell();
  const [text, setText] = useState('');
  const list = Object.values(ws.channels)
    .filter((c) => c.kind === 'channel' && c.name.includes(text.trim().toLowerCase()))
    .sort((a, b) => Number(!!a.archived) - Number(!!b.archived) || a.name.localeCompare(b.name));
  return (
    <Page
      title='Channels'
      action={
        <Button
          className='min-h-8 border-current! bg-transparent! text-[14px] text-current!'
          onClick={() => open({ kind: 'new-channel' })}
        >
          New
        </Button>
      }
    >
      <div className='p-3'>
        <input
          type='search'
          value={text}
          aria-label='Search channels'
          placeholder='Search channels'
          onChange={(event) => setText(event.target.value)}
          className={FIELD}
        />
      </div>
      {list.map((c) => (
        <div key={c.id} className='flex items-center gap-3 border-b border-[var(--s-faint)] px-4 py-2.5'>
          <button type='button' onClick={() => to(`/${c.id}`)} className='min-w-0 flex-1 text-left'>
            <span className='flex items-center gap-1 text-[16px] font-bold'>
              {c.private ? <Lock size={14} /> : <Hash size={15} />}
              <span className='truncate'>{c.name}</span>
            </span>
            <span className='block truncate text-[13px] text-[var(--s-dim)]'>
              {c.archived ? 'Archived. ' : c.joined ? 'Joined. ' : ''}
              {(c.members.length + c.more + (c.joined ? 1 : 0)).toLocaleString('en-US')} members. {c.purpose}
            </span>
          </button>
          {!c.joined && !c.archived && <Button onClick={() => joinChannel(c.id)}>Join</Button>}
        </div>
      ))}
    </Page>
  );
}

/** Who somebody is, on the phone as a page and beside the conversation in a wide window. */
export function ProfileView({ userId }: { userId: Id }): React.JSX.Element {
  const { ws, go, to, narrow, back, open } = useShell();
  const now = useNow(30_000);
  const user = userOf(ws, userId);
  const removed = ws.removed.includes(userId);
  const works = !!tryService('hq')
    ?.staff(ws.id)
    .some((s) => s.actorId === userId);
  const active = isActive(ws, userId, now);
  const zone = zoneOf(ws, userId);
  const own = tryService('hq')?.inside(ws.id)?.own;
  const line = (label: string, value: React.ReactNode): React.JSX.Element => (
    <div className='py-2'>
      <dt className='text-[13px] font-bold text-[var(--s-dim)]'>{label}</dt>
      <dd className='text-[15px]'>{value}</dd>
    </div>
  );
  return (
    <section
      aria-label='Profile'
      className={cn(
        'flex h-full flex-col bg-[var(--s-bg)]',
        narrow ? 'min-w-0 flex-1' : 'w-[22rem] shrink-0 border-l border-[var(--s-line)]'
      )}
    >
      <header className='flex h-14 shrink-0 items-center gap-2 border-b border-[var(--s-line)] px-3 @3xl:h-[50px]'>
        <h2 className='flex-1 text-[17px] font-black'>Profile</h2>
        <IconButton label='Close profile' onClick={back}>
          <X size={20} />
        </IconButton>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 pb-8'>
        <div className='flex justify-center py-5'>
          <Face user={user} size={190} />
        </div>
        <h3 className='flex items-center gap-2 text-[22px] leading-7 font-black'>
          {user.name}
          {user.active && <Dot on={active} />}
        </h3>
        <p className='text-[17px]'>{user.title}</p>
        <div className='mt-2'>
          <SimMark provenance={user.provenance} verbose />
        </div>
        {user.profile.status && (
          <p className='mt-3 text-[15px]'>
            {user.profile.status.emoji} {user.profile.status.text}
          </p>
        )}
        {user.active ? (
          <>
            <p className='mt-3 text-[15px]'>
              {zoneName(zone, now)} local time. {atWork(ws, userId, now) ? 'At work' : 'Off work'}
            </p>
            <div className='mt-4 flex gap-2'>
              <Button className='flex-1' onClick={() => go(pathOf(dmWith(ws, userId)))}>
                <MessageCircle size={17} /> Message
              </Button>
              <Button
                className='flex-1'
                onClick={() => {
                  const channel = dmWith(ws, userId);
                  startHuddle(channel.id);
                  go(pathOf(channel));
                }}
              >
                <Headphones size={17} /> Huddle
              </Button>
              <Drop
                items={[
                  {
                    label: 'Search their messages',
                    onSelect: () => to(`/search?q=${encodeURIComponent(`from:@${user.handle}`)}`)
                  },
                  !!user.email && {
                    label: 'Copy email address',
                    onSelect: () => void navigator.clipboard?.writeText(user.email!)
                  },
                  'divider',
                  {
                    label: 'Deactivate account',
                    danger: true,
                    onSelect: () =>
                      open({
                        kind: 'confirm',
                        title: `Deactivate ${user.name}?`,
                        text: 'They cannot open Slack any more. They still work here, and they and their colleagues will notice.',
                        action: 'Deactivate',
                        danger: true,
                        run: () => deactivate(ws, userId)
                      })
                  }
                ]}
                trigger={
                  <Button aria-label='More' className='px-2'>
                    <MoreVertical size={18} />
                  </Button>
                }
              />
            </div>
          </>
        ) : (
          <div className='mt-4 rounded-xl bg-[var(--s-soft)] p-3 text-[15px]'>
            Deactivated account.
            {removed && works && (
              <Button className='mt-2 w-full' onClick={() => deactivate(ws, userId, true)}>
                Activate again
              </Button>
            )}
          </div>
        )}
        <dl className='mt-4 border-t border-[var(--s-line)] pt-2'>
          {user.email &&
            line(
              'Email',
              <button
                type='button'
                className='flex items-center gap-1.5 break-all text-[var(--s-link)]'
                onClick={() => openApp('gmail', `/compose?to=${encodeURIComponent(user.email!)}`)}
              >
                <Mail size={15} className='shrink-0' /> {user.email}
              </button>
            )}
          {user.department && line('Department', user.department)}
          {user.profile.office && line('Office', user.profile.office)}
          {line('Display name', `@${user.handle}`)}
        </dl>
        {works && !own && (
          <button
            type='button'
            className='mt-2 text-[15px] font-bold text-[var(--s-link)]'
            onClick={() =>
              openUrl(`https://admin.${tryService('hq')?.inside(ws.id)?.domain}/people/${userId}`, {
                preferApp: true
              })
            }
          >
            Open in {tryService('hq')?.inside(ws.id)?.tool}
          </button>
        )}
        <p className='mt-6 text-[13px] leading-5 text-[var(--s-dim)]'>{aboutLine(ws)}</p>
      </div>
    </section>
  );
}
