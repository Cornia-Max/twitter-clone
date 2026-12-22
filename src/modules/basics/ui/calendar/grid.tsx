import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { useSwipe } from '@/ui/gestures';
import { between, calendar } from '../../engine/calendar/calendar';
import { asBars, sideBySide } from '../../engine/calendar/layout';
import {
  addDays,
  clockText,
  dayAt,
  dayText,
  daysBetween,
  deviceZone,
  minutesAt,
  minutesText,
  momentOf,
  offsetText,
  partsOfDay,
  weekNumber
} from '../../engine/time';
import { Icon, TAP } from '../kit';
import { Bar, blockLook, nowMinutes, rangeText, Tick } from './look';
import type { Occurrence } from '../../engine/calendar/calendar';
import type { Placed } from '../../engine/calendar/layout';
import type { Day } from '../../engine/time';
import type { Form } from './form';

const HOUR_H = 52;
const SNAP = 15;
const px = (minutes: number): number => (minutes / 60) * HOUR_H;

/** Where a card about it hangs from. */
export type Point = Element | { x: number; y: number };
interface Moving {
  o: Occurrence;
  mode: 'move' | 'end';
  /** Where in the event it was taken, in minutes. */
  grip: number;
  day: Day;
  start: number;
  length: number;
}

/** One to seven days beside each other, hour by hour. */
export function Grid({
  days,
  draft,
  wide,
  onOpen,
  onDraft,
  onMoved,
  onDay,
  onStep
}: {
  days: Day[];
  draft: Form | null;
  wide: boolean;
  onOpen: (o: Occurrence, point: Point) => void;
  /** An empty place was tapped or dragged over, or the new event's frame was moved. */
  onDraft: (time: { day: Day; start: number; end: number; allDay?: boolean }, point: Point) => void;
  onMoved: (o: Occurrence, day: Day, start: number, length: number) => void;
  onDay?: (day: Day) => void;
  onStep: (direction: 1 | -1) => void;
}): React.JSX.Element {
  const { hour24, secondZone, weekNumbers } = calendar.use();
  const zone = deviceZone();
  const now = useNow(MINUTE);
  const today = dayAt(now, zone);
  const scroller = useRef<HTMLDivElement>(null);
  /** The morning, or a little before now. */
  const [opening] = useState(() =>
    days.includes(today) ? Math.max(6.5 * 60, Math.min(nowMinutes(now) - 120, 13 * 60)) : 6.5 * 60
  );
  const field = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [range, setRange] = useState<{ day: Day; from: number; to: number } | null>(null);
  const [all, setAll] = useState(false);
  /** The click after a drag is not a click. */
  const dragged = useRef(false);
  const holding = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const list = between(days[0], days[days.length - 1], zone);
  const strip = list.filter((o) => o.allDay || o.endsAt - o.startsAt >= DAY);
  const timed = list.filter((o) => !strip.includes(o));
  const bars = asBars(strip, days);
  const rows = Math.max(0, ...bars.map(({ row }) => row + 1));
  const shown = all ? rows : Math.min(rows, rows > 3 ? 2 : 3);
  const gutter = secondZone && wide ? 104 : wide ? 64 : 56;

  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    box.scrollTop = px(opening);
    // A finger that carries an event must not scroll the day away.
    const still = (event: TouchEvent): void => {
      if (holding.current && event.cancelable) event.preventDefault();
    };
    box.addEventListener('touchmove', still, { passive: false });
    return () => {
      box.removeEventListener('touchmove', still);
      clearTimeout(timer.current);
    };
  }, [opening]);

  // The short form covers the lower half of a phone; the new event stays above it.
  const newAt = draft && !draft.allDay && !wide ? draft.start : null;
  useEffect(() => {
    const el = scroller.current;
    if (newAt === null || !el) return;
    const top = px(newAt) - el.scrollTop;
    if (top < 20 || top > el.clientHeight * 0.38)
      el.scrollTo({ top: Math.max(0, px(newAt) - 70), behavior: 'smooth' });
  }, [newAt]);

  const step = (direction: 1 | -1) => (): void => {
    if (!dragged.current) onStep(direction);
  };
  const swipe = useSwipe({ onLeft: step(1), onRight: step(-1), disabled: wide });

  const place = (event: { clientX: number; clientY: number }): { day: Day; minutes: number } => {
    const box = field.current?.getBoundingClientRect();
    if (!box) return { day: days[0], minutes: 0 };
    const column = Math.floor(((event.clientX - box.x) / box.width) * days.length);
    return {
      day: days[Math.max(0, Math.min(days.length - 1, column))],
      minutes: Math.max(0, Math.min(1439, ((event.clientY - box.y) / HOUR_H) * 60))
    };
  };
  const snap = (minutes: number): number => Math.round(minutes / SNAP) * SNAP;

  /** Follows the pointer until it lets go, wherever it goes. */
  const follow = (move: (event: PointerEvent) => void, end: (cancelled: boolean) => void): void => {
    const stop = (event: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      clearTimeout(timer.current);
      holding.current = false;
      end(event.type === 'pointercancel');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const take = (event: React.PointerEvent<HTMLElement>, o: Occurrence, mode: Moving['mode']): void => {
    dragged.current = false;
    if (event.button || (o.kind !== 'event' && o.kind !== 'task') || o.event.source === 'invite') return;
    const from = place(event);
    const start = minutesAt(o.startsAt, zone);
    const length = (o.endsAt - o.startsAt) / MINUTE;
    const first: Moving = {
      o,
      mode,
      grip: from.minutes - start + daysBetween(o.day, from.day) * 1440,
      day: o.day,
      start,
      length
    };
    const origin = { x: event.clientX, y: event.clientY };
    let live: Moving | null = null;
    const touch = event.pointerType !== 'mouse';
    const begin = (): void => {
      live = first;
      dragged.current = true;
      holding.current = true;
      setMoving(live);
      if (touch) navigator.vibrate?.(10);
    };
    if (touch) timer.current = setTimeout(begin, 380);
    follow(
      (move) => {
        const far = Math.hypot(move.clientX - origin.x, move.clientY - origin.y) > 5;
        if (!live) {
          if (!far) return;
          if (touch) return clearTimeout(timer.current);
          begin();
        }
        const at = place(move);
        live =
          mode === 'move'
            ? {
                ...first,
                day: at.day,
                start: Math.max(0, Math.min(1440 - SNAP, snap(at.minutes - (first.grip % 1440))))
              }
            : {
                ...first,
                length: Math.max(SNAP, snap(at.minutes + daysBetween(o.day, at.day) * 1440) - start)
              };
        setMoving(live);
      },
      (cancelled) => {
        setMoving(null);
        if (!live || cancelled) return;
        if (live.day !== o.day || live.start !== start || live.length !== length)
          onMoved(o, live.day, live.start, live.length);
      }
    );
  };

  const sweep = (event: React.PointerEvent<HTMLElement>): void => {
    if ((event.target as Element).closest('[data-event]')) return;
    dragged.current = false;
    if (event.button || event.pointerType !== 'mouse') return;
    const from = place(event);
    const start = Math.floor(from.minutes / SNAP) * SNAP;
    let last: { day: Day; from: number; to: number } | null = null;
    follow(
      (move) => {
        const { minutes } = place(move);
        if (!last && Math.abs(minutes - from.minutes) < 10) return;
        dragged.current = true;
        const to = snap(minutes);
        last = { day: from.day, from: Math.min(start, to), to: Math.max(start + SNAP, to) };
        setRange(last);
      },
      () => {
        setRange(null);
        if (last) onDraft({ day: last.day, start: last.from, end: last.to }, pointOf(last.day, last.from));
      }
    );
  };
  const pointOf = (day: Day, minutes: number): Point => {
    const box = field.current?.getBoundingClientRect();
    if (!box) return { x: 0, y: 0 };
    return { x: box.x + ((days.indexOf(day) + 1) / days.length) * box.width, y: box.y + px(minutes) };
  };
  const tap = (event: React.MouseEvent): void => {
    if (dragged.current) return void (dragged.current = false);
    const { day, minutes } = place(event);
    const start = Math.floor(minutes / 30) * 30;
    onDraft({ day, start, end: start + calendar.get().duration }, pointOf(day, start));
  };

  const columns = { gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` };
  const single = days.length === 1;
  const frame = range
    ? { day: range.day, start: range.from, end: range.to }
    : draft && !draft.allDay
      ? { day: draft.day, start: draft.start, end: draft.endDay > draft.day ? 1440 : draft.end }
      : null;
  const placedOn = (day: Day): Placed<{ o: Occurrence; start: number; end: number }>[] =>
    sideBySide(
      timed
        .filter((o) => o.day <= day && o.lastDay >= day)
        .map((o) => ({
          o,
          start: o.day < day ? 0 : minutesAt(o.startsAt, zone),
          end: o.lastDay > day ? 1440 : minutesAt(o.endsAt, zone) || (o.endsAt > o.startsAt ? 1440 : 0)
        })),
      20
    );

  return (
    <div className='flex h-full flex-col overflow-hidden'>
      <div className='relative z-20 flex shrink-0 overflow-y-scroll [scrollbar-color:transparent_transparent] [scrollbar-width:thin]'>
        <div
          className='flex shrink-0 flex-col items-center justify-end pb-1 text-[10px] text-(--sub)'
          style={{ width: gutter }}
        >
          {single && !wide ? (
            <DayHead day={days[0]} today={today} />
          ) : weekNumbers && days.length === 7 ? (
            <span className='mb-auto pt-2 text-[11px]'>W{weekNumber(days[3])}</span>
          ) : null}
          {wide && (
            <span className='mt-auto flex w-full justify-around'>
              {secondZone && <span>{offsetText(now, secondZone)}</span>}
              <span>{offsetText(now, zone)}</span>
            </span>
          )}
          {rows > 3 && (
            <button
              type='button'
              aria-label={all ? 'Show fewer all-day events' : 'Show all all-day events'}
              aria-expanded={all}
              onClick={() => setAll(!all)}
              className={cn('grid size-7 place-items-center rounded-full', TAP)}
            >
              <Icon name={all ? 'expand_less' : 'expand_more'} size={20} />
            </button>
          )}
        </div>
        <div className='min-w-0 flex-1'>
          {(!single || wide) && (
            <div className='grid' style={columns}>
              {days.map((day) => (
                <DayHead
                  key={day}
                  day={day}
                  today={today}
                  wide={wide}
                  onClick={onDay && (() => onDay(day))}
                />
              ))}
            </div>
          )}
          <div
            className='relative cursor-default'
            style={{ height: Math.max(8, shown * 24 + (rows > shown ? 24 : 0) + 8) }}
            onClick={(event) => {
              const { day } = place(event);
              onDraft({ day, start: 540, end: 600, allDay: true }, { x: event.clientX, y: event.clientY });
            }}
          >
            {bars.map(({ item, row, from, span, before, after }) =>
              row < shown ? (
                <Bar
                  key={item.key}
                  o={item}
                  onOpen={(point) => onOpen(item, point)}
                  className={cn('absolute h-[22px]', before && 'rounded-l-none!', after && 'rounded-r-none!')}
                  style={{
                    top: row * 24 + 4,
                    left: `calc(${(from / days.length) * 100}% + 1px)`,
                    width: `calc(${(span / days.length) * 100}% - 4px)`
                  }}
                >
                  {single && item.day !== item.lastDay
                    ? `${item.title} (Day ${daysBetween(item.day, days[0]) + 1}/${daysBetween(item.day, item.lastDay) + 1})`
                    : undefined}
                </Bar>
              ) : null
            )}
            {rows > shown &&
              days.map((day, i) => {
                const hidden = bars.filter(
                  (b) => b.row >= shown && b.from <= i && b.from + b.span > i
                ).length;
                return hidden ? (
                  <button
                    key={day}
                    type='button'
                    onClick={(event) => (event.stopPropagation(), setAll(true))}
                    className='absolute px-1 text-[11px] font-medium text-(--sub)'
                    style={{ top: shown * 24 + 4, left: `${(i / days.length) * 100}%` }}
                  >
                    {hidden} more
                  </button>
                ) : null;
              })}
          </div>
        </div>
      </div>
      <div
        {...swipe}
        ref={scroller}
        className='relative min-h-0 flex-1 overflow-y-scroll bg-(--grid) [scrollbar-width:thin]'
        data-hours
      >
        <div className='flex' style={{ height: 24 * HOUR_H + (newAt === null ? (wide ? 0 : 90) : 460) }}>
          <div
            className={cn('relative shrink-0 bg-(--grid) text-[11px] text-(--sub)', !wide && 'bg-(--page)')}
            style={{ width: gutter }}
            aria-hidden
          >
            {Array.from({ length: 23 }, (_, i) => (
              <span
                key={i}
                className='absolute flex w-full -translate-y-1/2 justify-around pr-1 text-center tabular-nums'
                style={{ top: px((i + 1) * 60) }}
              >
                {secondZone && wide && (
                  <span>
                    {clockText(momentOf(days[0], (i + 1) * 60, zone), secondZone, { short: true, hour24 })}
                  </span>
                )}
                <span>{minutesText((i + 1) * 60, { short: true, hour24 })}</span>
              </span>
            ))}
          </div>
          <div
            ref={field}
            className='relative min-w-0 flex-1 touch-pan-y'
            style={{
              height: 24 * HOUR_H,
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_H - 1}px, var(--rule) ${HOUR_H - 1}px ${HOUR_H}px)`
            }}
            onPointerDown={sweep}
            onClick={tap}
          >
            {days.map((day, column) => {
              const area = { left: `${(column / days.length) * 100}%`, width: `${100 / days.length}%` };
              return (
                <div
                  key={day}
                  data-day={day}
                  className={cn(
                    'absolute inset-y-0 border-l border-(--rule)',
                    !column && !wide && 'border-l-0'
                  )}
                  style={area}
                >
                  {placedOn(day).map(({ item: { o, start, end }, left, width, column: over }) => (
                    <Block
                      key={o.key}
                      o={o}
                      start={start}
                      end={end}
                      style={{
                        top: px(start),
                        left: `calc(${left * 100}% + 1px)`,
                        width: `calc(${width * 100}% - ${single ? 6 : 4}px)`,
                        zIndex: over + 1
                      }}
                      dense={days.length === 7 && !wide}
                      faded={moving?.o.key === o.key}
                      onOpen={(event) => {
                        event.stopPropagation();
                        if (dragged.current) return void (dragged.current = false);
                        onOpen(o, event.currentTarget);
                      }}
                      onTake={(event, mode) => take(event, o, mode)}
                    />
                  ))}
                  {moving?.day === day && (
                    <Block
                      o={moving.o}
                      start={moving.start}
                      end={moving.start + moving.length}
                      times={{ start: moving.start, end: moving.start + moving.length }}
                      style={{ top: px(moving.start), left: 1, right: 4, zIndex: 40 }}
                      lifted
                    />
                  )}
                  {frame?.day === day && (
                    <Frame
                      frame={frame}
                      title={draft?.title ?? ''}
                      onChange={(start, end, done) =>
                        done
                          ? onDraft({ day, start, end }, pointOf(day, start))
                          : setRange({ day, from: start, to: end })
                      }
                      onEnd={() => setRange(null)}
                      follow={follow}
                      minutesAtPoint={(event) => snap(place(event).minutes)}
                    />
                  )}
                  {day === today && (
                    <span
                      className='pointer-events-none absolute right-0 left-0 z-30 h-0.5 bg-[#B3261E] dark:bg-[#F2B8B5]'
                      style={{ top: px(nowMinutes(now)) - 1 }}
                    >
                      <span className='absolute -top-[5px] -left-1.5 size-3 rounded-full bg-inherit' />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DayHead({
  day,
  today,
  wide,
  onClick
}: {
  day: Day;
  today: Day;
  wide?: boolean;
  onClick?: () => void;
}): React.JSX.Element {
  const on = day === today;
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      aria-label={dayText(day, { weekday: 'long', month: 'long', day: 'numeric' })}
      className={cn('group flex flex-col items-center pt-1.5 outline-none', wide && 'pt-2.5')}
    >
      <span
        className={cn(
          'text-[11px] leading-4 font-medium',
          on ? 'text-(--primary)' : 'text-(--sub)',
          wide && 'uppercase'
        )}
      >
        {dayText(day, { weekday: 'short' })}
      </span>
      <span
        className={cn(
          'grid place-items-center rounded-full tabular-nums',
          wide ? 'size-11 text-[26px]' : 'size-8 text-[19px] font-medium',
          on && 'bg-(--primary) text-(--on-primary)',
          onClick &&
            'group-hover:not-[.bg-\\(--primary\\)]:bg-current/8 group-focus-visible:ring-2 group-focus-visible:ring-(--primary)'
        )}
      >
        {partsOfDay(day)[2]}
      </span>
    </Tag>
  );
}

function Block({
  o,
  start,
  end,
  times,
  style,
  faded,
  lifted,
  dense,
  onOpen,
  onTake
}: {
  o: Occurrence;
  start: number;
  end: number;
  times?: { start: number; end: number };
  style: React.CSSProperties;
  faded?: boolean;
  lifted?: boolean;
  /** Seven columns on a phone. */
  dense?: boolean;
  onOpen?: (event: React.MouseEvent) => void;
  onTake?: (event: React.PointerEvent<HTMLElement>, mode: Moving['mode']) => void;
}): React.JSX.Element {
  const look = blockLook(o);
  const height = Math.max(20, px(end - start)) - 2;
  const { hour24 } = calendar.get();
  const time = times
    ? `${minutesText(times.start, { short: true, hour24 })} – ${minutesText(times.end % 1440, { short: true, hour24 })}`
    : rangeText(o.startsAt, o.endsAt);
  const line = height < 38;
  return (
    <button
      type='button'
      data-event={o.key}
      aria-label={`${o.title}, ${time}`}
      onClick={onOpen}
      onPointerDown={(event) => onTake?.(event, 'move')}
      className={cn(
        'absolute overflow-hidden rounded-lg text-left text-xs leading-4 ring-1 ring-(--grid) outline-none select-none focus-visible:ring-2 focus-visible:ring-(--primary)',
        line ? 'flex items-center' : 'flex flex-col pt-1',
        dense ? 'rounded-md pr-0 pl-1 text-[10px] leading-[13px]' : 'px-2',
        height < 24 && !dense && 'text-[11px]',
        look.className,
        o.done && 'line-through opacity-70',
        faded && 'opacity-40',
        lifted && 'cursor-grabbing shadow-[0_6px_16px_rgb(0_0_0/0.35)]'
      )}
      style={{ ...look.style, ...style, height }}
    >
      <span
        className={cn(
          'min-w-0 font-medium',
          dense
            ? 'overflow-hidden [overflow-wrap:anywhere]'
            : line
              ? 'truncate'
              : 'line-clamp-3 [overflow-wrap:anywhere]',
          dense && line && 'whitespace-nowrap'
        )}
      >
        {o.kind === 'task' && <Tick done={o.done} size={13} />}
        {o.title}
        {line && !dense && height >= 18 && (
          <span className='font-normal'>, {times ? time : rangeText(o.startsAt, o.startsAt)}</span>
        )}
      </span>
      {!line && !dense && <span className='truncate opacity-95'>{time}</span>}
      {!line && !dense && height > 62 && o.event.location && (
        <span className='truncate opacity-95'>{o.event.location}</span>
      )}
      {onTake && (
        <span
          className='absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize'
          onPointerDown={(event) => (event.stopPropagation(), onTake(event, 'end'))}
        />
      )}
    </button>
  );
}

/** The outline of an event that does not exist yet, with a handle at each end. */
function Frame({
  frame,
  title,
  onChange,
  onEnd,
  follow,
  minutesAtPoint
}: {
  frame: { start: number; end: number };
  title: string;
  onChange: (start: number, end: number, done?: boolean) => void;
  onEnd: () => void;
  follow: (move: (event: PointerEvent) => void, end: () => void) => void;
  minutesAtPoint: (event: PointerEvent) => number;
}): React.JSX.Element {
  const pull = (which: 'start' | 'end' | 'both') => (event: React.PointerEvent) => {
    event.stopPropagation();
    const grip = minutesAtPoint(event.nativeEvent) - frame.start;
    let last: [number, number] = [frame.start, frame.end];
    follow(
      (move) => {
        const at = minutesAtPoint(move);
        const length = frame.end - frame.start;
        const start = Math.max(0, Math.min(1440 - length, at - grip));
        last =
          which === 'both'
            ? [start, start + length]
            : which === 'start'
              ? [Math.min(at, frame.end - SNAP), frame.end]
              : [frame.start, Math.max(at, frame.start + SNAP)];
        onChange(...last);
      },
      () => {
        onEnd();
        if (last[0] !== frame.start || last[1] !== frame.end) onChange(...last, true);
      }
    );
  };
  const { hour24 } = calendar.get();
  return (
    <div
      data-draft
      className='absolute inset-x-px z-40 mr-1 touch-none rounded-lg border-2 border-[#039BE5] bg-(--grid) shadow-md'
      style={{ top: px(frame.start), height: Math.max(20, px(frame.end - frame.start)) }}
      onPointerDown={pull('both')}
      onClick={(event) => event.stopPropagation()}
    >
      <p className='truncate px-2 pt-0.5 text-xs leading-4 text-(--text)'>
        <span className='font-medium'>{title}</span> {minutesText(frame.start, { short: true, hour24 })} –{' '}
        {minutesText(frame.end % 1440, { short: true, hour24 })}
      </p>
      <span
        className='absolute -top-2.5 left-3 grid size-5 cursor-ns-resize place-items-center'
        onPointerDown={pull('start')}
      >
        <span className='size-2.5 rounded-full bg-[#039BE5]' />
      </span>
      <span
        className='absolute right-3 -bottom-2.5 grid size-5 cursor-ns-resize place-items-center'
        onPointerDown={pull('end')}
      >
        <span className='size-2.5 rounded-full bg-[#039BE5]' />
      </span>
    </div>
  );
}

export const daysFrom = (day: Day, count: number): Day[] =>
  Array.from({ length: count }, (_, i) => addDays(day, i));
