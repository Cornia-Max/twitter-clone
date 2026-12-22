import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  ArrowLeft,
  BellOff,
  Ban,
  Bookmark,
  ChevronDown,
  Clock,
  EllipsisVertical,
  Filter,
  Forward,
  Inbox,
  Mail,
  OctagonAlert,
  Reply,
  ReplyAll,
  ShieldAlert,
  Star,
  Tag,
  Trash2,
  TriangleAlert
} from 'lucide-react';
import { fullDate } from '@/ui/format';
import { isOnline, os } from '@/os/api';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { markRead, setBlocked, setLabel, star, trashMessage } from '../engine/actions';
import { mailings, unsubscribeFrom } from '../engine/alerts';
import { domainOf, sameMailbox } from '../engine/addresses';
import { cancelSend, createDraft, replyTargets } from '../engine/compose';
import { snippetOf } from '../engine/quote';
import { usePrefs } from '../engine/state';
import { threadOf } from '../engine/threads';
import { bulk } from './bulk';
import { Composer } from './composer';
import { Ask, LabelDialog, TimeDialog } from './dialogs';
import { Attachments, MailBody } from './mail-body';
import { RequestCard } from './request-card';
import {
  clockTime,
  spokenDate,
  HOVER,
  IconButton,
  INK,
  LabelChip,
  LINE,
  LINK,
  listDate,
  messageAge,
  MENU,
  MENU_ITEM,
  Pill,
  QUIET,
  SenderAvatar,
  snack,
  undoable,
  useMailSource,
  VerifiedSender
} from './shared';
import { Silence } from './silence';
import { ReplyChips } from './writing-help';
import type { ReactNode } from 'react';
import type { MenuEntry } from '@/ui/menu';
import type { Email } from '@/contracts/comms';
import type { SimAccount } from '@/contracts/identity';
import type { Id, Ms } from '@/contracts/common';
import type { ReplyKind } from '../engine/types';
import type { Box } from './shared';
import type { ComposerHandle } from './composer';

interface Props {
  id: Id;
  account: SimAccount;
  box: Box;
  wide: boolean;
  back: () => void;
  /** Neighbours in the list it was opened from. */
  position?: ReactNode;
  compose: (draftId: Id) => void;
  composeTo: (address: string) => void;
  openThread: (id: Id) => void;
  filterLike: (query: string) => void;
}

/** Junk that asks for a login or money gets the red banner. */
const looksDangerous = (item: Email): boolean =>
  /verify|password|login|log in|suspend|payment|invoice|gift card|wallet|seed phrase|bank|account/i.test(
    `${item.subject} ${item.text}`
  );

function Banner({ item, onNotSpam }: { item: Email; onNotSpam: () => void }): React.JSX.Element {
  const danger = looksDangerous(item);
  return (
    <div
      className={cn(
        'mt-3 flex gap-3 rounded-xl p-4 text-[14px] leading-5',
        danger ? 'bg-[#b3261e] text-white dark:bg-[#8c1d18]' : 'bg-[#f0f4f9] dark:bg-[#282a2c]'
      )}
    >
      {danger ? (
        <TriangleAlert size={20} className='shrink-0' aria-hidden />
      ) : (
        <OctagonAlert size={20} className='shrink-0' aria-hidden />
      )}
      <div>
        <p className='font-medium'>
          {danger ? 'This message seems dangerous' : 'Why is this message in spam?'}
        </p>
        <p className='mt-1'>
          {danger
            ? 'Similar messages were used to steal people\u2019s personal information. Avoid clicking links, downloading attachments, or replying with personal information.'
            : 'It is similar to messages that were identified as spam in the past, or its sender is blocked.'}
        </p>
        <button
          type='button'
          className={cn(
            'mt-3 h-9 rounded-full border px-4 font-medium',
            danger
              ? 'border-white/70 hover:bg-white/10'
              : 'border-current hover:bg-black/5 dark:hover:bg-white/8'
          )}
          onClick={onNotSpam}
        >
          {danger ? 'Looks safe' : 'Report as not spam'}
        </button>
      </div>
    </div>
  );
}

/** '7:11 AM' today, 'Mon, Dec 21, 6:02 PM' this year. */
const messageDate = (at: Ms, now: Ms): string =>
  new Date(at).toDateString() === new Date(now).toDateString()
    ? clockTime(at)
    : new Date(at).getFullYear() === new Date(now).getFullYear()
      ? `${new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}, ${clockTime(at)}`
      : fullDate(at);

function Details({ item }: { item: Email }): React.JSX.Element {
  const row = (label: string, value: ReactNode): React.JSX.Element => (
    <>
      <dt className={cn('text-right', QUIET)}>{label}</dt>
      <dd className='min-w-0 break-words'>{value}</dd>
    </>
  );
  const list = (people: Email['to']): string =>
    people.map(({ name, email }) => (name ? `${name} <${email}>` : email)).join(', ');
  return (
    <dl
      className={cn(
        'mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-xl border p-4 text-[13px] leading-5',
        LINE
      )}
    >
      {row('from:', list([item.from]))}
      {row('to:', list(item.to))}
      {!!item.cc?.length && row('cc:', list(item.cc))}
      {!!item.bcc?.length && row('bcc:', list(item.bcc))}
      {row('date:', fullDate(item.at))}
      {row('subject:', item.subject || '(no subject)')}
      {row('mailed-by:', domainOf(item.from.email))}
      {row('security:', 'Standard encryption (TLS)')}
      {item.provenance === 'simulated' &&
        row('origin:', 'Simulated by Claude. This organization or person did not write it.')}
    </dl>
  );
}

interface MessageProps {
  item: Email;
  me: string[];
  now: Ms;
  wide: boolean;
  open: boolean;
  single: boolean;
  toggle: () => void;
  answer: (kind: ReplyKind) => void;
  menu: MenuEntry[];
  composeTo: (address: string) => void;
  onUndoSend?: () => void;
  /** Under the text: what the mail asks for. */
  below?: ReactNode;
}

function Message({
  item,
  me,
  now,
  wide,
  open,
  single,
  toggle,
  answer,
  menu,
  composeTo,
  onUndoSend,
  below
}: MessageProps): React.JSX.Element {
  const [details, setDetails] = useState(false);
  const mailing = mailings.use((s) => Object.values(s.byId).find((m) => m.from.email === item.from.email));
  const mine = item.provenance === 'player';
  const name = mine ? 'me' : item.from.name || item.from.email;
  const audience = [...item.to, ...(item.cc ?? [])].map((a) =>
    me.some((m) => sameMailbox(m, a.email)) ? 'me' : a.name || a.email.split('@')[0]
  );
  const when = (
    <span className={cn('shrink-0 text-[12px] whitespace-nowrap', QUIET)}>
      {item.sendAt
        ? item.folder === 'scheduled'
          ? `Scheduled for ${spokenDate(item.sendAt, now)}`
          : 'Sending...'
        : wide
          ? `${messageDate(item.at, now)}${messageAge(item.at, now)}`
          : listDate(item.at, now)}
    </span>
  );
  if (!open)
    return (
      <button
        type='button'
        onClick={toggle}
        className={cn(
          'flex w-full items-center gap-4 border-t px-4 py-3 text-left first:border-0',
          LINE,
          HOVER
        )}
      >
        <SenderAvatar item={item} />
        <span className='min-w-0 flex-1'>
          <span className='flex items-center gap-2 text-[14px]'>
            <span className={cn('truncate', !item.read && 'font-bold')}>{name}</span>
            {item.provenance === 'simulated' && <SimMark provenance='simulated' />}
            <span className='ml-auto'>{when}</span>
          </span>
          <span className={cn('block truncate text-[14px]', QUIET)}>{snippetOf(item)}</span>
        </span>
      </button>
    );
  return (
    <article
      aria-label={`Message from ${name}`}
      className={cn('border-t px-4 pt-4 pb-5 first:border-0', LINE)}
    >
      <header className='flex items-start gap-4'>
        <button
          type='button'
          className='rounded-full'
          onClick={single ? undefined : toggle}
          aria-label={single ? name : 'Collapse message'}
        >
          <SenderAvatar item={item} />
        </button>
        <div className='min-w-0 flex-1'>
          <div className='flex min-h-6 items-center gap-2'>
            <span className='flex min-w-0 items-center text-[16px] font-medium @3xl:text-[14px] @3xl:font-bold'>
              <span className='truncate'>{name}</span>
              <VerifiedSender item={item} />
            </span>
            {wide && !mine && (
              <span className={cn('hidden truncate text-[12px] @5xl:inline', QUIET)}>
                &lt;{item.from.email}&gt;
              </span>
            )}
            <SimMark provenance={item.provenance} />
            {!wide && <span className='ml-auto @md:ml-0'>{when}</span>}
            {mailing && item.folder !== 'spam' && (
              <button
                type='button'
                className={cn('shrink-0 text-[12px] font-medium hover:underline', LINK)}
                onClick={() => {
                  unsubscribeFrom(mailing.id);
                  snack(`Unsubscribed from ${mailing.name}`);
                }}
              >
                Unsubscribe
              </button>
            )}
          </div>
          <button
            type='button'
            aria-expanded={details}
            onClick={() => setDetails(!details)}
            className={cn('flex max-w-full items-center gap-1 rounded text-[13px]', QUIET)}
          >
            <span className='truncate'>
              to {audience.slice(0, 4).join(', ')}
              {audience.length > 4 && ` and ${audience.length - 4} more`}
            </span>
            <ChevronDown size={15} className={cn('shrink-0 transition-transform', details && 'rotate-180')} />
          </button>
        </div>
        <div className='-mt-2 -mr-2 flex items-center'>
          {wide && <span className='mr-2'>{when}</span>}
          {wide && (
            <IconButton
              label={item.starred ? 'Starred' : 'Not starred'}
              aria-pressed={item.starred}
              onClick={() => star([item.threadId], !item.starred, item.id)}
            >
              <Star
                size={19}
                strokeWidth={1.6}
                className={item.starred ? 'fill-[#f4b400] text-[#f4b400]' : undefined}
              />
            </IconButton>
          )}
          {!item.sendAt && (
            <IconButton label='Reply' onClick={() => answer('reply')}>
              <Reply size={20} />
            </IconButton>
          )}
          <Menu
            className={MENU}
            itemClassName={MENU_ITEM}
            items={menu}
            trigger={
              <IconButton label='More options'>
                <EllipsisVertical size={20} />
              </IconButton>
            }
          />
        </div>
      </header>
      {onUndoSend && (
        <div className='mt-3 flex items-center gap-3 rounded-xl bg-[#f0f4f9] py-1.5 pr-2 pl-4 text-[14px] dark:bg-[#282a2c]'>
          <Clock size={18} aria-hidden />
          <span className='flex-1'>
            {item.folder === 'scheduled'
              ? `Send scheduled for ${spokenDate(item.sendAt!, now)}`
              : 'Queued. It will be sent when you\u2019re back online.'}
          </span>
          <Pill onClick={onUndoSend}>Cancel send</Pill>
        </div>
      )}
      {details && <Details item={item} />}
      <div className='mt-4 @3xl:pl-14'>
        <MailBody item={item} compose={composeTo} />
        <Attachments files={item.attachments ?? []} />
        {below}
      </div>
    </article>
  );
}

export function ThreadView({
  id,
  account,
  box,
  wide,
  back,
  position,
  compose,
  composeTo,
  openThread,
  filterLike
}: Props): React.JSX.Element {
  const { items, muted, now } = useMailSource();
  const prefs = usePrefs(account.id);
  const online = os.use((s) => isOnline(s));
  const thread = threadOf(id, items, muted);
  const [toggled, setToggled] = useState<Record<Id, boolean>>({});
  const [showAll, setShowAll] = useState(false);
  const [dialog, setDialog] = useState<'snooze' | 'label' | null>(null);
  const [asking, setAsking] = useState<Email | null>(null);
  const [writing, setWriting] = useState<Id | null>(null);
  const composer = useRef<ComposerHandle>(null);
  const end = useRef<HTMLDivElement>(null);
  // Read when opened; the first unread stays expanded while the conversation is on screen.
  const [wasUnread] = useState(() => new Set(thread?.messages.filter(({ read }) => !read).map((m) => m.id)));
  const unread = !!thread?.unread;
  useEffect(() => {
    if (unread) markRead([id], true);
  }, [id, unread]);

  if (!thread)
    return (
      <div className={cn('flex h-full flex-col bg-white dark:bg-[#131314]', INK)}>
        <div className='p-2'>
          <IconButton label='Back' onClick={back}>
            <ArrowLeft size={22} />
          </IconButton>
        </div>
        <div className='grid flex-1 place-items-center p-8 text-center'>
          <div>
            <p className='text-[18px]'>This conversation is gone</p>
            <p className={cn('mt-1 text-[14px]', QUIET)}>It was deleted, or belongs to another account.</p>
          </div>
        </div>
      </div>
    );

  const { messages, drafts } = thread;
  const lastId = messages.at(-1)?.id;
  const isOpen = (item: Email): boolean => toggled[item.id] ?? (item.id === lastId || wasUnread.has(item.id));
  const folder = messages.at(-1)?.folder ?? 'drafts';
  const inInbox = messages.some((m) => m.folder === 'inbox');
  const gone = folder === 'trash' || folder === 'spam';
  const then = (run: () => void) => () => {
    run();
    back();
  };
  const ids = [id];

  const write = (draftId: Id): void => {
    if (!wide) return compose(draftId);
    if (writing && writing !== draftId) composer.current?.leave();
    setWriting(draftId);
    setTimeout(() => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }), 60);
  };
  const answer = (item: Email, kind: ReplyKind): void => {
    const existing = drafts.find(({ draftOf }) => draftOf?.mailId === item.id && draftOf.kind === kind);
    const draft = existing ?? createDraft({ answers: { mailId: item.id, kind } }, account);
    if (draft) write(draft.id);
  };
  const last = messages.at(-1);
  const everyone = last ? replyTargets(last, 'replyAll', box.addresses) : null;
  const manyPeople = !!everyone && everyone.to.length + everyone.cc.length > 1;
  const main: ReplyKind = manyPeople && prefs.replyAll ? 'replyAll' : 'reply';

  const menuFor = (item: Email): MenuEntry[] => {
    const mine = item.provenance === 'player';
    const blocked = prefs.blocked.includes(item.from.email.toLowerCase());
    const people = replyTargets(item, 'replyAll', box.addresses);
    return [
      !item.sendAt && { label: 'Reply', icon: <Reply size={18} />, onSelect: () => answer(item, 'reply') },
      !item.sendAt &&
        people.to.length + people.cc.length > 1 && {
          label: 'Reply all',
          icon: <ReplyAll size={18} />,
          onSelect: () => answer(item, 'replyAll')
        },
      !item.sendAt && {
        label: 'Forward',
        icon: <Forward size={18} />,
        onSelect: () => answer(item, 'forward')
      },
      !item.sendAt && 'divider',
      !mine && {
        label: 'Filter messages like this',
        icon: <Filter size={18} />,
        onSelect: () => filterLike(`from:(${item.from.email})`)
      },
      !item.sendAt && {
        label: 'Delete this message',
        icon: <Trash2 size={18} />,
        onSelect: () => undoable('Message moved to Trash', trashMessage(item.id))
      },
      !mine && {
        label: blocked
          ? `Unblock ${item.from.name || item.from.email}`
          : `Block ${item.from.name || item.from.email}`,
        icon: <Ban size={18} />,
        onSelect: () =>
          blocked
            ? (setBlocked(account.id, item.from.email, false), snack('Sender unblocked'))
            : setAsking(item)
      },
      !mine &&
        item.folder !== 'spam' && {
          label: 'Report spam',
          icon: <ShieldAlert size={18} />,
          onSelect: then(() => bulk.spam(ids))
        }
    ];
  };

  const hidden =
    !showAll && messages.length > 4
      ? messages.slice(1, -2).filter((m) => !wasUnread.has(m.id) && !toggled[m.id])
      : [];
  const more: MenuEntry[] = [
    !wide && {
      label: 'Move to inbox',
      icon: <Inbox size={18} />,
      disabled: inInbox || !messages.length,
      onSelect: then(() => (folder === 'spam' ? bulk.notSpam(ids) : bulk.inbox(ids)))
    },
    !gone && {
      label: thread.snoozedUntil && thread.snoozedUntil > now ? 'Unsnooze' : 'Snooze',
      icon: <Clock size={18} />,
      onSelect: () =>
        thread.snoozedUntil && thread.snoozedUntil > now
          ? then(() => bulk.unsnooze(ids))()
          : setDialog('snooze')
    },
    { label: 'Label as', icon: <Tag size={18} />, onSelect: () => setDialog('label') },
    {
      label: thread.important ? 'Mark not important' : 'Mark important',
      icon: <Bookmark size={18} className='-rotate-90' />,
      onSelect: () => bulk.important(ids, !thread.important)
    },
    {
      label: thread.muted ? 'Unmute' : 'Mute',
      icon: <BellOff size={18} />,
      onSelect: () => (thread.muted ? bulk.mute(ids, false) : then(() => bulk.mute(ids, true))())
    },
    !gone &&
      messages.some(({ provenance }) => provenance !== 'player') && {
        label: 'Report spam',
        icon: <OctagonAlert size={18} />,
        onSelect: then(() => bulk.spam(ids))
      },
    gone && {
      label: 'Delete forever',
      icon: <Trash2 size={18} />,
      danger: true,
      onSelect: then(() => bulk.forever(ids))
    }
  ];

  const answers = last && !last.sendAt && !gone && (
    <div className='flex shrink-0 gap-2.5 px-4 py-2.5 @3xl:pt-2 @3xl:pb-0 @3xl:pl-[72px]'>
      {(
        [
          ['reply', 'Reply', Reply],
          ...(manyPeople ? [['replyAll', 'Reply all', ReplyAll]] : []),
          ['forward', 'Forward', Forward]
        ] as [ReplyKind, string, typeof Reply][]
      )
        .sort(([a], [b]) => Number(b === main) - Number(a === main))
        .map(([kind, label, Icon]) => (
          <button
            key={kind}
            type='button'
            onClick={() => answer(last, kind)}
            className={cn(
              'flex h-12 flex-1 items-center justify-center gap-2 rounded-full text-[14px] font-medium @3xl:h-10 @3xl:flex-none @3xl:border @3xl:border-[#747775] @3xl:bg-transparent! @3xl:px-6 @3xl:dark:border-[#8e918f]',
              'bg-[#e9eef6] dark:bg-[#282a2c]',
              HOVER
            )}
          >
            <Icon size={18} aria-hidden />
            <span className='whitespace-nowrap'>{label}</span>
          </button>
        ))}
    </div>
  );

  return (
    <div
      className={cn('flex h-full min-h-0 flex-col bg-white dark:bg-[#131314]', INK)}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable=true],[role=dialog]')
        )
          return;
        if (event.metaKey || event.ctrlKey || event.altKey || !last) return;
        const run: Record<string, () => void> = {
          r: () => answer(last, 'reply'),
          a: () => answer(last, 'replyAll'),
          f: () => answer(last, 'forward'),
          u: back,
          e: then(() => bulk.archive(ids)),
          '#': then(() => bulk.trash(ids))
        };
        if (!run[event.key]) return;
        event.preventDefault();
        event.stopPropagation();
        run[event.key]();
      }}
    >
      <div className={cn('flex h-14 shrink-0 items-center px-1.5 @3xl:h-12 @3xl:px-3')}>
        <IconButton label='Back' onClick={back} className={cn('mr-auto @3xl:mr-3', INK)}>
          <ArrowLeft size={22} />
        </IconButton>
        {folder === 'spam' ? (
          <Pill onClick={then(() => bulk.notSpam(ids))}>Not spam</Pill>
        ) : folder === 'trash' ? (
          <IconButton label='Move to inbox' onClick={then(() => bulk.inbox(ids))}>
            <Inbox size={21} />
          </IconButton>
        ) : (
          inInbox && (
            <IconButton label='Archive' onClick={then(() => bulk.archive(ids))}>
              <Archive size={21} />
            </IconButton>
          )
        )}
        {wide && !inInbox && !gone && messages.length > 0 && (
          <IconButton label='Move to inbox' onClick={then(() => bulk.inbox(ids))}>
            <Inbox size={20} />
          </IconButton>
        )}
        {wide && !gone && messages.some(({ provenance }) => provenance !== 'player') && (
          <IconButton label='Report spam' onClick={then(() => bulk.spam(ids))}>
            <OctagonAlert size={20} />
          </IconButton>
        )}
        {folder !== 'trash' && (
          <IconButton label='Delete' onClick={then(() => bulk.trash(ids))}>
            <Trash2 size={21} />
          </IconButton>
        )}
        <IconButton label='Mark as unread' onClick={then(() => bulk.read(ids, false))}>
          <Mail size={21} />
        </IconButton>
        {wide && !gone && (
          <IconButton label='Snooze' onClick={() => setDialog('snooze')}>
            <Clock size={20} />
          </IconButton>
        )}
        {wide && (
          <IconButton label='Labels' onClick={() => setDialog('label')}>
            <Tag size={20} />
          </IconButton>
        )}
        <Menu
          className={MENU}
          itemClassName={MENU_ITEM}
          items={more}
          trigger={
            <IconButton label='More options' className={INK}>
              <EllipsisVertical size={21} />
            </IconButton>
          }
        />
        {wide && <div className='ml-auto'>{position}</div>}
      </div>

      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto pb-6'>
        <div className='flex items-start gap-2 pt-2 pr-1.5 pl-4 @3xl:pr-6 @3xl:pl-[72px]'>
          <h1 className='min-w-0 flex-1 text-[22px] leading-7 font-normal break-words @3xl:text-[22px]'>
            <span className='mr-2'>{thread.subject || '(no subject)'}</span>
            <span className='inline-flex flex-wrap gap-1.5 align-middle'>
              {inInbox && <LabelChip name='Inbox' />}
              {thread.muted && <LabelChip name='Muted' />}
              {thread.labels.map((name) => (
                <LabelChip
                  key={name}
                  name={name}
                  colour={prefs.labels.find((l) => l.name === name)?.color}
                  onRemove={() => undoable(`Removed from \u201c${name}\u201d`, setLabel(ids, name, false))}
                />
              ))}
            </span>
          </h1>
          <IconButton
            label={thread.starred ? 'Starred' : 'Not starred'}
            aria-pressed={thread.starred}
            onClick={() => star(ids, !thread.starred)}
            className={cn('-mt-1.5 @3xl:hidden', QUIET)}
          >
            <Star
              size={21}
              strokeWidth={1.6}
              className={thread.starred ? 'fill-[#f4b400] text-[#f4b400]' : undefined}
            />
          </IconButton>
        </div>
        {folder === 'spam' && last && (
          <div className='px-4 @3xl:pl-[72px]'>
            <Banner item={last} onNotSpam={then(() => bulk.notSpam(ids))} />
          </div>
        )}
        <div className='mt-2'>
          {messages.map((item, i) => {
            if (hidden.includes(item))
              return item === hidden[0] ? (
                <button
                  key={item.id}
                  type='button'
                  onClick={() => setShowAll(true)}
                  aria-label={`Show ${hidden.length} older messages`}
                  className={cn('relative flex h-10 w-full items-center border-t pl-[17px]', LINE, HOVER)}
                >
                  <span
                    className={cn(
                      'z-10 grid h-9 w-9 place-items-center rounded-full border bg-white text-[13px] dark:bg-[#131314]',
                      LINE,
                      QUIET
                    )}
                  >
                    {hidden.length}
                  </span>
                </button>
              ) : null;
            return (
              <Message
                key={item.id}
                item={item}
                me={box.addresses}
                now={now}
                wide={wide}
                open={isOpen(item)}
                single={messages.length === 1 || i === messages.length - 1}
                toggle={() => setToggled((t) => ({ ...t, [item.id]: !isOpen(item) }))}
                answer={(kind) => answer(item, kind)}
                menu={menuFor(item)}
                composeTo={composeTo}
                below={
                  item.id === lastId && !gone && !item.sendAt ? (
                    <RequestCard key={item.id} item={item} account={account} open={write} />
                  ) : undefined
                }
                onUndoSend={
                  item.sendAt && (item.folder === 'scheduled' || !online)
                    ? () => {
                        if (!cancelSend(item.id)) return snack('Your message has already been sent.');
                        snack('Send canceled. The message is in Drafts.');
                        if (messages.length === 1) back();
                      }
                    : undefined
                }
              />
            );
          })}
          {drafts
            .filter((draft) => draft.id !== writing)
            .map((draft) => (
              <button
                key={draft.id}
                type='button'
                onClick={() => (wide && draft.draftOf ? setWriting(draft.id) : compose(draft.id))}
                className={cn('flex w-full items-center gap-4 border-t px-4 py-3 text-left', LINE, HOVER)}
              >
                <SenderAvatar item={draft} />
                <span className='min-w-0 flex-1'>
                  <span className='block text-[14px] text-[#b3261e] dark:text-[#f2b8b5]'>Draft</span>
                  <span className={cn('block truncate text-[14px]', QUIET)}>
                    {draft.text.trim() || 'Empty reply'}
                  </span>
                </span>
                <span className={cn('text-[12px]', QUIET)}>{listDate(draft.at, now)}</span>
              </button>
            ))}
        </div>

        {last?.provenance === 'player' && (
          <Silence about={messages.map((m) => m.id)} className='mx-4 mt-3 @3xl:mr-6 @3xl:ml-[72px]' />
        )}
        {writing ? (
          <div className='flex gap-4 px-4 pt-3 @3xl:pr-6'>
            <SenderAvatar address={{ name: account.displayName, email: account.email ?? '' }} />
            <div className='min-w-0 flex-1 rounded-2xl border border-[#e1e3e1] bg-white shadow-[0_1px_3px_rgb(0_0_0/0.3),0_4px_8px_3px_rgb(0_0_0/0.1)] dark:border-[#37393b] dark:bg-[#1e1f20]'>
              <Composer
                key={writing}
                ref={composer}
                variant='inline'
                draftId={writing}
                onClose={() => setWriting(null)}
                reopen={setWriting}
                view={openThread}
              />
            </div>
          </div>
        ) : (
          <>
            {last && !last.sendAt && !gone && (
              <ReplyChips key={last.id} threadId={id} mailId={last.id} account={account} open={write} />
            )}
            {wide && answers}
          </>
        )}
        <div ref={end} />
      </div>
      {!wide && answers}

      {dialog === 'snooze' && (
        <TimeDialog
          kind='snooze'
          onClose={() => setDialog(null)}
          onPick={(until) => then(() => bulk.snooze(ids, until))()}
        />
      )}
      {dialog === 'label' && (
        <LabelDialog accountId={account.id} threads={[thread]} onClose={() => setDialog(null)} />
      )}
      {asking && (
        <Ask
          title={`Block ${asking.from.name || asking.from.email}?`}
          action='Block'
          onClose={() => setAsking(null)}
          onYes={() => {
            setBlocked(account.id, asking.from.email, true);
            snack(`Messages from ${asking.from.email} go to Spam from now on.`, [
              { label: 'Undo', run: () => setBlocked(account.id, asking.from.email, false) }
            ]);
          }}
        >
          Future messages from {asking.from.email} will be marked as spam.
        </Ask>
      )}
    </div>
  );
}
