import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { ChevronDown, SendHorizontal } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { osUi } from '../api';
import { actOn, openNotification } from './notifications';
import { usePan } from './pan';
import { calm, stage } from './stage';
import { shortAgo, useMinute } from './time';
import type { OsNotification } from '@/contracts/comms';
import type { NotificationGroup } from './notifications';

function AppBadge({ item, brand }: { item: OsNotification; brand: string }): React.JSX.Element {
  if (!item.avatarUrl) return <BrandLogo brand={brand} size={40} variant='tile' className='rounded-full!' />;
  return (
    <span className='relative shrink-0'>
      <Avatar src={item.avatarUrl} name={item.title} size={40} />
      <BrandLogo
        brand={brand}
        size={16}
        variant='tile'
        className='absolute! -right-1 -bottom-1 rounded-full! ring-2 ring-[var(--card)]'
      />
    </span>
  );
}

/** Slides sideways under the finger; past a third (or with a flick) it is gone. Delete does the same by keyboard. */
export function Dismissable({
  onDismiss,
  disabled,
  children,
  className
}: {
  onDismiss: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  const x = useMotionValue(0);
  const opacity = useTransform(x, (at) => 1 - Math.min(0.85, Math.abs(at) / (stage.width * 0.9)));
  const leave = (direction: number): void => {
    if (calm()) return onDismiss();
    animate(x, direction * stage.width, { duration: 0.18, ease: 'easeOut', onComplete: onDismiss });
  };
  const pan = usePan({
    onStart: ({ axis }) => axis === 'x',
    onMove: ({ dx }) => x.set(disabled ? dx * 0.15 : dx),
    onEnd: ({ dx, vx }, cancelled) =>
      !cancelled &&
      !disabled &&
      (Math.abs(dx) > stage.width * 0.3 || (Math.abs(vx) > 0.5 && Math.abs(dx) > 24))
        ? leave(Math.sign(dx))
        : void animate(x, 0, { type: 'spring', stiffness: 500, damping: 38 })
  });
  return (
    <motion.div
      {...pan}
      className={cn('touch-pan-y select-none', className)}
      style={{ x, opacity }}
      onKeyDown={(e) => {
        if (disabled || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
        if (e.target instanceof HTMLInputElement) return;
        e.stopPropagation();
        onDismiss();
      }}
    >
      {children}
    </motion.div>
  );
}

const SURFACE =
  'bg-[var(--card)] text-neutral-900 [--card:color-mix(in_oklab,var(--accent)_5%,#fff)] dark:text-[#e6e7f2] dark:[--card:color-mix(in_oklab,var(--accent)_14%,#0b0b14)]';
/** Round outside, nearly square where two cards of one app meet. */
const corners = (first: boolean, last: boolean): string =>
  cn('rounded-[5px]', first && 'rounded-t-[28px]', last && 'rounded-b-[28px]');

/** How many there are and whether they are open. */
function Fold({
  count,
  open,
  name,
  fresh,
  onClick
}: {
  count: number;
  open: boolean;
  name: string;
  /** Written to the player: the number stands out. */
  fresh?: boolean;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      className={cn(
        'absolute top-3.5 right-3.5 z-10 flex h-6 items-center gap-0.5 rounded-full px-1.5 text-[12px] font-medium outline-[var(--accent)] focus-visible:outline-2',
        'before:absolute before:-inset-2.5',
        fresh && count > 1 && !open
          ? 'bg-[var(--accent)] text-[var(--on-accent)]'
          : 'bg-black/7 text-neutral-900 hover:bg-black/12 dark:bg-black/35 dark:text-[#e6e7f2] dark:hover:bg-black/55'
      )}
      aria-expanded={open}
      aria-label={open ? `Collapse ${name}` : `Expand ${name}`}
      onClick={onClick}
    >
      {count > 1 && <span className='pl-1'>{count}</span>}
      <ChevronDown size={15} className={cn('transition-transform', open && 'rotate-180')} />
    </button>
  );
}

function Actions({
  item,
  onAct
}: {
  item: OsNotification;
  onAct: (item: OsNotification, action: string, text?: string) => void;
}): React.JSX.Element | null {
  const [writing, setWriting] = useState<string | null>(null);
  const [text, setText] = useState('');
  const locked = osUi.use((s) => s.locked);
  if (!item.actions?.length) return null;
  const send = (): void => {
    if (writing && text.trim()) onAct(item, writing, text.trim());
  };
  if (writing)
    return (
      <form
        className='flex items-center gap-1 pr-3 pb-3 pl-16'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <input
          autoFocus
          aria-label={`Reply to ${item.title}`}
          placeholder={`Reply to ${item.title}`}
          value={text}
          className='h-11 min-w-0 flex-1 border-b border-current/30 bg-transparent text-[16px] outline-none focus:border-[var(--accent)]'
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'Escape') setWriting(null);
          }}
        />
        <button
          aria-label='Send'
          disabled={!text.trim()}
          className='grid h-11 w-11 place-items-center rounded-full text-[var(--accent)] disabled:opacity-40'
        >
          <SendHorizontal size={20} />
        </button>
      </form>
    );
  return (
    <div className='-mt-1 flex flex-wrap gap-x-1 pr-3 pb-2 pl-[52px]'>
      {item.actions.map(({ id, label, input }) => (
        <button
          key={id}
          className='h-11 rounded-full px-3 text-[14px] font-medium text-[var(--accent)] outline-[var(--accent)] hover:bg-current/8 focus-visible:outline-2'
          onClick={() => {
            if (!input) return onAct(item, id);
            if (locked) return openNotification(item);
            setWriting(id);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

interface BodyProps {
  item: OsNotification;
  brand: string;
  name: string;
  /** Older ones of the same conversation, shown above when it is open. */
  before?: OsNotification[];
  open: boolean;
  /** Only the person and one line, for the second conversation of an app and below. */
  brief?: boolean;
  onOpen: (item: OsNotification) => void;
}

function Body({ item, brand, name, before = [], open, brief, onOpen }: BodyProps): React.JSX.Element {
  useMinute();
  const short = brief && !open;
  return (
    <button
      className='flex w-full items-start gap-3 rounded-[inherit] py-3.5 pr-14 pl-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--accent)]'
      onClick={() => onOpen(item)}
      aria-label={`${name}: ${item.title}. ${item.body}`}
      aria-keyshortcuts='Delete'
    >
      <AppBadge item={item} brand={brand} />
      <span className='min-w-0 flex-1'>
        <span
          className={cn(
            'flex items-center gap-1.5',
            short ? 'text-[14px] leading-5' : 'text-[12.5px] leading-[18px]'
          )}
        >
          <span className={cn('truncate', short && 'font-medium')}>{short ? item.title : name}</span>
          <span aria-hidden className='opacity-70'>
            •
          </span>
          <span className={cn('shrink-0 opacity-80', short && 'text-[12.5px]')}>{shortAgo(item.at)}</span>
        </span>
        {!short && <span className='block truncate text-[14px] leading-5 font-medium'>{item.title}</span>}
        {open &&
          before.map(({ id, body }) => (
            <span key={id} className='mb-1 block text-[14px] leading-5 break-words opacity-75'>
              {body}
            </span>
          ))}
        {item.body && (
          <span
            className='trim-lines text-[14px] leading-5 break-words opacity-85'
            style={{ '--lines': open ? 10 : short ? 1 : 2 } as React.CSSProperties}
          >
            {item.body}
          </span>
        )}
      </span>
      {item.imageUrl && <img src={item.imageUrl} alt='' className='h-11 w-11 rounded-lg object-cover' />}
    </button>
  );
}

/** Several of one app in few words: who and what, one line each. */
function Summary({
  items,
  brand,
  name,
  onOpen
}: {
  items: OsNotification[];
  brand: string;
  name: string;
  onOpen: () => void;
}): React.JSX.Element {
  useMinute();
  return (
    <button
      className='flex w-full items-start gap-3 rounded-[inherit] py-3.5 pr-4 pl-3.5 text-left focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--accent)]'
      onClick={onOpen}
      aria-label={`${name}: ${items.length} notifications. Press to expand`}
      aria-keyshortcuts='Delete'
    >
      <BrandLogo brand={brand} size={40} variant='tile' className='rounded-full!' />
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-1.5 pr-12 text-[12.5px] leading-[18px]'>
          <span className='truncate'>{name}</span>
          <span aria-hidden className='opacity-70'>
            •
          </span>
          <span className='shrink-0 opacity-80'>{shortAgo(items[0].at)}</span>
        </span>
        {items.slice(0, 3).map(({ id, title, body }) => (
          <span key={id} className='block truncate text-[14px] leading-[22px]'>
            <b className='font-medium'>{title}</b> <span className='opacity-80'>{body}</span>
          </span>
        ))}
      </span>
    </button>
  );
}

interface CardProps {
  group: NotificationGroup;
  onOpen: (item: OsNotification) => void;
  onDismiss: (ids: string[]) => void;
  onAct?: (item: OsNotification, action: string, text?: string) => void;
  /** The one on top shows its text and buttons without being asked. */
  first?: boolean;
  className?: string;
}

/** One card: a conversation, a single notification, or a stack of them that opens into its parts. */
function Card({
  items,
  group: { name, brand },
  onOpen,
  onDismiss,
  onAct = actOn,
  first,
  brief,
  round,
  fresh
}: CardProps & {
  items: OsNotification[];
  brief: boolean;
  round: [boolean, boolean];
  fresh: boolean;
}): React.JSX.Element {
  const [item, ...older] = items;
  // What can be stopped from anywhere shows its button from anywhere.
  const [open, setOpen] = useState(Boolean(first || item.actions?.some(({ locked }) => locked)));
  const foldable = items.length > 1 || brief || item.body.length > 80 || Boolean(item.actions?.length);
  return (
    <Dismissable
      className='relative'
      disabled={item.ongoing}
      onDismiss={() => onDismiss(items.map(({ id }) => id))}
    >
      {foldable && (
        <Fold
          count={items.length}
          open={open}
          name={brief || fresh ? item.title : name}
          fresh={fresh}
          onClick={() => setOpen(!open)}
        />
      )}
      <div className={cn(SURFACE, corners(...round))}>
        <Body
          item={item}
          brand={brand}
          name={name}
          before={older.slice(0, 4).reverse()}
          open={open}
          brief={brief}
          onOpen={onOpen}
        />
        {open && <Actions item={item} onAct={onAct} />}
      </div>
    </Dismissable>
  );
}

/** Everything one app has to say, as cards that belong together. */
export function NotificationCard({ className, ...props }: CardProps): React.JSX.Element {
  const { group, onDismiss, first } = props;
  const [open, setOpen] = useState(false);
  const { cards, name, brand } = group;
  const parts = cards.flatMap((card) => {
    const stack = card.items.length > 1 && !card.chat;
    return stack && open
      ? card.items.map((item) => ({ key: item.id, items: [item], chat: false, stack: false }))
      : [{ ...card, stack }];
  });
  return (
    <div className={cn('relative flex flex-col gap-0.5', className)}>
      {open && parts.length > cards.length && (
        <button
          className='mb-0.5 flex items-center gap-1 self-end rounded-full px-3 py-1 text-[12.5px] font-medium text-neutral-800 outline-[var(--accent)] hover:bg-black/5 focus-visible:outline-2 dark:text-neutral-200 dark:hover:bg-white/10'
          onClick={() => setOpen(false)}
        >
          Show less <ChevronDown size={14} className='rotate-180' />
        </button>
      )}
      {parts.map(({ key, items, chat, stack }, i) => {
        const round: [boolean, boolean] = [i === 0, i === parts.length - 1];
        if (stack)
          return (
            <Dismissable
              key={key}
              className='relative'
              onDismiss={() => onDismiss(items.map(({ id }) => id))}
            >
              <Fold count={items.length} open={false} name={name} onClick={() => setOpen(true)} />
              <div className={cn(SURFACE, corners(...round))}>
                <Summary items={items} brand={brand} name={name} onOpen={() => setOpen(true)} />
              </div>
            </Dismissable>
          );
        return (
          <Card
            key={key}
            {...props}
            items={items}
            round={round}
            fresh={chat}
            brief={i > 0}
            first={first && i === 0}
          />
        );
      })}
    </div>
  );
}

/** Calls back once, `ms` after mounting. */
export function useTimeout(run: () => void, ms: number | null): void {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (ms === null) return;
    const timer = setTimeout(() => latest.current(), ms);
    return () => clearTimeout(timer);
  }, [ms]);
}
