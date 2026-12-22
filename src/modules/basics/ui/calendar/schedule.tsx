import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { between, calendar, weekStartsOn } from '../../engine/calendar/calendar';
import {
  addDays,
  dayAt,
  dayText,
  daysBetween,
  deviceZone,
  minutesAt,
  monthStart,
  partsOfDay,
  startOfWeek
} from '../../engine/time';
import { contactOf } from '../../engine/contacts';
import { Face, Icon, TAP } from '../kit';
import { DayHead } from './grid';
import { blockLook, partText, rangeText, sceneOf, Tick, today as todayNow } from './look';
import type { Occurrence } from '../../engine/calendar/calendar';
import type { Day } from '../../engine/time';
import type { Point } from './grid';

/** What happens, day after day, without the empty ones. */
export function Schedule({
  from: anchor,
  jump,
  onOpen,
  onEmpty,
  onMonth
}: {
  from: Day;
  jump: number;
  onOpen: (o: Occurrence, point: Point) => void;
  onEmpty: (day: Day) => void;
  onMonth: (day: Day) => void;
}): React.JSX.Element {
  calendar.use();
  const zone = deviceZone();
  const now = useNow(MINUTE);
  const today = dayAt(now, zone);
  const box = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ from: addDays(anchor, -21), to: addDays(anchor, 90) });
  /** Height before older days were put on top. */
  const height = useRef(0);
  const list = between(range.from, range.to, zone);

  useEffect(() => {
    // The day itself may be empty: the first one after it, then.
    const rows = [...(box.current?.querySelectorAll<HTMLElement>('[data-date]') ?? [])];
    const row = rows.find((r) => (r.dataset.date ?? '') >= anchor) ?? rows.at(-1);
    if (box.current && row) box.current.scrollTop = row.offsetTop - 4;
  }, [anchor, jump]);
  useLayoutEffect(() => {
    if (height.current && box.current) box.current.scrollTop += box.current.scrollHeight - height.current;
    height.current = 0;
  }, [range.from]);

  const scrolled = ({ currentTarget: el }: React.UIEvent<HTMLElement>): void => {
    if (el.scrollTop < 300 && !height.current && daysBetween(range.from, today) < 800) {
      height.current = el.scrollHeight;
      setRange((r) => ({ ...r, from: addDays(r.from, -45) }));
    } else if (el.scrollHeight - el.scrollTop - el.clientHeight < 900 && daysBetween(today, range.to) < 1500)
      setRange((r) => ({ ...r, to: addDays(r.to, 60) }));
    const first = [...el.querySelectorAll<HTMLElement>('[data-date]')].find(
      (row) => row.offsetTop + row.offsetHeight > el.scrollTop + 8
    )?.dataset.date;
    if (first) onMonth(first);
  };

  const days = new Map<Day, Occurrence[]>();
  for (const o of list)
    for (let d = o.day < range.from ? range.from : o.day; d <= o.lastDay && d <= range.to; d = addDays(d, 1))
      days.set(d, [...(days.get(d) ?? []), o]);
  if (today >= range.from && today <= range.to && !days.has(today)) days.set(today, []);
  const start = weekStartsOn();
  const weeks = Array.from({ length: Math.ceil((daysBetween(range.from, range.to) + 1) / 7) }, (_, i) =>
    addDays(startOfWeek(range.from, start), i * 7)
  );

  return (
    <div
      ref={box}
      onScroll={scrolled}
      className='relative h-full overflow-y-auto pb-28 [overflow-anchor:none]'
    >
      {weeks.map((week) => {
        const inWeek = Array.from({ length: 7 }, (_, i) => addDays(week, i)).filter((d) => days.has(d));
        const first = Array.from({ length: 7 }, (_, i) => addDays(week, i)).find(
          (d) => monthStart(d) === d && d >= range.from
        );
        const end = addDays(week, 6);
        return (
          <Fragment key={week}>
            {first && <MonthBanner month={first} />}
            <p className='pt-1.5 pr-4 pb-2 pl-17 text-xs text-(--sub)'>
              {dayText(week, { month: 'short', day: 'numeric' })} –{' '}
              {dayText(end, {
                ...(end.slice(5, 7) !== week.slice(5, 7) && { month: 'short' }),
                day: 'numeric'
              })}
            </p>
            {inWeek.map((day) => {
              const events = days.get(day) ?? [];
              const line =
                day === today
                  ? events.filter((o) => !o.allDay && o.endsAt <= now).length +
                    events.filter((o) => o.allDay).length
                  : -1;
              return (
                <section key={day} data-date={day} className='flex pr-3 pb-4'>
                  <div className='w-15 shrink-0'>
                    <DayHead day={day} today={today} />
                  </div>
                  <div className='min-w-0 flex-1 space-y-2 pt-1 @min-[62rem]:max-w-[60rem]'>
                    {events.map((o, i) => (
                      <Fragment key={o.key}>
                        {i === line && <NowLine />}
                        <Row o={o} day={day} onOpen={(point) => onOpen(o, point)} />
                      </Fragment>
                    ))}
                    {line === events.length && !!events.length && <NowLine />}
                    {!events.length && (
                      <button
                        type='button'
                        onClick={() => onEmpty(day)}
                        className={cn(
                          'min-h-10 w-full rounded-lg px-1 py-2 text-left text-sm text-(--sub)',
                          TAP
                        )}
                      >
                        Nothing planned. Tap to create.
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </Fragment>
        );
      })}
    </div>
  );
}

const NowLine = (): React.JSX.Element => (
  <div className='relative h-0.5 bg-(--text)' aria-hidden>
    <span className='absolute -top-[3px] -left-1 size-2 rounded-full bg-(--text)' />
  </div>
);

export function Row({
  o,
  day,
  onOpen
}: {
  o: Occurrence;
  day: Day;
  onOpen: (point: Point) => void;
}): React.JSX.Element {
  const look = blockLook(o);
  const scene = sceneOf(o);
  const { event } = o;
  const guest = event.guests?.find(({ actorId }) => actorId);
  const person = guest?.actorId ? contactOf(guest.actorId) : undefined;
  const zone = deviceZone();
  const time = o.allDay
    ? ''
    : o.day === o.lastDay
      ? o.kind === 'task'
        ? rangeText(o.startsAt, o.startsAt)
        : rangeText(o.startsAt, o.endsAt)
      : day === o.day
        ? `From ${rangeText(o.startsAt, o.startsAt)}`
        : day === o.lastDay
          ? `Until ${rangeText(o.endsAt, o.endsAt)}`
          : '';
  return (
    <button
      type='button'
      data-event={o.key}
      onClick={(e) => onOpen(e.currentTarget)}
      className={cn(
        'relative flex w-full items-start overflow-hidden rounded-lg px-3 text-left text-sm leading-5 outline-none focus-visible:ring-2 focus-visible:ring-(--primary)',
        scene && !o.allDay
          ? 'min-h-19 items-end border-b-[3px] border-(--c) py-2'
          : o.allDay
            ? 'py-1.5'
            : 'py-2',
        look.className,
        o.done && 'opacity-70'
      )}
      style={look.style}
    >
      {scene && !o.allDay && (
        <span
          aria-hidden
          className='absolute inset-0 text-white'
          style={{
            background: `linear-gradient(100deg, color-mix(in srgb, ${scene.tint} 55%, #3b3b52) 0%, ${scene.tint} 60%, color-mix(in srgb, ${scene.tint} 80%, white) 100%)`
          }}
        >
          <span className='absolute -right-6 -bottom-16 size-44 rounded-full bg-white/15' />
          <span className='absolute right-24 -top-14 size-28 rounded-full bg-white/10' />
          <Icon
            name={scene.icon}
            size={68}
            className={cn('absolute bottom-2 -rotate-8 opacity-90', person ? 'right-12' : 'right-5')}
          />
        </span>
      )}
      <span className={cn('relative min-w-0 flex-1', scene && !o.allDay && 'text-white')}>
        <span className={cn('block truncate font-medium', o.done && 'line-through')}>
          {o.kind === 'task' && <Tick done={o.done} size={16} />}
          {o.title}
          {o.allDay && partText(o, day)}
        </span>
        {time && (
          <span className='block truncate text-[13px] leading-4'>
            {time}
            {o.day !== o.lastDay && partText(o, day)}
          </span>
        )}
        {!o.allDay && event.location && (
          <span className='block truncate text-[13px] leading-4'>{event.location}</span>
        )}
        {!o.allDay &&
          event.zone !== zone &&
          minutesAt(o.startsAt, zone) !== minutesAt(o.startsAt, event.zone) && (
            <span className='sr-only'>{event.zone}</span>
          )}
      </span>
      {person && <Face name={person.name} src={person.photo} size={24} className='relative' />}
      {o.kind === 'birthday' && <Icon name='cake' size={18} />}
    </button>
  );
}

/** Sky, far hills, near hills and what stands on them, through the year. */
const SEASONS = [
  ['#CFE3F2', '#E9F1F7', '#BFD3E2', '#FFFFFF'],
  ['#D9D7F0', '#EDE7F5', '#C9C3E3', '#F7F4FC'],
  ['#CFE8E0', '#B9DCC5', '#9CCBA9', '#7FB58E'],
  ['#F9DDE4', '#C9E3B8', '#A6D08F', '#86BA70'],
  ['#C8E6F5', '#B5DDA0', '#8FC777', '#6FAF5B'],
  ['#BFE3F7', '#F6E3A9', '#7CC48D', '#56A86C'],
  ['#A9DBF5', '#F8DFA0', '#F2C879', '#E3B05C'],
  ['#FBD9A9', '#F3C178', '#E0A458', '#C98A40'],
  ['#F6D9B8', '#E7B074', '#CF8B4E', '#B4703A'],
  ['#F3CFA8', '#D98F55', '#B96A38', '#8F4C26'],
  ['#CDD3DC', '#A9A89C', '#8A8574', '#6C6757'],
  ['#C3D5EA', '#E3ECF4', '#C6D7E6', '#F8FBFD']
];
function MonthBanner({ month }: { month: Day }): React.JSX.Element {
  const [year, index] = partsOfDay(month);
  const [sky, far, mid, near] = SEASONS[index - 1];
  const trees = [30, 62, 118, 214, 262, 300, 372];
  const snow = index < 3 || index === 12;
  return (
    <div className='relative mb-2 h-36 overflow-hidden'>
      <svg
        viewBox='0 0 412 144'
        preserveAspectRatio='xMidYMax slice'
        className='size-full dark:brightness-55'
        aria-hidden
      >
        <rect width='412' height='144' fill={sky} />
        <circle cx='330' cy='38' r='17' fill={snow ? '#FFFFFF' : '#FFE9A8'} opacity='.9' />
        <path d='M0 96 C60 58 120 66 178 92 S300 60 412 88 V144 H0Z' fill={far} />
        <path d='M0 116 C80 84 150 98 220 110 S350 88 412 104 V144 H0Z' fill={mid} />
        {trees.map((x, i) => (
          <g key={x} transform={`translate(${x} ${i % 2 ? 122 : 114}) scale(${i % 3 ? 0.8 : 1.05})`}>
            <rect x='-1.5' width='3' height='12' fill='#7A5C43' />
            {snow || i % 3 === 0 ? (
              <path d='M0 -30 L11 2 H-11Z' fill={snow ? '#5E8C86' : '#4E8B63'} />
            ) : (
              <ellipse
                cy='-9'
                rx='10'
                ry='14'
                fill={
                  index > 8 ? ['#D9772B', '#C4501F', '#E2A03A'][i % 3] : index === 4 ? '#F3A9BE' : '#5FA36B'
                }
              />
            )}
          </g>
        ))}
        <path d='M0 130 C110 108 190 136 280 124 S380 118 412 126 V144 H0Z' fill={near} />
      </svg>
      <h2 className='absolute top-4 left-17 text-[22px] text-[#1F1F1F] dark:text-white'>
        {dayText(month, {
          month: 'long',
          ...(year !== partsOfDay(todayNow())[0] && { year: 'numeric' })
        })}
      </h2>
    </div>
  );
}
