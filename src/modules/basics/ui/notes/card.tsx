import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { os } from '@/os/api';
import { useLongPress } from '@/ui/gestures';
import { Media } from '@/ui/media';
import { useSyncExternalStore } from 'react';
import { clockText, dayAt, dayText, addDays, deviceZone } from '../../engine/time';
import { Icon } from '../kit';
import { paperStyle, Scene } from './paper';
import type { Note } from '../../engine/notes/notes';

const system = (): MediaQueryList => matchMedia('(prefers-color-scheme: dark)');
/** Colours of paper are inline, so the theme has to be known here. */
export function useDark(): boolean {
  const theme = os.use((s) => s.theme);
  const night = useSyncExternalStore(
    (listener) => {
      const query = system();
      query.addEventListener('change', listener);
      return () => query.removeEventListener('change', listener);
    },
    () => system().matches,
    () => false
  );
  return theme === 'dark' || (theme !== 'light' && night);
}

/** 'Today, 6:00 PM', 'Oct 9, 8:00 AM' */
export function whenText(at: number): string {
  const zone = deviceZone();
  const day = dayAt(at, zone);
  const today = dayAt(clock.now(), zone);
  const name =
    day === today
      ? 'Today'
      : day === addDays(today, 1)
        ? 'Tomorrow'
        : day === addDays(today, -1)
          ? 'Yesterday'
          : dayText(day, {
              month: 'short',
              day: 'numeric',
              ...(Math.abs(at - clock.now()) > 300 * DAY && { year: 'numeric' })
            });
  return `${name}, ${clockText(at, zone)}`;
}

export function Tags({
  note,
  onRemind,
  onLabel
}: {
  note: Note;
  onRemind?: () => void;
  onLabel?: () => void;
}): React.JSX.Element | null {
  if (!note.labels.length && note.remindAt === undefined) return null;
  const chip = 'flex h-7 max-w-full items-center gap-1.5 rounded-lg bg-black/8 px-2 text-xs dark:bg-white/12';
  const Tag = onRemind ? 'button' : 'span';
  return (
    <span className='flex flex-wrap gap-1.5'>
      {note.remindAt !== undefined && (
        <Tag
          type={onRemind ? 'button' : undefined}
          onClick={onRemind}
          className={cn(chip, note.remindDone && 'line-through opacity-70')}
        >
          <Icon name={note.remindDone ? 'check' : 'alarm'} size={15} /> {whenText(note.remindAt)}
        </Tag>
      )}
      {note.labels.slice(0, onLabel ? undefined : 3).map((label) => (
        <Tag
          key={label}
          type={onRemind ? 'button' : undefined}
          onClick={onLabel}
          className={cn(chip, 'min-w-0')}
        >
          <span className='truncate'>{label}</span>
        </Tag>
      ))}
      {!onLabel && note.labels.length > 3 && <span className={chip}>+{note.labels.length - 3}</span>}
    </span>
  );
}

export function Card({
  note,
  chosen,
  onOpen,
  onHold
}: {
  note: Note;
  chosen: boolean;
  onOpen: () => void;
  onHold: () => void;
}): React.JSX.Element {
  const dark = useDark();
  const hold = useLongPress(onHold);
  const items = note.items ?? [];
  const waiting = items.filter(({ done }) => !done);
  const checked = items.length - waiting.length;
  const plain = note.color === 'Default' && !note.background;
  const short = !note.title && !note.items && note.text.length < 60 && !note.images.length;
  return (
    <article
      {...hold}
      data-note={note.id}
      role='button'
      tabIndex={0}
      aria-pressed={chosen}
      aria-label={note.title || note.text.slice(0, 60) || 'Note'}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter') onOpen();
        if (event.key === ' ') {
          event.preventDefault();
          onHold();
        }
      }}
      className={cn(
        'relative cursor-default overflow-hidden rounded-xl border transition-shadow outline-none select-none hover:shadow-[0_1px_2px_rgb(60_64_67/0.3),0_1px_3px_1px_rgb(60_64_67/0.15)] focus-visible:ring-2 focus-visible:ring-(--primary)',
        plain ? 'border-(--line) bg-(--surface) dark:bg-(--page)' : 'border-transparent',
        chosen && 'border-transparent ring-[3px] ring-(--primary)'
      )}
      style={paperStyle(note, dark)}
    >
      <Scene name={note.background} dark={dark} small />
      <div className='relative'>
        {note.images.slice(0, 3).map((image) => (
          <Media key={image.id} item={image} className='block h-auto max-h-80 w-full object-cover' />
        ))}
        {(note.title ||
          note.text ||
          items.length > 0 ||
          note.labels.length > 0 ||
          note.remindAt !== undefined) && (
          <div className='space-y-2 px-4 py-4'>
            {note.title && (
              <h3 className='text-base leading-[22px] font-medium [overflow-wrap:anywhere]'>{note.title}</h3>
            )}
            {note.items ? (
              <div className='space-y-1.5 text-sm leading-5'>
                {waiting.slice(0, 8).map((item) => (
                  <p key={item.id} className={cn('flex gap-2.5', item.indent && 'pl-5')}>
                    <Icon name='check_box_outline_blank' size={16} className='mt-0.5 opacity-70' />
                    <span className='line-clamp-2 [overflow-wrap:anywhere]'>{item.text}</span>
                  </p>
                ))}
                {waiting.length > 8 && <p className='pl-6.5'>…</p>}
                {checked > 0 && (
                  <p className='text-[13px] opacity-70'>
                    + {checked} checked {checked === 1 ? 'item' : 'items'}
                  </p>
                )}
              </div>
            ) : (
              note.text && (
                <p
                  className={cn(
                    'line-clamp-12 whitespace-pre-wrap opacity-90 [overflow-wrap:anywhere]',
                    short ? 'text-lg leading-6' : 'text-sm leading-5'
                  )}
                >
                  {note.text}
                </p>
              )
            )}
            <Tags note={note} />
          </div>
        )}
        {!note.title && !note.text && !items.length && !note.images.length && (
          <p className='px-4 py-4 text-sm opacity-60'>Empty note</p>
        )}
      </div>
    </article>
  );
}
