import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { Avatar } from '@/ui/avatar';
import { BrandLogo } from '@/ui/brand-logo';
import { usePan } from './pan';
import { calm, stage } from './stage';
import { shortAgo, useMinute } from './time';
import type { OsNotification } from '@/contracts/comms';
import type { NotificationGroup } from './notifications';

function AppBadge({ item, brand }: { item: OsNotification; brand: string }): React.JSX.Element {
  if (!item.avatarUrl) return <BrandLogo brand={brand} size={36} variant='tile' className='rounded-full!' />;
  return (
    <span className='relative shrink-0'>
      <Avatar src={item.avatarUrl} name={item.title} size={36} />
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
  children,
  className
}: {
  onDismiss: () => void;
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
    onMove: ({ dx }) => x.set(dx),
    onEnd: ({ dx, vx }, cancelled) =>
      !cancelled && (Math.abs(dx) > stage.width * 0.3 || (Math.abs(vx) > 0.5 && Math.abs(dx) > 24))
        ? leave(Math.sign(dx))
        : void animate(x, 0, { type: 'spring', stiffness: 500, damping: 38 })
  });
  return (
    <motion.div
      {...pan}
      className={cn('touch-pan-y select-none', className)}
      style={{ x, opacity }}
      onKeyDown={(e) => {
        if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        e.stopPropagation();
        onDismiss();
      }}
    >
      {children}
    </motion.div>
  );
}

function Row({
  item,
  brand,
  name,
  more,
  lines,
  onOpen
}: {
  item: OsNotification;
  brand: string;
  name: string;
  more?: number;
  lines: number;
  onOpen: (item: OsNotification) => void;
}): React.JSX.Element {
  useMinute();
  return (
    <button
      className='flex w-full items-start gap-3 rounded-[inherit] p-4 pr-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--accent)]'
      onClick={() => onOpen(item)}
      aria-label={`${name}: ${item.title}. ${item.body}`}
      aria-keyshortcuts='Delete'
    >
      <AppBadge item={item} brand={brand} />
      <span className='min-w-0 flex-1'>
        <span className='flex items-center gap-1.5 text-[12px] opacity-70'>
          <span className='truncate'>{name}</span>
          <span aria-hidden>·</span>
          <span className='shrink-0'>{shortAgo(item.at)}</span>
          {!!more && <span className='ml-1 shrink-0 font-medium'>+{more}</span>}
        </span>
        <span className='mt-px block truncate text-[14px] leading-5 font-medium'>{item.title}</span>
        {item.body && (
          <span
            className='trim-lines text-[14px] leading-5 break-words opacity-80'
            style={{ '--lines': lines } as React.CSSProperties}
          >
            {item.body}
          </span>
        )}
      </span>
      {item.imageUrl && <img src={item.imageUrl} alt='' className='h-11 w-11 rounded-lg object-cover' />}
    </button>
  );
}

interface CardProps {
  group: NotificationGroup;
  onOpen: (item: OsNotification) => void;
  onDismiss: (ids: string[]) => void;
  className?: string;
}

/** One app's notifications. Several collapse into a stack that the chevron opens. */
export function NotificationCard({ group, onOpen, onDismiss, className }: CardProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const { items, name, brand } = group;
  const [first] = items;
  const expandable = items.length > 1 || first.body.length > 90;
  const surface =
    'rounded-[24px] bg-[var(--card)] text-neutral-900 [--card:rgb(255_255_255/.92)] dark:text-neutral-100 dark:[--card:rgb(44_46_52/.92)]';

  const chevron = expandable && (
    <button
      className='absolute top-3 right-3 z-10 grid h-6 min-w-6 place-items-center rounded-full bg-black/5 px-1 hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/20'
      aria-expanded={open}
      aria-label={open ? `Collapse ${name}` : `Expand ${name}`}
      onClick={() => setOpen(!open)}
    >
      <ChevronDown size={16} className={cn('transition-transform', open && 'rotate-180')} />
    </button>
  );

  if (open && items.length > 1)
    return (
      <div className={cn('relative flex flex-col gap-0.5', className)}>
        {chevron}
        {items.map((item, i) => (
          <Dismissable key={item.id} onDismiss={() => onDismiss([item.id])}>
            <div
              className={cn(
                surface,
                'rounded-[6px]',
                i === 0 && 'rounded-t-[24px] pr-8',
                i === items.length - 1 && 'rounded-b-[24px]'
              )}
            >
              <Row item={item} brand={brand} name={name} lines={8} onOpen={onOpen} />
            </div>
          </Dismissable>
        ))}
      </div>
    );
  return (
    <Dismissable className={cn('relative', className)} onDismiss={() => onDismiss(items.map((i) => i.id))}>
      {chevron}
      <div className={cn(surface, 'relative z-[1]', expandable && 'pr-8')}>
        <Row
          item={first}
          brand={brand}
          name={name}
          more={items.length - 1}
          lines={open ? 8 : 2}
          onOpen={onOpen}
        />
      </div>
      {items.length > 1 && (
        <div aria-hidden className={cn(surface, 'mx-3 -mt-5 h-6 rounded-t-none opacity-60')} />
      )}
    </Dismissable>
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
