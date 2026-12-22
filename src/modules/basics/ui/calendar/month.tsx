import { useRef } from 'react';
import cn from 'clsx';
import { MINUTE, useNow } from '@/kernel/clock';
import { useSize } from '@/ui/gestures';
import { between, calendar, weekStartsOn } from '../../engine/calendar/calendar';
import { asBars } from '../../engine/calendar/layout';
import { dayAt, dayFrom, dayText, deviceZone, monthGrid, partsOfDay, weekNumber } from '../../engine/time';
import { TAP } from '../kit';
import { MonthDays } from '../pickers';
import { Bar, timeText } from './look';
import type { Occurrence } from '../../engine/calendar/calendar';
import type { Day } from '../../engine/time';
import type { Point } from './grid';

export function Month({
  month,
  wide,
  onOpen,
  onDay,
  onEmpty
}: {
  month: Day;
  wide: boolean;
  onOpen: (o: Occurrence, point: Point) => void;
  onDay: (day: Day) => void;
  onEmpty: (day: Day, point: Point) => void;
}): React.JSX.Element {
  const { weekNumbers } = calendar.use();
  const today = dayAt(useNow(MINUTE), deviceZone());
  const box = useRef<HTMLDivElement>(null);
  const { height } = useSize(box);
  const weeks = monthGrid(month, weekStartsOn(), !wide);
  const flat = weeks.flat();
  const list = between(flat[0], flat[flat.length - 1]);
  const line = wide ? 24 : 18;
  const top = wide ? 32 : 28;
  const fit = Math.max(1, Math.floor(((height || 600) / weeks.length - top - 4) / line));
  return (
    <div className='flex h-full flex-col'>
      <div className='flex shrink-0'>
        {weekNumbers && <span className='w-6' />}
        <div
          className='grid flex-1 grid-cols-7 py-1.5 text-center text-[11px] font-medium text-(--sub)'
          aria-hidden
        >
          {weeks[0].map((day) => (
            <span
              key={day}
              className={cn(
                wide && 'uppercase',
                month.slice(0, 7) === today.slice(0, 7) &&
                  dayText(day, { weekday: 'short' }) === dayText(today, { weekday: 'short' }) &&
                  'text-(--primary)'
              )}
            >
              {dayText(day, { weekday: 'short' })}
            </span>
          ))}
        </div>
      </div>
      <div ref={box} className={cn('flex min-h-0 flex-1 flex-col', !wide && 'gap-0.5 pb-0.5')}>
        {weeks.map((days) => {
          const bars = asBars(list, days);
          const count = (i: number): number => bars.filter((b) => b.from <= i && b.from + b.span > i).length;
          return (
            <div key={days[0]} className='flex min-h-0 flex-1'>
              {weekNumbers && (
                <span className='w-6 pt-1.5 text-center text-[10px] text-(--sub)'>{weekNumber(days[3])}</span>
              )}
              <div className={cn('relative grid min-w-0 flex-1 grid-cols-7', !wide && 'gap-x-0.5')}>
                {days.map((day) => {
                  const outside = day.slice(0, 7) !== month.slice(0, 7);
                  return (
                    <div
                      key={day}
                      data-day={day}
                      onClick={(event) =>
                        wide ? onEmpty(day, { x: event.clientX, y: event.clientY }) : onDay(day)
                      }
                      className={cn(
                        'min-w-0 bg-(--grid) text-center',
                        wide ? 'border-r border-b border-(--rule)' : 'rounded-sm'
                      )}
                    >
                      <button
                        type='button'
                        aria-label={dayText(day, { weekday: 'long', month: 'long', day: 'numeric' })}
                        onClick={(event) => (event.stopPropagation(), onDay(day))}
                        className={cn(
                          'mt-1 h-5 min-w-7 rounded-full px-1.5 text-xs font-medium tabular-nums',
                          wide && 'h-6',
                          day === today
                            ? 'bg-(--primary) text-(--on-primary)'
                            : outside && 'text-(--sub) opacity-55',
                          TAP
                        )}
                      >
                        {partsOfDay(day)[2] === 1 && wide
                          ? dayText(day, { month: 'short', day: 'numeric' })
                          : partsOfDay(day)[2]}
                      </button>
                    </div>
                  );
                })}
                {bars.map(({ item, row, from, span, before, after }) => {
                  const crowded = Array.from({ length: span }, (_, i) => count(from + i) > fit).some(Boolean);
                  if (row >= fit - (crowded ? 1 : 0)) return null;
                  return (
                    <Bar
                      key={item.key}
                      o={item}
                      small={!wide}
                      onOpen={(point) => onOpen(item, point)}
                      className={cn('absolute', before && 'rounded-l-none!', after && 'rounded-r-none!')}
                      style={{
                        top: top + row * line,
                        height: line - 2,
                        left: `calc(${(from / 7) * 100}% + 2px)`,
                        width: `calc(${(span / 7) * 100}% - 4px)`
                      }}
                    >
                      {wide && !item.allDay ? (
                        <>
                          <span className='font-normal'>{timeText(item.startsAt)}</span> {item.title}
                        </>
                      ) : undefined}
                    </Bar>
                  );
                })}
                {days.map((day, i) =>
                  count(i) > fit ? (
                    <button
                      key={day}
                      type='button'
                      aria-label={`${count(i) - fit + 1} more`}
                      onClick={() => onDay(day)}
                      className={cn(
                        'absolute overflow-hidden font-medium text-(--sub)',
                        wide ? 'px-2 text-left text-xs' : 'text-center text-[10px]'
                      )}
                      style={{
                        top: top + (fit - 1) * line,
                        height: line,
                        left: `${(i / 7) * 100}%`,
                        width: `${100 / 7}%`
                      }}
                    >
                      {wide ? `${count(i) - fit + 1} more` : '• • •'}
                    </button>
                  ) : null
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Year({
  year,
  onDay,
  onMonth
}: {
  year: number;
  onDay: (day: Day) => void;
  onMonth: (day: Day) => void;
}): React.JSX.Element {
  const today = dayAt(useNow(MINUTE), deviceZone());
  return (
    <div className='h-full overflow-y-auto bg-(--grid) px-4 py-5'>
      <div className='mx-auto grid max-w-[72rem] grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-x-4 gap-y-6'>
        {Array.from({ length: 12 }, (_, i) => dayFrom(year, i + 1, 1)).map((month) => (
          <section key={month} className='justify-self-center'>
            <button
              type='button'
              onClick={() => onMonth(month)}
              className={cn('mb-1 h-8 rounded-full px-3 text-sm font-medium', TAP)}
            >
              {dayText(month, { month: 'long' })}
            </button>
            <MonthDays month={month} today={today} onPick={onDay} size={29} />
          </section>
        ))}
      </div>
    </div>
  );
}
