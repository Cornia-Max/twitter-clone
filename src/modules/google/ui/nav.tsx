import { useMemo, useState } from 'react';
import cn from 'clsx';
import {
  createLucideIcon,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  File,
  Inbox,
  Info,
  Layers,
  Mail,
  MessagesSquare,
  OctagonAlert,
  Pencil,
  Plus,
  Send,
  Settings,
  Star,
  Tag,
  Trash2,
  Users
} from 'lucide-react';
import { openApp } from '@/os/api';
import { bytes } from '@/ui/format';
import { addLabel } from '../engine/actions';
import { usePrefs } from '../engine/state';
import { threadsIn } from '../engine/threads';
import { StorageBar, useStorage } from './storage';
import { LabelForm } from './dialogs';
import { HOVER, INK, LabelMark, labelPath, LINE, LINK, QUIET, useMailSource } from './shared';
import type { LucideIcon } from 'lucide-react';
import type { SimAccount } from '@/contracts/identity';
import type { Box } from './shared';

/** Gmail's importance marker as an outline, for the folder. */
const ImportantIcon = createLucideIcon('important', [
  ['path', { d: 'M4 18h10.2c.7 0 1.3-.3 1.7-.9L20 12l-4.1-5.1c-.4-.6-1-.9-1.7-.9H4l4 6z', key: 'marker' }]
]);

interface Entry {
  path: string;
  label: string;
  icon: LucideIcon;
  count?: number;
  /** Unread mail makes the row bold; Drafts and Scheduled only count. */
  strong?: boolean;
  colour?: string;
  fresh?: string;
}

export function useCounts(box: Box): Record<string, number> {
  const source = useMailSource();
  const mine = box.addresses.join();
  return useMemo(() => {
    const counts: Record<string, number> = {};
    for (const thread of threadsIn({ kind: 'inbox' }, box, source, source.now)) {
      if (!thread.unread) continue;
      counts[thread.category] = (counts[thread.category] ?? 0) + 1;
      for (const label of thread.labels) counts[labelPath(label)] = (counts[labelPath(label)] ?? 0) + 1;
    }
    counts.drafts = threadsIn({ kind: 'drafts' }, box, source, source.now).length;
    counts.scheduled = threadsIn({ kind: 'scheduled' }, box, source, source.now).length;
    counts.spam = threadsIn({ kind: 'spam' }, box, source, source.now).filter(({ unread }) => unread).length;
    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `box` is rebuilt every render; its content is what counts
  }, [box.id, mine, source]);
}

function Rows({
  entries,
  active,
  go,
  wide
}: {
  entries: Entry[];
  active: string;
  go: (path: string) => void;
  wide: boolean;
}): React.JSX.Element {
  return (
    <>
      {entries.map(({ path, label, icon: Icon, count, strong, colour }) => {
        const on = active === path;
        return (
          <button
            key={path}
            type='button'
            aria-current={on ? 'page' : undefined}
            onClick={() => go(path)}
            className={cn(
              'flex w-full items-center text-left text-[14px]',
              wide
                ? 'h-8 gap-[18px] rounded-full pr-3 pl-[18px]'
                : 'h-14 gap-3 rounded-full pr-6 pl-4 font-medium',
              on
                ? 'bg-[#d3e3fd] text-[#001d35] dark:bg-[#004a77] dark:text-[#c2e7ff]'
                : cn(HOVER, wide ? INK : QUIET),
              ((strong && !!count) || (on && wide)) && 'font-bold'
            )}
          >
            <Icon
              size={wide ? 18 : 22}
              strokeWidth={on ? 2.3 : 1.8}
              className='shrink-0'
              style={colour ? { color: colour, fill: colour } : undefined}
              aria-hidden
            />
            <span className='min-w-0 flex-1 truncate'>{label}</span>
            {!!count && <span className='text-[12px]'>{count > 999 ? '999+' : count}</span>}
          </button>
        );
      })}
    </>
  );
}

interface NavProps {
  account: SimAccount;
  accounts: SimAccount[];
  box: Box;
  active: string;
  go: (path: string) => void;
  compose: () => void;
  wide: boolean;
}

/** The left column of the web layout and the drawer on the phone. */
export function Nav({ account, accounts, box, active, go, compose, wide }: NavProps): React.JSX.Element {
  const counts = useCounts(box);
  const { labels, tabs } = usePrefs(account.id);
  const { used, limit } = useStorage(account);
  const [more, setMore] = useState(!wide);
  const [adding, setAdding] = useState(false);
  const categories: Entry[] = [
    ...(tabs.promotions
      ? [
          {
            path: '/category/promotions',
            label: 'Promotions',
            icon: Tag,
            count: counts.promotions,
            strong: true
          }
        ]
      : []),
    ...(tabs.social
      ? [{ path: '/category/social', label: 'Social', icon: Users, count: counts.social, strong: true }]
      : []),
    ...(tabs.updates
      ? [{ path: '/category/updates', label: 'Updates', icon: Info, count: counts.updates, strong: true }]
      : []),
    ...(tabs.forums
      ? [
          {
            path: '/category/forums',
            label: 'Forums',
            icon: MessagesSquare,
            count: counts.forums,
            strong: true
          }
        ]
      : [])
  ];
  const first: Entry[] = [
    { path: '/', label: wide ? 'Inbox' : 'Primary', icon: Inbox, count: counts.primary, strong: true },
    ...(wide ? [] : categories)
  ];
  const system: Entry[] = [
    { path: '/starred', label: 'Starred', icon: Star },
    { path: '/snoozed', label: 'Snoozed', icon: Clock },
    { path: '/important', label: 'Important', icon: ImportantIcon },
    { path: '/sent', label: 'Sent', icon: Send },
    ...(wide
      ? []
      : [{ path: '/scheduled', label: 'Scheduled', icon: CalendarClock, count: counts.scheduled }]),
    { path: '/drafts', label: 'Drafts', icon: File, count: counts.drafts, strong: wide }
  ];
  const rest: Entry[] = [
    ...(wide
      ? [{ path: '/scheduled', label: 'Scheduled', icon: CalendarClock, count: counts.scheduled }]
      : []),
    { path: '/all', label: 'All mail', icon: Mail },
    { path: '/spam', label: 'Spam', icon: OctagonAlert, count: counts.spam },
    { path: '/trash', label: 'Trash', icon: Trash2 },
    ...(wide ? categories : [])
  ];
  const own: Entry[] = labels.map(({ name, color }) => ({
    path: labelPath(name),
    label: name,
    icon: LabelMark,
    colour: color ?? '#5f6368',
    count: counts[labelPath(name)],
    strong: true
  }));
  const rows = (entries: Entry[]): React.JSX.Element => (
    <Rows entries={entries} active={active} go={go} wide={wide} />
  );
  const heading = (text: string): React.JSX.Element => (
    <p className={cn('px-4 pt-5 pb-2 text-[14px]', QUIET)}>{text}</p>
  );

  return (
    <nav
      aria-label='Mailboxes'
      className={cn('no-scrollbar h-full overflow-y-auto pb-4', INK, wide ? 'w-64 shrink-0 px-4' : 'px-3')}
    >
      {wide ? (
        <div className='pb-4'>
          <button
            type='button'
            onClick={compose}
            className='flex h-14 items-center gap-3 rounded-2xl bg-[#c2e7ff] pr-6 pl-4 text-[14px] font-medium text-[#001d35] hover:shadow-md focus-visible:outline-2 dark:bg-[#004a77] dark:text-[#c2e7ff]'
          >
            <Pencil size={20} aria-hidden /> Compose
          </button>
        </div>
      ) : (
        <p className='border-b border-[#e1e3e1] px-4 py-5 text-[22px] text-[#d93025] dark:border-[#37393b] dark:text-[#f28b82]'>
          Gmail
        </p>
      )}
      <div className={cn(!wide && 'pt-2')}>
        {!wide && accounts.length > 1 && rows([{ path: '/all-inboxes', label: 'All inboxes', icon: Layers }])}
        {rows(first)}
        {!wide && heading('All labels')}
        {rows(system)}
        {wide && (
          <button
            type='button'
            onClick={() => setMore(!more)}
            aria-expanded={more}
            className={cn(
              'flex h-8 w-full items-center gap-[18px] rounded-full pl-[18px] text-[14px]',
              HOVER
            )}
          >
            {more ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            {more ? 'Less' : 'More'}
          </button>
        )}
        {(more || rest.some(({ path }) => path === active)) && rows(rest)}
        {wide && accounts.length > 1 && rows([{ path: '/all-inboxes', label: 'All inboxes', icon: Layers }])}
        {wide ? (
          <p className='mt-4 flex h-9 items-center pr-1 pl-[18px] text-[16px]'>
            Labels
            <button
              type='button'
              aria-label='Create new label'
              onClick={() => setAdding(true)}
              className={cn('ml-auto grid h-8 w-8 place-items-center rounded-full', HOVER)}
            >
              <Plus size={18} />
            </button>
          </p>
        ) : (
          own.length > 0 && heading('Labels')
        )}
        {rows(own)}
        {!wide && (
          <>
            <button
              type='button'
              onClick={() => setAdding(true)}
              className={cn(
                'flex h-14 w-full items-center gap-3 rounded-full pl-4 text-[14px] font-medium',
                QUIET,
                HOVER
              )}
            >
              <Plus size={22} strokeWidth={1.8} /> Create new
            </button>
            <div className={cn('my-2 border-t', LINE)} />
            <button
              type='button'
              onClick={() => go('/settings')}
              className={cn(
                'flex h-14 w-full items-center gap-3 rounded-full pl-4 text-[14px] font-medium',
                QUIET,
                HOVER
              )}
            >
              <Settings size={22} strokeWidth={1.8} /> Settings
            </button>
          </>
        )}
      </div>
      <div className={cn('mt-6', wide ? 'px-[18px]' : 'px-4')}>
        <StorageBar used={used} limit={limit} />
        <p className={cn('mt-2 text-[12px] leading-4', QUIET)}>
          {bytes(used)} of {bytes(limit)} used
          <button
            type='button'
            className={cn('ml-2 hover:underline', LINK)}
            onClick={() => openApp('google', '/storage')}
          >
            Manage
          </button>
        </p>
      </div>
      {adding && (
        <LabelForm
          accountId={account.id}
          onClose={() => setAdding(false)}
          onSave={(name, color) => (addLabel(account.id, { name, color }), go(labelPath(name)))}
        />
      )}
    </nav>
  );
}
