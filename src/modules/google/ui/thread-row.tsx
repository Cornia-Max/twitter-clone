import { memo, useState } from 'react';
import cn from 'clsx';
import {
  Archive,
  Clock,
  Inbox,
  Mail,
  MailOpen,
  Paperclip,
  Square,
  SquareCheckBig,
  Star,
  Trash2
} from 'lucide-react';
import { useLongPress, useSwipe } from '@/ui/gestures';
import { SimMark } from '@/ui/sim-mark';
import { snippetOf } from '../engine/quote';
import { participants } from '../engine/threads';
import { bulk } from './bulk';
import {
  futureDate,
  HOVER,
  IconButton,
  ImportantMark,
  LabelChip,
  LINE,
  listDate,
  QUIET,
  SenderAvatar
} from './shared';
import type { Ms } from '@/contracts/common';
import type { Thread } from '../engine/threads';
import type { Label, MailPrefs, SwipeAction } from '../engine/types';

export interface RowProps {
  thread: Thread;
  wide: boolean;
  now: Ms;
  me: string[];
  labels: Label[];
  prefs: Pick<MailPrefs, 'swipeLeft' | 'swipeRight' | 'density'>;
  /** Sent, Drafts and Scheduled show who it goes to. */
  outgoing: boolean;
  /** Label the list itself is about: not repeated in every row. */
  within?: string;
  showInbox: boolean;
  selected: boolean;
  selecting: boolean;
  onOpen: (thread: Thread) => void;
  onSelect: (thread: Thread) => void;
  onStar: (thread: Thread) => void;
  onAct: (thread: Thread, action: SwipeAction) => void;
}

const SWIPES: Record<Exclude<SwipeAction, 'none'>, { colour: string; icon: typeof Archive }> = {
  archive: { colour: '#146c2e', icon: Archive },
  delete: { colour: '#b3261e', icon: Trash2 },
  read: { colour: '#0b57d0', icon: Mail },
  snooze: { colour: '#b06000', icon: Clock }
};

function Names({ thread, me, outgoing }: Pick<RowProps, 'thread' | 'me' | 'outgoing'>): React.JSX.Element {
  const drafts = thread.drafts.length;
  if (!thread.messages.length)
    return (
      <span className='text-[#b3261e] dark:text-[#f2b8b5]'>
        Draft
        {thread.last.to.length > 0 && (
          <span className={QUIET}>
            , to {thread.last.to.map(({ name, email }) => name || email.split('@')[0]).join(', ')}
          </span>
        )}
      </span>
    );
  const all = participants(thread, me, outgoing);
  // The first and the last two, like Gmail: 'Ann .. Bob, me'
  const shown = all.length > 3 ? [all[0], null, ...all.slice(-2)] : all;
  return (
    <>
      {outgoing && 'To: '}
      {shown.map((person, i) =>
        person ? (
          <span key={person.email} className={cn(person.unread && thread.unread && 'font-bold')}>
            {i > 0 && shown[i - 1] && ', '}
            {all.length > 1 ? person.name.split(' ')[0] : person.name}
          </span>
        ) : (
          <span key='gap'> .. </span>
        )
      )}
      {drafts > 0 && <span className='font-normal text-[#b3261e] dark:text-[#f2b8b5]'>, Draft</span>}
      {thread.messages.length > 1 && (
        <span className={cn('ml-1 text-[12px] font-normal', QUIET)}>{thread.messages.length}</span>
      )}
    </>
  );
}

function RowContent(props: RowProps): React.JSX.Element {
  const {
    thread,
    wide,
    now,
    me,
    labels,
    outgoing,
    within,
    showInbox,
    selected,
    selecting,
    prefs,
    onOpen,
    onSelect,
    onStar,
    onAct
  } = props;
  const { last } = thread;
  const snippet =
    snippetOf(last) || (last.attachments?.length ? last.attachments.map(({ name }) => name).join(', ') : '');
  const subject = (thread.messages.length ? thread.subject : last.subject) || '(no subject)';
  const chips = (
    <>
      {showInbox && [...thread.messages, ...thread.drafts].some(({ folder }) => folder === 'inbox') && (
        <LabelChip name='Inbox' />
      )}
      {thread.labels
        .filter((name) => name !== within)
        .map((name) => (
          <LabelChip key={name} name={name} colour={labels.find((l) => l.name === name)?.color} />
        ))}
    </>
  );
  const when =
    thread.sendAt && last.folder === 'scheduled' ? (
      <span className='text-[#b06000] dark:text-[#fdd663]'>{futureDate(thread.sendAt, now)}</span>
    ) : thread.snoozedUntil && thread.snoozedUntil > now ? (
      <span className='text-[#b06000] dark:text-[#fdd663]'>{futureDate(thread.snoozedUntil, now)}</span>
    ) : (
      listDate(thread.at, now)
    );
  const mark = last.provenance === 'simulated' && <SimMark provenance='simulated' />;
  const starButton = (size: number): React.JSX.Element => (
    <IconButton
      label={thread.starred ? 'Starred' : 'Not starred'}
      aria-pressed={thread.starred}
      size={size}
      onClick={(event) => {
        event.stopPropagation();
        onStar(thread);
      }}
    >
      <Star
        size={20}
        strokeWidth={1.6}
        className={thread.starred ? 'fill-[#f4b400] text-[#f4b400]' : undefined}
      />
    </IconButton>
  );
  const name = `${thread.unread ? 'Unread, ' : ''}${last.from.name || last.from.email}, ${subject}`;

  if (!wide)
    return (
      <div
        role='button'
        tabIndex={0}
        aria-label={name}
        data-thread={thread.id}
        onClick={() => (selecting ? onSelect(thread) : onOpen(thread))}
        onKeyDown={(event) => event.key === 'Enter' && onOpen(thread)}
        className={cn(
          'flex cursor-pointer gap-4 py-3 pr-1 pl-4 outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px]',
          selected ? 'bg-[#c2e7ff] dark:bg-[#004a77]' : 'bg-white dark:bg-[#1e1f20]'
        )}
      >
        <button
          type='button'
          aria-label={selected ? 'Deselect' : 'Select'}
          className='mt-0.5 h-10 w-10 shrink-0 rounded-full'
          onClick={(event) => {
            event.stopPropagation();
            onSelect(thread);
          }}
        >
          <SenderAvatar
            item={
              last.provenance === 'player' && !outgoing
                ? (thread.messages.findLast((m) => m.provenance !== 'player') ?? last)
                : last
            }
            selected={selected}
          />
        </button>
        <div className={cn('min-w-0 flex-1 text-[14px] leading-5', thread.unread ? 'font-semibold' : QUIET)}>
          <div className='flex items-center gap-1.5'>
            {thread.important && <ImportantMark size={16} />}
            <span
              className={cn(
                'min-w-0 truncate text-[16px] leading-6',
                !thread.unread && 'text-[#444746] dark:text-[#c4c7c5]'
              )}
            >
              <Names thread={thread} me={me} outgoing={outgoing} />
            </span>
            {mark}
            <span className='ml-auto shrink-0 pr-3 pl-1 text-[12px]'>{when}</span>
          </div>
          <div className='flex'>
            <div className='min-w-0 flex-1'>
              <p className='truncate'>{subject}</p>
              <p className={cn('truncate font-normal', QUIET)}>{snippet || '\u00a0'}</p>
              {(thread.labels.length > 0 || showInbox || thread.attachments.length > 0) && (
                <div className='mt-1 flex flex-wrap items-center gap-1.5 empty:hidden'>
                  {chips}
                  {thread.attachments.slice(0, 1).map((file) => (
                    <span
                      key={file.id}
                      className='flex h-7 max-w-40 items-center gap-1.5 rounded-full border border-[#c4c7c5] px-2.5 text-[12px] font-normal dark:border-[#444746]'
                    >
                      <Paperclip size={13} className='shrink-0' />
                      <span className='truncate'>{file.name}</span>
                    </span>
                  ))}
                  {thread.attachments.length > 1 && (
                    <span className='text-[12px] font-normal'>+{thread.attachments.length - 1}</span>
                  )}
                </div>
              )}
            </div>
            <span className='-mt-0.5 self-start'>{starButton(40)}</span>
          </div>
        </div>
      </div>
    );

  const hoverTool = (label: string, Icon: typeof Archive, run: () => void): React.JSX.Element => (
    <IconButton
      label={label}
      size={34}
      onClick={(event) => {
        event.stopPropagation();
        run();
      }}
    >
      <Icon size={18} />
    </IconButton>
  );
  const inInbox = thread.messages.some(({ folder }) => folder === 'inbox');
  return (
    <div
      role='button'
      tabIndex={0}
      aria-label={name}
      data-thread={thread.id}
      onClick={() => onOpen(thread)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter') onOpen(thread);
        else if (event.key === 'x') onSelect(thread);
      }}
      className={cn(
        'group flex cursor-pointer items-center border-b pr-4 pl-2 text-[14px] outline-none hover:relative hover:z-10 hover:shadow-[inset_1px_0_0_#dadce0,inset_-1px_0_0_#dadce0,0_1px_2px_0_rgb(60_64_67/0.3),0_1px_3px_1px_rgb(60_64_67/0.15)] focus-visible:shadow-[inset_4px_0_0_#0b57d0] dark:hover:shadow-[inset_1px_0_0_#5f6368,inset_-1px_0_0_#5f6368]',
        LINE,
        prefs.density === 'compact' ? 'h-8' : prefs.density === 'comfortable' ? 'h-10' : 'min-h-10',
        selected
          ? 'bg-[#c2dbff] dark:bg-[#004a77]'
          : thread.unread
            ? 'bg-white dark:bg-[#1b1b1c]'
            : 'bg-[#f2f6fc] dark:bg-[#131314]'
      )}
    >
      <IconButton
        label='Select'
        aria-pressed={selected}
        size={34}
        onClick={(event) => {
          event.stopPropagation();
          onSelect(thread);
        }}
      >
        {selected ? <SquareCheckBig size={18} /> : <Square size={18} strokeWidth={1.6} />}
      </IconButton>
      {starButton(34)}
      {outgoing ? (
        <span className='w-8 shrink-0' />
      ) : (
        <IconButton
          label={thread.important ? 'Important' : 'Not important'}
          aria-pressed={thread.important}
          size={32}
          onClick={(event) => {
            event.stopPropagation();
            bulk.important([thread.id], !thread.important);
          }}
        >
          <ImportantMark size={18} off={!thread.important} />
        </IconButton>
      )}
      <span
        className={cn('flex w-40 shrink-0 items-center gap-1.5 pr-4 @5xl:w-52', thread.unread && 'font-bold')}
      >
        <span className='truncate'>
          <Names thread={thread} me={me} outgoing={outgoing} />
        </span>
        {mark}
      </span>
      <span className='min-w-0 flex-1'>
        <span
          className={cn(
            'flex min-w-0 items-center gap-1.5',
            prefs.density === 'default' && thread.attachments.length > 0 && 'pt-1.5'
          )}
        >
          {chips}
          <span className='min-w-0 truncate'>
            <span className={cn(thread.unread && 'font-bold')}>{subject}</span>
            {snippet && <span className={QUIET}> - {snippet}</span>}
          </span>
        </span>
        {prefs.density === 'default' && thread.attachments.length > 0 && (
          <span className='mt-1 mb-2 flex gap-2'>
            {thread.attachments.slice(0, 3).map((file) => (
              <span
                key={file.id}
                className='flex h-7 max-w-44 items-center gap-1.5 rounded-full border border-[#c4c7c5] bg-white px-3 text-[13px] dark:border-[#444746] dark:bg-transparent'
              >
                <Paperclip size={14} className='shrink-0' />
                <span className='truncate'>{file.name}</span>
              </span>
            ))}
            {thread.attachments.length > 3 && (
              <span className={cn('self-center text-[12px]', QUIET)}>+{thread.attachments.length - 3}</span>
            )}
          </span>
        )}
      </span>
      {prefs.density !== 'default' && thread.attachments.length > 0 && (
        <Paperclip size={16} className={cn('ml-2 shrink-0', QUIET)} aria-label='Has attachment' />
      )}
      <span
        className={cn(
          'ml-3 min-w-16 shrink-0 text-right text-[12px] group-focus-within:hidden group-hover:hidden',
          thread.unread && 'font-bold'
        )}
      >
        {when}
      </span>
      <span className='ml-3 hidden shrink-0 group-focus-within:flex group-hover:flex'>
        {inInbox
          ? hoverTool('Archive', Archive, () => onAct(thread, 'archive'))
          : !outgoing && hoverTool('Move to inbox', Inbox, () => onAct(thread, 'archive'))}
        {hoverTool('Delete', Trash2, () => onAct(thread, 'delete'))}
        {thread.messages.length > 0 &&
          hoverTool(thread.unread ? 'Mark as read' : 'Mark as unread', thread.unread ? MailOpen : Mail, () =>
            onAct(thread, 'read')
          )}
        {inInbox && hoverTool('Snooze', Clock, () => onAct(thread, 'snooze'))}
      </span>
    </div>
  );
}

/** A conversation in the list. On the phone it can be swiped either way and long-pressed to select. */
export const ThreadRow = memo(function ThreadRow(props: RowProps): React.JSX.Element {
  const { thread, wide, prefs, selecting, onSelect, onAct } = props;
  const [dx, setDx] = useState(0);
  const act = (action: SwipeAction): (() => void) | undefined =>
    action === 'none' ? undefined : () => onAct(thread, action);
  const swipe = useSwipe({
    onLeft: act(prefs.swipeLeft),
    onRight: act(prefs.swipeRight),
    onMove: (delta) => setDx(delta?.dx ?? 0),
    threshold: 110,
    disabled: wide || selecting
  });
  const press = useLongPress(() => onSelect(thread), { disabled: wide || selecting });
  if (wide) return <RowContent {...props} />;

  const action = dx < 0 ? prefs.swipeLeft : prefs.swipeRight;
  const look = action === 'none' ? null : SWIPES[action];
  const Icon = action === 'read' && !thread.unread ? Mail : action === 'read' ? MailOpen : look?.icon;
  return (
    <div className='relative shrink-0 overflow-hidden rounded-[4px] first:rounded-t-[20px] last:rounded-b-[20px]'>
      {dx !== 0 && look && Icon && (
        <div
          className={cn('absolute inset-0 flex items-center px-7 text-white', dx < 0 && 'justify-end')}
          style={{ background: look.colour }}
          aria-hidden
        >
          <Icon
            size={22}
            style={{ transform: `scale(${Math.abs(dx) > 110 ? 1.15 : 0.9})` }}
            className='transition-transform'
          />
        </div>
      )}
      <div
        style={{
          transform: dx && look ? `translateX(${dx}px)` : undefined,
          touchAction: swipe.style.touchAction
        }}
        className={cn('relative', !dx && 'transition-transform duration-200', HOVER)}
        onPointerDown={(event) => (swipe.onPointerDown(event), press.onPointerDown(event))}
        onPointerMove={(event) => (swipe.onPointerMove(event), press.onPointerMove(event))}
        onPointerUp={(event) => (swipe.onPointerUp(event), press.onPointerUp())}
        onPointerCancel={(event) => (swipe.onPointerCancel(event), press.onPointerCancel())}
        onPointerLeave={press.onPointerLeave}
        onContextMenu={press.onContextMenu}
        onClickCapture={(event) => (swipe.onClickCapture(event), press.onClickCapture(event))}
      >
        <RowContent {...props} />
      </div>
    </div>
  );
});
