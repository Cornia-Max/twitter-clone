import { useMemo, useState } from 'react';
import cn from 'clsx';
import {
  Bell,
  Bookmark,
  BookUser,
  ChevronDown,
  ChevronRight,
  Files,
  Hash,
  Headphones,
  Home as HomeIcon,
  Lock,
  MessageCircle,
  MessagesSquare,
  MoreHorizontal,
  Plus,
  Search,
  Send,
  Settings,
  SquarePen,
  ExternalLink,
  WalletCards
} from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { openApp, openUrl } from '@/os/api';
import { SimMark } from '@/ui/sim-mark';
import { timeAgo } from '@/ui/format';
import { nameOf, preview } from '../engine/notify';
import { userOf } from '../engine/people';
import {
  chats,
  follows,
  inChannel,
  live,
  mentionsMe,
  plans,
  repliesOf,
  slack,
  unreadIn,
  unreadOf
} from '../engine/state';
import { ME } from '../engine/types';
import { Face, FaceDot, styles, useShell, WsIcon } from './kit';
import type { Channel, Message, Workspace } from '../engine/types';

/** Everything the lists need, counted once for each change. */
export function useLists(ws: Workspace) {
  const { byChannel } = chats.use();
  const { scheduled } = plans.use((s) => ({ scheduled: s.scheduled }));
  return useMemo(() => {
    const mine = Object.values(ws.channels).filter((c) => c.joined && !c.archived);
    const unread = new Map(mine.map((c) => [c.id, unreadIn(ws, c, byChannel[c.id])]));
    const last = (c: Channel): Message | undefined =>
      (byChannel[c.id] ?? []).findLast((m) => inChannel(m) && m.kind === 'text' && !m.onlyMe);
    const channels = mine.filter((c) => c.kind === 'channel').sort((a, b) => a.name.localeCompare(b.name));
    const direct = mine
      .filter((c) => c.kind !== 'channel' && (last(c) ?? c.members.length))
      .sort((a, b) => (last(b)?.at ?? b.at) - (last(a)?.at ?? a.at));
    const threads = mine
      .flatMap((c) => {
        const list = byChannel[c.id] ?? [];
        return list
          .filter((m) => !m.thread && follows(ws, list, m))
          .map((root) => ({ channel: c, root, replies: repliesOf(list, root.id) }));
      })
      .sort((a, b) => (b.replies.at(-1)?.at ?? 0) - (a.replies.at(-1)?.at ?? 0));
    const freshThreads = threads.filter(
      ({ replies }) => (replies.findLast((r) => r.by !== ME)?.at ?? 0) > ws.activityAt
    ).length;
    const activity = mine
      .flatMap((c) =>
        (byChannel[c.id] ?? []).flatMap((m) => {
          if (m.kind !== 'text' || m.onlyMe) return [];
          const items: {
            kind: 'mention' | 'reply' | 'reaction';
            at: number;
            message: Message;
            channel: Channel;
          }[] = [];
          if (mentionsMe(m)) items.push({ kind: 'mention', at: m.at, message: m, channel: c });
          else if (m.thread && m.by !== ME && threads.some(({ root }) => root.id === m.thread))
            items.push({ kind: 'reply', at: m.at, message: m, channel: c });
          if (m.by === ME && m.reactions?.some((r) => r.by.some((id) => id !== ME)))
            items.push({ kind: 'reaction', at: m.at + 1, message: m, channel: c });
          return items;
        })
      )
      .sort((a, b) => b.at - a.at)
      .slice(0, 80);
    return {
      channels,
      direct,
      unread,
      last,
      threads,
      freshThreads,
      activity,
      freshActivity: activity.filter(({ at, kind }) => kind !== 'reaction' && at > ws.activityAt).length,
      later: ws.saved.filter(({ done }) => !done).length,
      drafts: Object.keys(ws.drafts).length + Object.values(scheduled).filter((s) => s.ws === ws.id).length,
      newOnes: mine.filter((c) => unread.get(c.id)?.any).length
    };
  }, [ws, byChannel, scheduled]);
}
export type Lists = ReturnType<typeof useLists>;

const Count = ({ n }: { n: number }): React.JSX.Element | null =>
  n > 0 ? (
    <span className='grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[var(--s-red)] px-1.5 text-[12px] font-bold text-white'>
      {n > 99 ? '99+' : n}
    </span>
  ) : null;

/** One conversation in a list. `rail`: on the coloured side of the wide window. */
export function Row({
  channel,
  lists,
  rail,
  picked
}: {
  channel: Channel;
  lists: Lists;
  rail?: boolean;
  picked?: boolean;
}): React.JSX.Element {
  const { ws, to } = useShell();
  const { huddle } = live.use((s) => ({ huddle: s.huddle }));
  const unread = lists.unread.get(channel.id);
  const muted = ws.muted.includes(channel.id);
  const bold = unread?.any;
  const people = channel.members.map((id) => userOf(ws, id));
  return (
    <button
      type='button'
      onClick={() => to(`/${channel.id}`)}
      aria-current={picked ? 'page' : undefined}
      className={cn(
        'flex w-full items-center text-left',
        rail
          ? 'h-7 gap-2 rounded-md px-2.5 text-[15px]'
          : 'min-h-11 gap-3.5 px-4 text-[16px] active:bg-[var(--s-hover)]',
        rail && !picked && 'text-white/75 hover:bg-white/12',
        picked && 'bg-[var(--s-picked)] text-[var(--s-picked-text)]',
        bold && 'font-black',
        bold && rail && !picked && 'text-white',
        muted && 'opacity-55'
      )}
    >
      <span className='grid w-[22px] shrink-0 place-items-center'>
        {channel.kind === 'channel' ? (
          channel.private ? (
            <Lock size={rail ? 14 : 18} strokeWidth={bold ? 2.8 : 2} />
          ) : (
            <Hash size={rail ? 16 : 20} strokeWidth={bold ? 2.8 : 2} />
          )
        ) : channel.kind === 'group' ? (
          <span
            className={cn(
              'grid size-[22px] place-items-center rounded text-[12px] font-bold',
              rail ? 'bg-white/20' : 'bg-[var(--s-soft)]'
            )}
          >
            {people.length}
          </span>
        ) : (
          <FaceDot
            ws={ws}
            user={people[0] ?? userOf(ws, ME)}
            size={22}
            ring={picked ? 'var(--s-picked)' : rail ? 'var(--s-side)' : 'var(--s-bg)'}
          />
        )}
      </span>
      <span className='min-w-0 flex-1 truncate'>
        {nameOf(ws, channel)}
        {channel.kind === 'dm' && !channel.members.length && <span className='opacity-60'> (you)</span>}
        {channel.kind === 'dm' && people[0]?.profile.status && (
          <span className='ml-1.5'>{people[0].profile.status.emoji}</span>
        )}
      </span>
      {huddle?.channelId === channel.id && <Headphones size={16} aria-label='You are in a huddle here' />}
      <Count n={unread?.count ?? 0} />
    </button>
  );
}

export function Section({
  title,
  children,
  rail,
  action
}: {
  title: string;
  children: React.ReactNode;
  rail?: boolean;
  action?: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(true);
  return (
    <section className={rail ? 'px-2 pt-3' : 'border-t border-[var(--s-faint)] py-1.5'}>
      <div className={cn('flex items-center', rail ? 'text-white/75' : 'pr-2')}>
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(
            'flex min-w-0 flex-1 items-center text-left',
            rail
              ? 'h-7 gap-2 rounded-md px-2.5 text-[15px] hover:bg-white/12'
              : 'min-h-10 px-4 text-[15px] font-black'
          )}
        >
          {rail && <ChevronDown size={14} className={cn('transition-transform', !open && '-rotate-90')} />}
          <span className='flex-1 truncate'>{title}</span>
          {!rail && (
            <ChevronDown
              size={18}
              className={cn('text-[var(--s-dim)] transition-transform', !open && '-rotate-90')}
            />
          )}
        </button>
        {action}
      </div>
      {open && children}
    </section>
  );
}

function Groups({
  lists,
  rail,
  picked
}: {
  lists: Lists;
  rail?: boolean;
  picked?: string;
}): React.JSX.Element {
  const { ws, open } = useShell();
  const row = (c: Channel): React.JSX.Element => (
    <Row key={c.id} channel={c} lists={lists} rail={rail} picked={picked === c.id} />
  );
  const starred = [...lists.channels, ...lists.direct].filter((c) => ws.starred.includes(c.id));
  const rest = lists.channels.filter((c) => !ws.starred.includes(c.id));
  const add = (label: string, run: () => void): React.JSX.Element => (
    <button
      type='button'
      onClick={run}
      className={cn(
        'flex w-full items-center text-left',
        rail
          ? 'h-7 gap-2 rounded-md px-2.5 text-[15px] text-white/75 hover:bg-white/12'
          : 'min-h-11 gap-3.5 px-4 text-[16px] text-[var(--s-dim)]'
      )}
    >
      <span className='grid w-[22px] place-items-center'>
        <Plus size={rail ? 16 : 20} />
      </span>
      {label}
    </button>
  );
  return (
    <>
      {starred.length > 0 && (
        <Section title='Starred' rail={rail}>
          {starred.map(row)}
        </Section>
      )}
      <Section title='Channels' rail={rail}>
        {rest.map(row)}
        {add('Add channels', () => open({ kind: 'new-channel' }))}
      </Section>
      <Section title='Direct messages' rail={rail}>
        {lists.direct
          .filter((c) => !ws.starred.includes(c.id))
          .slice(0, 20)
          .map(row)}
        {add('Start a new message', () => open({ kind: 'new-message' }))}
      </Section>
    </>
  );
}

function Tile({
  icon,
  title,
  note,
  onClick,
  strong
}: {
  icon: React.ReactNode;
  title: string;
  note: string;
  onClick: () => void;
  strong?: boolean;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className='flex w-[7.1rem] shrink-0 flex-col items-start rounded-xl border border-[var(--s-line)] px-3 py-2.5 text-left active:bg-[var(--s-hover)]'
    >
      {icon}
      <span className='mt-1.5 text-[15px] leading-5 font-bold'>{title}</span>
      <span
        className={cn(
          'text-[13px] leading-4',
          strong ? 'font-bold text-[var(--s-link)]' : 'text-[var(--s-dim)]'
        )}
      >
        {note}
      </span>
    </button>
  );
}

/** First screen on the phone. */
export function Home({ lists }: { lists: Lists }): React.JSX.Element {
  const { ws, to, open } = useShell();
  const { huddle } = live.use((s) => ({ huddle: s.huddle }));
  const me = userOf(ws, ME);
  const real = tryService('hq')?.inside(ws.id)?.real;
  return (
    <div className={cn('relative flex h-full flex-col', styles.header)}>
      <header className='flex shrink-0 items-center gap-2.5 px-4 pt-3 pb-2.5 text-white'>
        <button
          type='button'
          onClick={() => open({ kind: 'workspaces' })}
          className='flex min-w-0 flex-1 items-center gap-2.5 text-left'
          aria-label={`${ws.name}, switch workspace`}
        >
          <WsIcon ws={ws} size={34} />
          <span className='truncate text-[21px] font-black'>{ws.name}</span>
          {real && <SimMark provenance='simulated' />}
        </button>
        <button type='button' aria-label='You' onClick={() => to('/more')}>
          <FaceDot ws={ws} user={me} size={34} ring='#5a1f62' />
        </button>
      </header>
      <div className='flex shrink-0 gap-2 px-3 pb-3'>
        <button
          type='button'
          onClick={() => to('/search')}
          className='flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl bg-white/20 px-3.5 text-[16px] text-white/80'
        >
          <Search size={19} />
          Jump to or search...
        </button>
        <button
          type='button'
          aria-label='People'
          onClick={() => to('/people')}
          className='grid h-11 w-12 shrink-0 place-items-center rounded-xl bg-white/20 text-white'
        >
          <BookUser size={20} />
        </button>
      </div>
      <div
        className={cn('min-h-0 flex-1 overflow-y-auto rounded-t-2xl bg-[var(--s-bg)] pb-24', styles.scroll)}
      >
        <div className='flex gap-2 overflow-x-auto px-4 py-3.5 [scrollbar-width:none]'>
          <Tile
            icon={<WalletCards size={20} />}
            title='Catch up'
            note={lists.newOnes ? `${lists.newOnes} new` : 'All read'}
            strong={!!lists.newOnes}
            onClick={() => to('/catchup')}
          />
          <Tile
            icon={<MessagesSquare size={20} />}
            title='Threads'
            note={lists.freshThreads ? `${lists.freshThreads} new` : 'Caught up'}
            strong={!!lists.freshThreads}
            onClick={() => to('/threads')}
          />
          <Tile
            icon={<Bookmark size={20} />}
            title='Later'
            note={lists.later ? `${lists.later} ${lists.later === 1 ? 'item' : 'items'}` : 'Nothing saved'}
            onClick={() => to('/later')}
          />
          <Tile
            icon={<Send size={20} />}
            title='Drafts & sent'
            note={`${lists.drafts} waiting`}
            onClick={() => to('/drafts')}
          />
          <Tile icon={<Files size={20} />} title='Files' note='All files' onClick={() => to('/files')} />
        </div>
        {huddle?.ws === ws.id && (
          <button
            type='button'
            onClick={() => to('/huddle')}
            className='mx-4 mb-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-xl border border-[#8fd9c1] bg-[#e3fbf2] px-4 py-2.5 text-left text-[#0b5f47]'
          >
            <Headphones size={20} />
            <span className='min-w-0'>
              <span className='block truncate font-black'>{nameOf(ws, ws.channels[huddle.channelId])}</span>
              <span className='block text-[14px]'>Tap to go back to the huddle</span>
            </span>
          </button>
        )}
        <Groups lists={lists} />
      </div>
      <button
        type='button'
        aria-label='New message'
        onClick={() => open({ kind: 'new-message' })}
        className='absolute right-4 bottom-4 grid size-14 place-items-center rounded-full bg-[#4a154b] text-white shadow-lg'
      >
        <SquarePen size={23} />
      </button>
    </div>
  );
}

const TABS = [
  { id: '', label: 'Home', icon: HomeIcon },
  { id: 'dms', label: 'DMs', icon: MessageCircle },
  { id: 'activity', label: 'Activity', icon: Bell },
  { id: 'files', label: 'Files', icon: Files },
  { id: 'more', label: 'More', icon: MoreHorizontal }
];
const badgeOf = (id: string, lists: Lists): number =>
  id === 'dms'
    ? lists.direct.reduce((sum, c) => sum + (lists.unread.get(c.id)?.count ?? 0), 0)
    : id === 'activity'
      ? lists.freshActivity
      : 0;

export function TabBar({ at, lists }: { at: string; lists: Lists }): React.JSX.Element {
  const { ws, go } = useShell();
  return (
    <nav className='flex h-16 shrink-0 border-t border-[var(--s-line)] bg-[var(--s-bg)] px-1'>
      {TABS.map(({ id, label, icon: Icon }) => {
        const on = at === id;
        const badge = badgeOf(id, lists);
        return (
          <button
            key={label}
            type='button'
            aria-current={on ? 'page' : undefined}
            onClick={() => go(`/client/${ws.key}${id && `/${id}`}`, { replace: true })}
            className={cn(
              'relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[12px]',
              on ? 'font-bold text-[var(--s-text)]' : 'text-[var(--s-dim)]'
            )}
          >
            <Icon size={23} strokeWidth={on ? 2.5 : 1.9} />
            {label}
            {badge > 0 && (
              <span className='absolute top-1 left-1/2 ml-1.5'>
                <Count n={badge} />
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

/** The wide window: places on the far left, conversations beside them. */
export function Rail({ at, lists }: { at: string; lists: Lists }): React.JSX.Element {
  const { ws, go, open } = useShell();
  const others = slack.use((s) => ({
    n: Object.values(s.byId)
      .filter((w) => w.id !== ws.id)
      .reduce((sum, w) => sum + unreadOf(w), 0)
  })).n;
  const items = [...TABS.slice(0, 4), { id: 'later', label: 'Later', icon: Bookmark }, TABS[4]];
  return (
    <nav className='flex w-[70px] shrink-0 flex-col items-center gap-3 pt-2 pb-3 text-white'>
      <button
        type='button'
        aria-label={`${ws.name}, switch workspace`}
        onClick={() => open({ kind: 'workspaces' })}
        className='relative'
      >
        <WsIcon ws={ws} size={36} />
        {others > 0 && (
          <span className='absolute -top-1.5 -right-2'>
            <Count n={others} />
          </span>
        )}
      </button>
      {items.map(({ id, label, icon: Icon }) => {
        const badge = badgeOf(id, lists);
        const on = at === id;
        return (
          <button
            key={label}
            type='button'
            aria-current={on ? 'page' : undefined}
            onClick={() => go(`/client/${ws.key}${id && `/${id}`}`)}
            className='group relative flex w-full flex-col items-center gap-1 text-[11px] font-bold'
          >
            <span
              className={cn(
                'grid size-9 place-items-center rounded-lg',
                on ? 'bg-white/25' : 'group-hover:bg-white/15'
              )}
            >
              <Icon size={20} />
            </span>
            {label}
            {badge > 0 && (
              <span className='absolute -top-1 right-2'>
                <Count n={badge} />
              </span>
            )}
          </button>
        );
      })}
      <span className='flex-1' />
      <button
        type='button'
        aria-label='New message'
        onClick={() => open({ kind: 'new-message' })}
        className='grid size-9 place-items-center rounded-full bg-white/20'
      >
        <Plus size={20} />
      </button>
      <button type='button' aria-label='You' onClick={() => go(`/client/${ws.key}/more`)}>
        <FaceDot ws={ws} user={userOf(ws, ME)} size={36} ring='var(--s-top)' />
      </button>
    </nav>
  );
}

export function Sidebar({
  lists,
  picked,
  path
}: {
  lists: Lists;
  picked?: string;
  path: string;
}): React.JSX.Element {
  const { ws, to, open } = useShell();
  const real = tryService('hq')?.inside(ws.id)?.real;
  const link = (icon: React.ReactNode, label: string, rest: string, n = 0): React.JSX.Element => (
    <button
      type='button'
      onClick={() => to(rest)}
      className={cn(
        'flex h-7 w-full items-center gap-2 rounded-md px-2.5 text-left text-[15px]',
        path === rest.slice(1)
          ? 'bg-[var(--s-picked)] text-[var(--s-picked-text)]'
          : 'text-white/75 hover:bg-white/12'
      )}
    >
      <span className='grid w-[22px] place-items-center'>{icon}</span>
      <span className='flex-1'>{label}</span>
      <Count n={n} />
    </button>
  );
  return (
    <aside
      className={cn(
        'w-64 shrink-0 overflow-y-auto rounded-l-lg bg-[var(--s-side)] pb-6 text-white',
        styles.scroll
      )}
    >
      <header className='flex h-[50px] items-center gap-1 px-4'>
        <button
          type='button'
          onClick={() => open({ kind: 'workspaces' })}
          className='flex min-w-0 flex-1 items-center gap-1 text-left text-[18px] font-black'
        >
          <span className='truncate'>{ws.name}</span>
          <ChevronDown size={16} className='shrink-0' />
          {real && <SimMark provenance='simulated' />}
        </button>
        <button
          type='button'
          aria-label='New message'
          onClick={() => open({ kind: 'new-message' })}
          className='grid size-9 place-items-center rounded-lg hover:bg-white/12'
        >
          <SquarePen size={19} />
        </button>
      </header>
      <div className='space-y-px px-2'>
        {link(<WalletCards size={16} />, 'Catch up', '/catchup')}
        {link(<MessagesSquare size={16} />, 'Threads', '/threads', lists.freshThreads)}
        {link(<Send size={16} />, 'Drafts & sent', '/drafts')}
        {link(<BookUser size={16} />, 'People', '/people')}
      </div>
      <Groups lists={lists} rail picked={picked} />
    </aside>
  );
}

/* --------------------------------------------------------- tabs ------------------------------------------------- */

export function Page({
  title,
  children,
  action,
  tab
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  tab?: boolean;
}): React.JSX.Element {
  const { narrow, back } = useShell();
  return (
    <section aria-label={title} className='flex h-full min-w-0 flex-1 flex-col bg-[var(--s-bg)]'>
      <header
        className={cn(
          'flex shrink-0 items-center gap-2 px-4',
          narrow ? cn('h-14 text-white', styles.header) : 'h-[50px] border-b border-[var(--s-line)]'
        )}
      >
        {narrow && !tab && (
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='-ml-2 grid size-10 place-items-center'
          >
            <ChevronRight size={24} className='rotate-180' />
          </button>
        )}
        <h1 className='min-w-0 flex-1 truncate text-[20px] font-black'>{title}</h1>
        {action}
      </header>
      <div className={cn('min-h-0 flex-1 overflow-y-auto', styles.scroll)}>{children}</div>
    </section>
  );
}

export const Nothing = ({ title, text }: { title: string; text: string }): React.JSX.Element => (
  <div className='mx-auto max-w-sm px-8 py-16 text-center'>
    <p className='text-[18px] font-black'>{title}</p>
    <p className='mt-1 text-[15px] text-[var(--s-dim)]'>{text}</p>
  </div>
);

export function Dms({ lists }: { lists: Lists }): React.JSX.Element {
  const { ws, to, open } = useShell();
  useNow(60_000);
  return (
    <Page
      title='Direct messages'
      tab
      action={
        <button
          type='button'
          aria-label='New message'
          onClick={() => open({ kind: 'new-message' })}
          className='grid size-10 place-items-center'
        >
          <SquarePen size={20} />
        </button>
      }
    >
      {lists.direct.length === 0 && (
        <Nothing
          title='No messages yet'
          text='Write to somebody who works here. They answer when they see it.'
        />
      )}
      {lists.direct.map((c) => {
        const last = lists.last(c);
        const unread = lists.unread.get(c.id);
        const [one] = c.members.map((id) => userOf(ws, id));
        return (
          <button
            key={c.id}
            type='button'
            onClick={() => to(`/${c.id}`)}
            className='flex w-full items-center gap-3 border-b border-[var(--s-faint)] px-4 py-3 text-left hover:bg-[var(--s-hover)]'
          >
            {c.kind === 'group' ? (
              <span className='grid size-11 place-items-center rounded-xl bg-[var(--s-soft)] font-bold'>
                {c.members.length}
              </span>
            ) : (
              <FaceDot ws={ws} user={one ?? userOf(ws, ME)} size={44} />
            )}
            <span className='min-w-0 flex-1'>
              <span className='flex items-baseline gap-2'>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-[16px]',
                    unread?.any ? 'font-black' : 'font-bold'
                  )}
                >
                  {nameOf(ws, c)}
                </span>
                {last && <span className='text-[12px] text-[var(--s-dim)]'>{timeAgo(last.at)}</span>}
              </span>
              <span className='flex items-center gap-2'>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-[15px]',
                    unread?.any ? 'text-[var(--s-text)]' : 'text-[var(--s-dim)]'
                  )}
                >
                  {last
                    ? `${last.by === ME ? 'You: ' : ''}${last.request ? 'A plan needs your decision' : preview(last, ws)}`
                    : (one?.title ?? '')}
                </span>
                <Count n={unread?.count ?? 0} />
              </span>
            </span>
          </button>
        );
      })}
    </Page>
  );
}

const WHY = { mention: 'Mentioned you', reply: 'Replied in a thread', reaction: 'Reacted to your message' };
export function Activity({ lists }: { lists: Lists }): React.JSX.Element {
  const { ws, go } = useShell();
  const [kind, setKind] = useState<'all' | keyof typeof WHY>('all');
  const [seen] = useState(ws.activityAt);
  const items = lists.activity.filter((a) => kind === 'all' || a.kind === kind);
  return (
    <Page title='Activity' tab>
      <div className='flex gap-2 overflow-x-auto px-4 py-3'>
        {(['all', 'mention', 'reply', 'reaction'] as const).map((k) => (
          <button
            key={k}
            type='button'
            aria-pressed={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              'h-9 shrink-0 rounded-full border px-4 text-[14px] font-bold',
              kind === k
                ? 'border-transparent bg-[var(--s-text)] text-[var(--s-bg)]'
                : 'border-[var(--s-line)]'
            )}
          >
            {k === 'all' ? 'All' : k === 'mention' ? 'Mentions' : k === 'reply' ? 'Threads' : 'Reactions'}
          </button>
        ))}
      </div>
      {!items.length && (
        <Nothing
          title='Nothing here yet'
          text='When somebody mentions you, answers you or reacts to you, it shows up here.'
        />
      )}
      {items.map(({ kind: why, message, channel, at }) => {
        const others = message.reactions?.filter((r) => r.by.some((id) => id !== ME)) ?? [];
        const user = userOf(
          ws,
          why === 'reaction' ? (others.at(-1)?.by.findLast((id) => id !== ME) ?? ME) : message.by
        );
        return (
          <button
            key={`${why}${message.id}`}
            type='button'
            onClick={() =>
              go(
                `/client/${ws.key}/${channel.id}${message.thread ? `/thread/${message.thread}` : `?m=${message.id}`}`
              )
            }
            className={cn(
              'flex w-full gap-3 border-b border-[var(--s-faint)] px-4 py-3 text-left hover:bg-[var(--s-hover)]',
              at > seen && 'bg-[var(--s-mine)]'
            )}
          >
            <Face user={user} />
            <span className='min-w-0 flex-1'>
              <span className='flex gap-2 text-[13px] text-[var(--s-dim)]'>
                <span className='min-w-0 flex-1 truncate'>
                  {WHY[why]} {channel.kind === 'channel' ? `in #${channel.name}` : ''}
                </span>
                {timeAgo(message.at)}
              </span>
              <span className='block text-[15px] font-black'>{user.name}</span>
              <span className='line-clamp-2 text-[15px]'>
                {why === 'reaction' && <b>{others.map((r) => r.emoji).join(' ')} </b>}
                {preview(message, ws)}
              </span>
            </span>
          </button>
        );
      })}
    </Page>
  );
}

export function More(): React.JSX.Element {
  const { ws, to, open } = useShell();
  const me = userOf(ws, ME);
  const inside = tryService('hq')?.inside(ws.id);
  const paused = (ws.me.pausedUntil ?? 0) > useNow(30_000);
  const row = (icon: React.ReactNode, label: string, run: () => void, note?: string): React.JSX.Element => (
    <button
      type='button'
      onClick={run}
      className='flex min-h-13 w-full items-center gap-4 px-5 text-left text-[16px] hover:bg-[var(--s-hover)]'
    >
      <span className='text-[var(--s-dim)]'>{icon}</span>
      <span className='flex-1'>{label}</span>
      {note && <span className='text-[14px] text-[var(--s-dim)]'>{note}</span>}
    </button>
  );
  return (
    <Page title='More' tab>
      <div className='flex items-center gap-4 px-5 py-5'>
        <FaceDot ws={ws} user={me} size={56} />
        <div className='min-w-0'>
          <p className='truncate text-[19px] font-black'>{me.name}</p>
          <p className='text-[14px] text-[var(--s-dim)]'>{ws.me.away ? 'Away' : 'Active'}</p>
        </div>
      </div>
      <button
        type='button'
        onClick={() => open({ kind: 'status' })}
        className='mx-5 mb-3 flex min-h-12 w-[calc(100%-2.5rem)] items-center gap-3 rounded-xl border border-[var(--s-line)] px-4 text-left text-[15px]'
      >
        <span className='text-[18px]'>{ws.me.status?.emoji ?? '🙂'}</span>
        <span className={cn('truncate', !ws.me.status && 'text-[var(--s-dim)]')}>
          {ws.me.status?.text ?? 'What’s your status?'}
        </span>
      </button>
      {row(<Bookmark size={21} />, 'Later', () => to('/later'))}
      {row(<MessagesSquare size={21} />, 'Threads', () => to('/threads'))}
      {row(<Send size={21} />, 'Drafts & sent', () => to('/drafts'))}
      {row(<BookUser size={21} />, 'People', () => to('/people'))}
      {row(<Hash size={21} />, 'All channels', () => to('/channels'))}
      {row(
        <Settings size={21} />,
        'Preferences',
        () => open({ kind: 'preferences' }),
        paused ? 'Notifications paused' : undefined
      )}
      {inside &&
        row(<ExternalLink size={21} />, `Open ${inside.tool}`, () =>
          tryService('hq')
            ?.firms()
            .find((f) => f.id === ws.id)?.url
            ? openUrl(
                tryService('hq')!
                  .firms()
                  .find((f) => f.id === ws.id)!.url,
                { preferApp: true }
              )
            : openApp('admin')
        )}
      <p className='px-5 py-6 text-[13px] leading-5 text-[var(--s-dim)]'>{aboutLine(ws)}</p>
    </Page>
  );
}

/** Said wherever somebody enters: a game made this up. */
export function aboutLine(ws: Workspace): string {
  return tryService('hq')?.inside(ws.id)?.real
    ? `Invented by this game. It says nothing about what really goes on at ${ws.name}. The people who work here do not exist.`
    : 'The people who work here exist only in this game.';
}
