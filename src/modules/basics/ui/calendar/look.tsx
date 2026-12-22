import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { calendar } from '../../engine/calendar/calendar';
import { addDays, clockText, dayAt, dayText, deviceZone, minutesAt } from '../../engine/time';
import { Icon } from '../kit';
import type { Occurrence } from '../../engine/calendar/calendar';
import type { Day } from '../../engine/time';
import type { CSSProperties, PointerEvent, ReactNode } from 'react';
import type { IconName } from '../kit';

export const CAL =
  '[--page:#E9EEF6]! [--grid:#FFFFFF]! [--rule:#DDE3EA]! dark:[--page:#1B1B1B]! dark:[--grid:#131314]! dark:[--rule:#333537]!';

export const today = (): Day => dayAt(clock.now(), deviceZone());
export const timeText = (at: number, zone = deviceZone()): string =>
  clockText(at, zone, { short: true, hour24: calendar.get().hour24 });

/** '10 – 11:30 AM', '11 AM – 1 PM' */
export function rangeText(from: number, to: number, zone = deviceZone()): string {
  if (from === to) return timeText(from, zone);
  const [a, b] = [timeText(from, zone), timeText(to, zone)];
  return a.slice(-3) === b.slice(-3) && / [AP]M$/.test(a) ? `${a.slice(0, -3)} – ${b}` : `${a} – ${b}`;
}

const yearOf = (day: Day): object => (day.slice(0, 4) === today().slice(0, 4) ? {} : { year: 'numeric' });
/** 'Today', 'Tomorrow', 'Wednesday, January 22' */
export function longDay(day: Day, relative = false): string {
  const now = today();
  if (relative && day === now) return 'Today';
  if (relative && day === addDays(now, 1)) return 'Tomorrow';
  return dayText(day, { weekday: 'long', month: 'long', day: 'numeric', ...yearOf(day) });
}
export const shortDay = (day: Day): string =>
  dayText(day, { weekday: 'short', month: 'short', day: 'numeric', ...yearOf(day) });

/** 'Wednesday, January 22 · 5 – 6 PM' */
export function whenText(o: Occurrence, zone = deviceZone()): string {
  if (o.allDay) return o.day === o.lastDay ? longDay(o.day) : `${shortDay(o.day)} – ${shortDay(o.lastDay)}`;
  const [from, to] = [dayAt(o.startsAt, zone), dayAt(o.endsAt, zone)];
  return from === to
    ? `${longDay(from)} · ${rangeText(o.startsAt, o.endsAt, zone)}`
    : `${shortDay(from)}, ${timeText(o.startsAt, zone)} – ${shortDay(to)}, ${timeText(o.endsAt, zone)}`;
}

/** 'Day 1/2' for events over several days. */
export function partText(o: Occurrence, day: Day): string {
  if (o.day === o.lastDay) return '';
  let count = 1;
  let at = 1;
  for (let d = o.day; d < o.lastDay; d = addDays(d, 1)) {
    count++;
    if (d < day) at++;
  }
  return ` (Day ${at}/${count})`;
}

const PALE = ['#F6BF26', '#E4C441', '#C0CA33'];
/** Filled, or only outlined while an invitation is not answered; softer with dark text at night. */
export function blockLook(o: Pick<Occurrence, 'color' | 'event'>): {
  className: string;
  style: CSSProperties;
} {
  const { response } = o.event;
  const hollow = response === 'pending' || response === 'no';
  return {
    style: { '--c': o.color } as CSSProperties,
    className: hollow
      ? cn(
          'border border-(--c) bg-(--grid) text-[color-mix(in_srgb,var(--c)_70%,black)] dark:border-[color-mix(in_srgb,var(--c)_72%,#dcdcdc)] dark:text-[color-mix(in_srgb,var(--c)_60%,white)]',
          response === 'no' && 'line-through'
        )
      : cn(
          'bg-(--c) dark:bg-[color-mix(in_srgb,var(--c)_72%,#cfcfcf)] dark:text-[#1F1F1F]',
          PALE.includes(o.color) ? 'text-[#1F1F1F]' : 'text-white',
          response === 'maybe' &&
            'bg-[repeating-linear-gradient(-45deg,transparent_0_6px,rgb(255_255_255/0.22)_6px_12px)]'
        )
  };
}

export const Tick = ({ done, size = 14 }: { done?: boolean; size?: number }): React.JSX.Element => (
  <Icon
    name={done ? 'check_circle' : 'task_alt'}
    size={size}
    className='mr-1 -mt-0.5 inline-block align-middle'
  />
);

/** One line: all-day strip and month view. */
export function Bar({
  o,
  onOpen,
  className,
  style,
  small,
  children,
  onPointerDown
}: {
  o: Occurrence;
  onOpen: (at: Element) => void;
  className?: string;
  style?: CSSProperties;
  small?: boolean;
  children?: ReactNode;
  onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
}): React.JSX.Element {
  const look = blockLook(o);
  return (
    <button
      type='button'
      data-event={o.key}
      onPointerDown={onPointerDown}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(event.currentTarget);
      }}
      className={cn(
        'overflow-hidden text-left font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-(--primary)',
        small ? 'rounded-[3px] px-1 text-[10px] leading-4' : 'rounded-md px-2 text-xs leading-[22px]',
        look.className,
        o.done && 'line-through opacity-70',
        className
      )}
      style={{ ...look.style, ...style }}
    >
      {o.kind === 'task' && <Tick done={o.done} size={small ? 11 : 14} />}
      {children ?? o.title}
    </button>
  );
}

const SCENES: [RegExp, IconName, string][] = [
  [/\b(flight|fly to|flying|airport)\b/i, 'airplanemode_active', '#9CC5EE'],
  [/\b(dinner|lunch|brunch|restaurant|breakfast)\b/i, 'restaurant', '#A78BB8'],
  [/\b(coffee|café|cafe|espresso)\b/i, 'local_cafe', '#C49A6C'],
  [
    /\b(gym|workout|run|running|yoga|pilates|climbing|tennis|soccer|basketball)\b/i,
    'fitness_center',
    '#E59866'
  ],
  [/\b(drinks|cocktails?|happy hour|bar|beers?)\b/i, 'local_bar', '#D98880'],
  [/\b(party|celebration|wedding|launch day)\b/i, 'celebration', '#D988B9'],
  [/\b(doctor|dentist|checkup|vaccine|clinic)\b/i, 'medical_services', '#7FB3D5'],
  [/\b(class|lecture|exam|graduation|course)\b/i, 'school', '#85B79D'],
  [/\b(concert|gig|rehearsal|recital)\b/i, 'music_note', '#A093D8'],
  [/\b(movie|cinema|film)\b/i, 'movie', '#8E9BB3']
];
/** A picture for events that are clearly something. */
export function sceneOf(o: Occurrence): { icon: IconName; tint: string } | null {
  if (o.kind === 'birthday') return { icon: 'cake', tint: '#A9C77E' };
  if (o.kind !== 'event' || o.event.response === 'pending' || o.event.response === 'no') return null;
  const found = SCENES.find(([words]) => words.test(o.title));
  return found ? { icon: found[1], tint: found[2] } : null;
}

export const nowMinutes = (now: number): number => minutesAt(now, deviceZone());
