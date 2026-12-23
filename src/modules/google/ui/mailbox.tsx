import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  EllipsisVertical,
  Inbox,
  Info,
  Mail,
  MailOpen,
  MessagesSquare,
  Minus,
  OctagonAlert,
  RefreshCw,
  Square,
  SquareCheckBig,
  Tag,
  Trash2,
  Users,
  WifiOff
} from 'lucide-react';
import { isOnline, onBack, openApp, os } from '@/os/api';
import { Menu } from '@/ui/menu';
import { Spinner } from '@/ui/spinner';
import { deleteForever, star } from '../engine/actions';
import { spamTick } from '../engine/spam';
import { setPrefs, usePrefs } from '../engine/state';
import { threadsIn } from '../engine/threads';
import { bulk } from './bulk';
import { useCounts } from './nav';
import { Ask, LabelDialog, TimeDialog } from './dialogs';
import { ThreadRow } from './thread-row';
import {
  HOVER,
  IconButton,
  INK,
  LINE,
  LINK,
  MENU,
  MENU_ITEM,
  Pill,
  QUIET,
  useMailSource,
  useStable,
  VIEW_NAMES
} from './shared';
import { Silence } from './silence';
import { useStorage } from './storage';
import { clock, HOUR } from '@/kernel/clock';
import { companyIdOf } from '@/world/inname';
import { boxes as companyBoxes } from '../engine/company-mail/state';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { EmailCategory } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id } from '@/contracts/common';
import type { Box } from './shared';
import type { Thread, View } from '../engine/threads';
import type { SwipeAction } from '../engine/types';

const PAGE = 50;
const TABS: {
  category: EmailCategory;
  path: string;
  label: string;
  icon: LucideIcon;
  tint: string;
  badge: string;
}[] = [
  { category: 'primary', path: '/', label: 'Primary', icon: Inbox, tint: '', badge: '' },
  {
    category: 'promotions',
    path: '/category/promotions',
    label: 'Promotions',
    icon: Tag,
    tint: 'text-[#146c2e] dark:text-[#6dd58c]',
    badge: 'bg-[#6dd58c]'
  },
  {
    category: 'social',
    path: '/category/social',
    label: 'Social',
    icon: Users,
    tint: 'text-[#0b57d0] dark:text-[#a8c7fa]',
    badge: 'bg-[#a8c7fa]'
  },
  {
    category: 'updates',
    path: '/category/updates',
    label: 'Updates',
    icon: Info,
    tint: 'text-[#e86e00] dark:text-[#ffb47e]',
    badge: 'bg-[#fcbd00]'
  },
  {
    category: 'forums',
    path: '/category/forums',
    label: 'Forums',
    icon: MessagesSquare,
    tint: 'text-[#8430ce] dark:text-[#d0a8ff]',
    badge: 'bg-[#c494fb]'
  }
];
const EMPTY: Record<string, [string, string]> = {
  starred: [
    'No starred messages',
    'Stars let you give messages a special status to make them easier to find.'
  ],
  snoozed: [
    'You have no snoozed messages',
    'Snoozed messages come back to your inbox at the time you choose.'
  ],
  important: ['No important messages', 'Messages that matter to you are collected here.'],
  sent: ['No sent messages', 'Send one now.'],
  scheduled: ['No scheduled messages', 'Messages in Scheduled will be sent at their scheduled time.'],
  drafts: [
    'You don\u2019t have any saved drafts',
    'Saving a draft allows you to keep a message you aren\u2019t ready to send yet.'
  ],
  all: ['No mail yet', 'Everything except Spam and Trash appears here.'],
  spam: ['Hooray, no spam here', ''],
  trash: [
    'No conversations in Trash',
    'Messages that have been in Trash more than 30 days are deleted automatically.'
  ],
  label: ['There are no conversations with this label', ''],
  search: [
    'No messages matched your search',
    'Try using search options such as sender, date, size and more.'
  ],
  'all-inboxes': ['Nothing in your inboxes', '']
};

interface Props {
  view: View;
  path: string;
  account: SimAccount;
  accounts: SimAccount[];
  box: Box;
  boxes: Box[];
  wide: boolean;
  go: (path: string) => void;
  open: (thread: Thread, siblings: Id[]) => void;
  /** Content above the first row that scrolls with it (search chips). */
  above?: ReactNode;
}

export function Mailbox({
  view,
  path,
  account,
  accounts,
  box,
  boxes,
  wide,
  go,
  open,
  above
}: Props): React.JSX.Element {
  const source = useMailSource();
  const prefs = usePrefs(account.id);
  const online = os.use((s) => isOnline(s));
  // On the first evening at a company the mail is still being handed over.
  const comesIn = companyBoxes.use((s) => {
    const box = s.byId[companyIdOf(account) ?? ''];
    return !!box && !box.filled && clock.now() - box.since < HOUR;
  });
  const counts = useCounts(box);
  const storage = useStorage(account);
  const [selected, setSelected] = useState<ReadonlySet<Id>>(new Set());
  const [page, setPage] = useState(0);
  const [shown, setShown] = useState(PAGE);
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState<{ kind: 'snooze' | 'label'; threads: Thread[] } | null>(null);
  const [emptying, setEmptying] = useState(false);

  // Categories switched off in the settings stay in Primary.
  const off = (category: EmailCategory): boolean =>
    category !== 'primary' && !prefs.tabs[category as keyof typeof prefs.tabs];
  const viewKey = JSON.stringify(view);
  const tabsKey = JSON.stringify(prefs.tabs);
  const mine = box.addresses.join();
  const threads = useMemo(() => {
    const owners = view.kind === 'all-inboxes' ? boxes : box;
    const all = threadsIn(view.kind === 'inbox' ? { kind: 'inbox' } : view, owners, source, source.now);
    if (view.kind !== 'inbox' || !view.category) return all;
    return all.filter(({ category }) => (off(category) ? 'primary' : category) === view.category);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compared by content
  }, [viewKey, box.id, mine, boxes.length, source, tabsKey]);

  const pages = Math.max(1, Math.ceil(threads.length / PAGE));
  const at = Math.min(page, pages - 1);
  const visible = wide ? threads.slice(at * PAGE, (at + 1) * PAGE) : threads.slice(0, shown);
  const chosen = threads.filter(({ id }) => selected.has(id));
  const selecting = chosen.length > 0;
  const clear = (): void => setSelected(new Set());
  useEffect(() => {
    if (selecting) return onBack(() => (setSelected(new Set()), true));
  }, [selecting]);
  const ids = chosen.map(({ id }) => id);
  const run = (action: (ids: Id[]) => void) => () => {
    action(ids);
    clear();
  };

  const onSelect = useStable((thread: Thread) =>
    setSelected(
      (s) => new Set(s.has(thread.id) ? [...s].filter((id) => id !== thread.id) : [...s, thread.id])
    )
  );
  const onOpen = useStable((thread: Thread) =>
    open(
      thread,
      threads.map(({ id }) => id)
    )
  );
  const onStar = useStable((thread: Thread) => void star([thread.id], !thread.starred));
  const onAct = useStable((thread: Thread, action: SwipeAction) => {
    const one = [thread.id];
    if (action === 'archive') {
      if (view.kind === 'spam') bulk.notSpam(one);
      else if (thread.messages.some(({ folder }) => folder === 'inbox')) bulk.archive(one);
      else bulk.inbox(one);
    } else if (action === 'delete')
      (view.kind === 'trash' || view.kind === 'spam' ? bulk.forever : bulk.trash)(one);
    else if (action === 'read') bulk.read(one, thread.unread);
    else if (action === 'snooze') setDialog({ kind: 'snooze', threads: [thread] });
  });
  const refresh = (): void => {
    setRefreshing(true);
    void Promise.allSettled([
      online ? spamTick(clock.now()) : null,
      new Promise((done) => setTimeout(done, 700))
    ]).then(() => setRefreshing(false));
  };

  const bin = view.kind === 'trash' || view.kind === 'spam';
  const anyInbox = chosen.some(({ messages }) => messages.some(({ folder }) => folder === 'inbox'));
  const anyUnread = chosen.some(({ unread }) => unread);
  const allImportant = chosen.every(({ important }) => important);
  const allMuted = chosen.every(({ muted }) => muted);
  const allStarred = chosen.every(({ starred }) => starred);
  const tool = (label: string, Icon: LucideIcon, action: () => void): React.JSX.Element => (
    <IconButton label={label} onClick={action}>
      <Icon size={20} />
    </IconButton>
  );
  const more: MenuEntry[] = [
    view.kind === 'snoozed'
      ? { label: 'Unsnooze', onSelect: run(bulk.unsnooze) }
      : !bin && { label: 'Snooze', onSelect: () => setDialog({ kind: 'snooze', threads: chosen }) },
    { label: 'Label as', onSelect: () => setDialog({ kind: 'label', threads: chosen }) },
    { label: allStarred ? 'Remove star' : 'Add star', onSelect: run((list) => bulk.star(list, !allStarred)) },
    {
      label: allImportant ? 'Mark not important' : 'Mark important',
      onSelect: run((list) => bulk.important(list, !allImportant))
    },
    { label: allMuted ? 'Unmute' : 'Mute', onSelect: run((list) => bulk.mute(list, !allMuted)) },
    !bin && { label: 'Report spam', onSelect: run(bulk.spam) }
  ];
  const actions =
    view.kind === 'scheduled' ? (
      <Pill onClick={() => (bulk.unschedule(chosen), clear())}>Cancel send</Pill>
    ) : (
      <>
        {bin
          ? tool(
              view.kind === 'spam' ? 'Not spam' : 'Move to inbox',
              Inbox,
              run(view.kind === 'spam' ? bulk.notSpam : bulk.inbox)
            )
          : anyInbox
            ? tool('Archive', Archive, run(bulk.archive))
            : tool('Move to inbox', Inbox, run(bulk.inbox))}
        {wide && !bin && tool('Report spam', OctagonAlert, run(bulk.spam))}
        {tool(bin ? 'Delete forever' : 'Delete', Trash2, run(bin ? bulk.forever : bulk.trash))}
        {tool(
          anyUnread ? 'Mark as read' : 'Mark as unread',
          anyUnread ? MailOpen : Mail,
          run((list) => bulk.read(list, anyUnread))
        )}
        {wide && !bin && tool('Snooze', Clock, () => setDialog({ kind: 'snooze', threads: chosen }))}
        <Menu
          className={MENU}
          itemClassName={MENU_ITEM}
          items={[
            ...(wide
              ? []
              : [{ label: 'Select all', onSelect: () => setSelected(new Set(visible.map(({ id }) => id))) }]),
            ...more
          ]}
          trigger={
            <IconButton label='More options'>
              <EllipsisVertical size={20} />
            </IconButton>
          }
        />
      </>
    );

  const [title, text] =
    view.kind === 'inbox'
      ? view.category === 'primary'
        ? ['You\u2019re all done!', 'Nothing in Primary']
        : [`Nothing in ${VIEW_NAMES[path] ?? 'here'}`, 'Messages of this kind are sorted into this tab.']
      : (EMPTY[view.kind] ?? ['Nothing here', '']);
  const heading =
    view.kind === 'label' ? view.label : view.kind === 'search' ? 'Results' : (VIEW_NAMES[path] ?? 'Inbox');
  const outgoing = view.kind === 'sent' || view.kind === 'scheduled';
  const showInbox = !['inbox', 'all-inboxes', 'spam', 'trash', 'sent'].includes(view.kind);

  const bundles =
    !wide && view.kind === 'inbox' && view.category === 'primary'
      ? TABS.slice(1).flatMap((tab) => {
          if (off(tab.category)) return [];
          const inside = threadsIn({ kind: 'inbox', category: tab.category }, box, source, source.now).filter(
            ({ unread }) => unread
          );
          return inside.length
            ? [
                {
                  ...tab,
                  count: inside.length,
                  names: [...new Set(inside.map(({ last }) => last.from.name || last.from.email))]
                    .slice(0, 4)
                    .join(', ')
                }
              ]
            : [];
        })
      : [];

  const banners = (
    <>
      {!online && (
        <p className={cn('flex items-center gap-3 px-4 py-3 text-[14px]', QUIET)}>
          <WifiOff size={18} className='shrink-0' aria-hidden /> You&rsquo;re offline. Messages are sent when
          the connection is back.
        </p>
      )}
      {comesIn && view.kind === 'inbox' && (
        <p className={cn('px-5 pb-3 text-[14px] leading-5', QUIET)}>
          The mail of the last days is being passed on to you. It is here in a few minutes.
        </p>
      )}
      {['inbox', 'sent', 'all-inboxes'].includes(view.kind) && <Silence className='m-2' />}
      {storage.used > 0.9 * storage.limit && (
        <p className='m-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-[#f9dedc] px-4 py-3 text-[14px] leading-5 text-[#410e0b] dark:bg-[#8c1d18] dark:text-[#f9dedc]'>
          <span className='min-w-0 flex-1 basis-60'>
            {storage.used >= storage.limit
              ? 'You\u2019re out of storage space and can\u2019t send or receive emails until you free up space or get more storage.'
              : `You have used ${Math.floor((100 * storage.used) / storage.limit)}% of your storage. If you run out, you can\u2019t send or receive emails.`}
          </span>
          <button
            type='button'
            className='font-medium underline'
            onClick={() => openApp('google', '/storage')}
          >
            Get more storage
          </button>
        </p>
      )}
      {account.restriction?.kind === 'limited' && (
        <p className='m-2 rounded-xl bg-[#f9dedc] p-4 text-[14px] leading-5 text-[#410e0b] dark:bg-[#8c1d18] dark:text-[#f9dedc]'>
          <b className='font-medium'>You can&rsquo;t send mail right now.</b> {account.restriction.reason}
          {account.restriction.until &&
            ` Sending works again on ${new Date(account.restriction.until).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}.`}
        </p>
      )}
      {prefs.vacation.on && view.kind === 'inbox' && (
        <p className='m-2 flex flex-wrap items-center gap-x-4 rounded-xl bg-[#feefc3] px-4 py-2 text-[14px] text-[#3c2e00] dark:bg-[#5c4600] dark:text-[#ffe07c]'>
          <span className='min-w-0 flex-1 truncate py-1.5'>
            Your vacation responder is on: {prefs.vacation.subject || prefs.vacation.body.slice(0, 60)}
          </span>
          <button
            type='button'
            className='font-medium underline'
            onClick={() => setPrefs(account.id, { vacation: { ...prefs.vacation, on: false } })}
          >
            End now
          </button>
        </p>
      )}
      {bin && threads.length > 0 && (
        <p
          className={cn(
            'flex flex-wrap items-center justify-center gap-x-3 px-4 py-2.5 text-center text-[13px]',
            QUIET
          )}
        >
          Messages that have been in {view.kind === 'spam' ? 'Spam' : 'Trash'} more than 30 days are deleted
          automatically.
          <button type='button' className={cn('font-medium', LINK)} onClick={() => setEmptying(true)}>
            Empty {view.kind === 'spam' ? 'spam' : 'trash'} now
          </button>
        </p>
      )}
    </>
  );
  const rows = visible.map((thread) => (
    <ThreadRow
      key={thread.id}
      thread={thread}
      wide={wide}
      now={source.now}
      me={view.kind === 'all-inboxes' ? boxes.flatMap(({ addresses }) => addresses) : box.addresses}
      labels={prefs.labels}
      prefs={prefs}
      outgoing={outgoing}
      within={view.kind === 'label' ? view.label : undefined}
      showInbox={showInbox}
      selected={selected.has(thread.id)}
      selecting={selecting}
      onOpen={onOpen}
      onSelect={onSelect}
      onStar={onStar}
      onAct={onAct}
    />
  ));
  const empty = !threads.length && !bundles.length && (
    <div className='grid flex-1 place-items-center px-8 py-16 text-center'>
      <div>
        {!wide && <EmptyArt />}
        <p className={cn('text-[16px]', wide && 'text-[14px]')}>{title}</p>
        {text && <p className={cn('mx-auto mt-1.5 max-w-xs text-[14px]', QUIET)}>{text}</p>}
      </div>
    </div>
  );
  const dialogs = (
    <>
      {dialog?.kind === 'snooze' && (
        <TimeDialog
          kind='snooze'
          onClose={() => setDialog(null)}
          onPick={(until) => {
            bulk.snooze(
              dialog.threads.map(({ id }) => id),
              until
            );
            clear();
          }}
        />
      )}
      {dialog?.kind === 'label' && (
        <LabelDialog
          accountId={account.id}
          threads={dialog.threads}
          onClose={() => (setDialog(null), clear())}
        />
      )}
      {emptying && (
        <Ask
          title={`Empty ${view.kind === 'spam' ? 'Spam' : 'Trash'}?`}
          action='Empty'
          danger
          onClose={() => setEmptying(false)}
          onYes={() => {
            const list = new Set(
              threads.flatMap(({ messages, drafts }) => [...messages, ...drafts].map(({ id }) => id))
            );
            deleteForever((item) => list.has(item.id));
          }}
        >
          {threads.length === 1 ? 'This conversation' : `All ${threads.length} conversations`} will be deleted
          permanently.
        </Ask>
      )}
    </>
  );

  if (!wide)
    return (
      <>
        {selecting && (
          <div className='absolute inset-x-0 top-0 z-30 flex h-16 items-center bg-[#dbe4f0] px-1.5 dark:bg-[#1e1f20]'>
            <IconButton label='Clear selection' onClick={clear} className={INK}>
              <ArrowLeft size={22} />
            </IconButton>
            <span className='mr-auto pl-2 text-[20px]'>{chosen.length}</span>
            {actions}
          </div>
        )}
        <div
          data-list
          className='no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto pb-28'
          onScroll={(event) => {
            const { scrollTop, clientHeight, scrollHeight } = event.currentTarget;
            if (scrollTop + clientHeight > scrollHeight - 600 && shown < threads.length)
              setShown(shown + PAGE);
          }}
        >
          {above}
          <div className='flex h-11 shrink-0 items-center pr-1 pl-5'>
            <h1 className={cn('text-[14px]', QUIET)}>{heading}</h1>
            {accounts.length > 1 && view.kind === 'inbox' && (
              <span className={cn('ml-2 truncate text-[12px]', QUIET)}>{account.email}</span>
            )}
            <IconButton
              label='Refresh'
              className={cn('ml-auto', QUIET)}
              onClick={refresh}
              disabled={refreshing}
            >
              {refreshing ? <Spinner size={18} /> : <RefreshCw size={18} />}
            </IconButton>
          </div>
          {banners}
          {bundles.length > 0 && (
            <div className='mx-2 mb-2 flex shrink-0 flex-col gap-0.5'>
              {bundles.map(({ path: to, label, icon: Icon, tint, badge, count, names }) => (
                <button
                  key={to}
                  type='button'
                  onClick={() => go(to)}
                  className={cn(
                    'flex h-[68px] items-center gap-4 rounded-[4px] bg-white pr-4 pl-4 text-left first:rounded-t-[20px] last:rounded-b-[20px] dark:bg-[#1e1f20]',
                    HOVER
                  )}
                >
                  <span className='grid w-10 shrink-0 place-items-center'>
                    <Icon size={22} className={tint} strokeWidth={1.8} aria-hidden />
                  </span>
                  <span className='min-w-0 flex-1'>
                    <span className='block text-[16px] leading-6 font-medium'>{label}</span>
                    <span className='block truncate text-[14px] font-medium'>{names}</span>
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[12px] font-medium text-[#1f1f1f]',
                      badge
                    )}
                  >
                    {count} new
                  </span>
                </button>
              ))}
            </div>
          )}
          {threads.length > 0 && <div className='mx-2 flex shrink-0 flex-col gap-0.5'>{rows}</div>}
          {empty}
        </div>
        {dialogs}
      </>
    );

  const allSelected = visible.length > 0 && visible.every(({ id }) => selected.has(id));
  return (
    <div
      className='flex h-full min-h-0 flex-col'
      onKeyDown={(event) => event.key === 'Escape' && !event.defaultPrevented && clear()}
    >
      <div className='flex h-12 shrink-0 items-center px-3'>
        <IconButton
          label={selecting ? 'Clear selection' : 'Select all'}
          size={36}
          disabled={!visible.length}
          onClick={() => (selecting ? clear() : setSelected(new Set(visible.map(({ id }) => id))))}
        >
          {allSelected ? (
            <SquareCheckBig size={18} />
          ) : selecting ? (
            <span className='relative grid place-items-center'>
              <Square size={18} />
              <Minus size={12} strokeWidth={3} className='absolute' />
            </span>
          ) : (
            <Square size={18} strokeWidth={1.7} />
          )}
        </IconButton>
        <Menu
          align='start'
          className={MENU}
          itemClassName={MENU_ITEM}
          items={(
            [
              ['All', () => true],
              ['None', () => false],
              ['Read', ({ unread }) => !unread],
              ['Unread', ({ unread }) => unread],
              ['Starred', ({ starred }) => starred],
              ['Unstarred', ({ starred }) => !starred]
            ] as [string, (thread: Thread) => boolean][]
          ).map(([label, test]) => ({
            label,
            onSelect: () => setSelected(new Set(visible.filter(test).map(({ id }) => id)))
          }))}
          trigger={
            <button
              type='button'
              aria-label='Select'
              disabled={!visible.length}
              className={cn('grid h-8 w-5 place-items-center rounded disabled:opacity-40', HOVER)}
            >
              <ChevronDown size={14} />
            </button>
          }
        />
        {selecting ? (
          <div className='ml-2 flex'>{actions}</div>
        ) : (
          <>
            <IconButton label='Refresh' onClick={refresh} disabled={refreshing} className={cn('ml-2', QUIET)}>
              {refreshing ? <Spinner size={18} /> : <RefreshCw size={18} />}
            </IconButton>
            <Menu
              align='start'
              className={MENU}
              itemClassName={MENU_ITEM}
              items={[
                {
                  label: 'Mark all as read',
                  disabled: !threads.some(({ unread }) => unread),
                  onSelect: () =>
                    bulk.read(
                      threads.filter(({ unread }) => unread).map(({ id }) => id),
                      true
                    )
                }
              ]}
              trigger={
                <IconButton label='More' className={QUIET}>
                  <EllipsisVertical size={18} />
                </IconButton>
              }
            />
          </>
        )}
        {view.kind !== 'inbox' && !selecting && <h1 className='ml-3 truncate text-[16px]'>{heading}</h1>}
        {threads.length > 0 && (
          <div className={cn('ml-auto flex items-center text-[12px]', QUIET)}>
            <span className='mr-2'>
              {at * PAGE + 1}&ndash;{Math.min(threads.length, (at + 1) * PAGE)} of {threads.length}
            </span>
            <IconButton label='Newer' size={36} disabled={at === 0} onClick={() => setPage(at - 1)}>
              <ChevronLeft size={20} />
            </IconButton>
            <IconButton label='Older' size={36} disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>
              <ChevronRight size={20} />
            </IconButton>
          </div>
        )}
      </div>
      {view.kind === 'inbox' && (
        <div role='tablist' aria-label='Categories' className={cn('flex shrink-0 border-b', LINE)}>
          {TABS.filter(({ category }) => !off(category)).map(
            ({ category, path: to, label, icon: Icon, badge }) => {
              const on = view.category === category;
              const count = category === 'primary' ? 0 : (counts[category] ?? 0);
              return (
                <button
                  key={category}
                  type='button'
                  role='tab'
                  aria-selected={on}
                  onClick={() => go(to)}
                  className={cn(
                    'relative flex h-14 max-w-64 min-w-0 flex-1 items-center gap-4 px-4 text-[14px]',
                    HOVER,
                    on ? cn(LINK, 'font-medium') : QUIET
                  )}
                >
                  <Icon size={20} className='shrink-0' aria-hidden />
                  <span className='truncate'>{label}</span>
                  {count > 0 && (
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[12px] leading-4 font-medium text-[#1f1f1f]',
                        badge
                      )}
                    >
                      {count} new
                    </span>
                  )}
                  {on && <span className='absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-current' />}
                </button>
              );
            }
          )}
        </div>
      )}
      <div data-list className='thin-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto'>
        {above}
        {banners}
        {rows}
        {empty}
      </div>
      {dialogs}
    </div>
  );
}

function EmptyArt(): React.JSX.Element {
  return (
    <svg viewBox='0 0 200 140' width={200} className='mx-auto mb-6' aria-hidden>
      <ellipse cx='100' cy='124' rx='78' ry='8' className='fill-[#dbe4f0] dark:fill-[#282a2c]' />
      <circle cx='150' cy='36' r='16' fill='#fbbc04' />
      <path
        d='M42 58h116v58a8 8 0 0 1-8 8H50a8 8 0 0 1-8-8z'
        className='fill-[#a8c7fa] dark:fill-[#0842a0]'
      />
      <path d='M42 58l58 40 58-40-52-34a11 11 0 0 0-12 0z' className='fill-[#d3e3fd] dark:fill-[#0b57d0]' />
      <path d='M64 48h72v26l-36 24-36-24z' className='fill-white dark:fill-[#e3e3e3]' />
      <path d='M76 60h48M76 69h32' stroke='#c4c7c5' strokeWidth='4' strokeLinecap='round' />
      <path
        d='M42 58l46 32M158 58l-46 32'
        className='stroke-[#7cacf8] dark:stroke-[#a8c7fa]'
        strokeWidth='2'
      />
    </svg>
  );
}
