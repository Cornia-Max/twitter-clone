import { useRef, useState } from 'react';
import cn from 'clsx';
import { ask } from './root';
import { Dialog } from '@/ui/dialog';
import { weekStartsOn } from '../engine/calendar/calendar';
import {
  addMonths,
  dayFrom,
  dayText,
  deviceZone,
  dayAt,
  monthGrid,
  monthStart,
  partsOfDay
} from '../engine/time';
import { clock } from '@/kernel/clock';
import { Btn, Icon, IconBtn, TAP, usePalette } from './kit';
import type { Day } from '../engine/time';

const PANEL = 'rounded-[28px] bg-(--surface) dark:bg-(--high)';
const LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** A month to tap a day in; also the small one beside the wide calendar. */
export function MonthDays({
  month,
  selected,
  today,
  onPick,
  marks,
  size = 40
}: {
  month: Day;
  selected?: Day | null;
  today: Day;
  onPick: (day: Day) => void;
  marks?: Set<Day>;
  size?: number;
}): React.JSX.Element {
  const start = weekStartsOn();
  const cell = { width: size, height: size };
  return (
    <div className='grid grid-cols-7 justify-items-center'>
      {LETTERS.map((_, i) => (
        <span
          key={i}
          className='grid place-items-center text-(--sub)'
          style={{ ...cell, fontSize: size < 32 ? 10 : 14 }}
          aria-hidden
        >
          {LETTERS[(i + start) % 7]}
        </span>
      ))}
      {monthGrid(month, start, true)
        .flat()
        .map((day) => {
          const outside = day.slice(0, 7) !== month.slice(0, 7);
          if (outside && size >= 32) return <span key={day} style={cell} />;
          return (
            <button
              key={day}
              type='button'
              aria-label={dayText(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
              aria-pressed={day === selected}
              onClick={() => onPick(day)}
              className={cn(
                'grid place-items-center rounded-full tabular-nums',
                day === selected
                  ? day === today || size >= 32
                    ? 'bg-(--primary) text-(--on-primary)'
                    : 'bg-(--active) text-(--on-active)'
                  : day === today
                    ? size >= 32
                      ? 'border border-(--primary) text-(--primary)'
                      : 'bg-(--primary) text-(--on-primary)'
                    : outside && 'text-(--sub) opacity-70',
                TAP
              )}
              style={{ ...cell, fontSize: size < 32 ? 10 : 14 }}
            >
              {partsOfDay(day)[2]}
              {marks?.has(day) && day !== selected && (
                <span className='absolute bottom-1 size-1 rounded-full bg-(--primary)' />
              )}
            </button>
          );
        })}
    </div>
  );
}

function DateDialog({
  value,
  title,
  min,
  close
}: {
  value: Day;
  title: string;
  min?: Day;
  close: (day?: Day) => void;
}): React.JSX.Element {
  const [day, setDay] = useState(value);
  const [month, setMonth] = useState(monthStart(value));
  const [years, setYears] = useState(false);
  const [year] = partsOfDay(month);
  const today = dayAt(clock.now(), deviceZone());
  return (
    <Dialog open onClose={() => close()} label={title} className={cn(usePalette(), PANEL, 'w-[22.5rem]')}>
      <div className='border-b border-(--line) px-6 pt-4 pb-3'>
        <p className='text-sm text-(--sub)'>{title}</p>
        <p className='mt-6 text-[32px] leading-10'>
          {dayText(day, { weekday: 'short', month: 'short', day: 'numeric' })}
        </p>
      </div>
      <div className='flex h-14 items-center pr-3 pl-4 text-(--sub)'>
        <button
          type='button'
          onClick={() => setYears(!years)}
          className={cn('flex h-10 items-center gap-1 rounded-full px-2 text-sm font-medium', TAP)}
        >
          {dayText(month, { month: 'long', year: 'numeric' })}
          <Icon
            name='arrow_drop_down'
            size={20}
            className={cn('transition-transform', years && 'rotate-180')}
          />
        </button>
        {!years && (
          <span className='ml-auto flex'>
            <IconBtn
              icon='chevron_left'
              label='Previous month'
              onClick={() => setMonth(addMonths(month, -1))}
              size={40}
            />
            <IconBtn
              icon='chevron_right'
              label='Next month'
              onClick={() => setMonth(addMonths(month, 1))}
              size={40}
            />
          </span>
        )}
      </div>
      {years ? (
        <div className='grid h-70 grid-cols-3 content-start gap-y-3 overflow-y-auto px-3 pb-3'>
          {Array.from({ length: 121 }, (_, i) => year - 90 + i).map((y) => (
            <button
              key={y}
              type='button'
              ref={(node) => {
                if (y === year) node?.scrollIntoView({ block: 'center' });
              }}
              onClick={() => {
                setMonth(dayFrom(y, partsOfDay(month)[1], 1));
                setYears(false);
              }}
              className={cn(
                'mx-auto h-9 w-18 rounded-full',
                y === year && 'bg-(--primary) text-(--on-primary)',
                TAP
              )}
            >
              {y}
            </button>
          ))}
        </div>
      ) : (
        <div className='px-3'>
          <MonthDays month={month} selected={day} today={today} onPick={setDay} size={44} />
        </div>
      )}
      <div className='flex justify-end gap-2 p-3'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn disabled={!!min && day < min} onClick={() => close(day)}>
          OK
        </Btn>
      </div>
    </Dialog>
  );
}

export const pickDate = (value: Day, options: { title?: string; min?: Day } = {}): Promise<Day | undefined> =>
  ask<Day>((close) => (
    <DateDialog value={value} title={options.title ?? 'Select date'} min={options.min} close={close} />
  ));

const DIAL = 256;

/** Material's clock face. `minutes` after midnight. */
function TimeDialog({
  value,
  title,
  close
}: {
  value: number;
  title: string;
  close: (minutes?: number) => void;
}): React.JSX.Element {
  const [hour, setHour] = useState(Math.floor(value / 60));
  const [minute, setMinute] = useState(value % 60);
  const [part, setPart] = useState<'hour' | 'minute'>('hour');
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState({
    hour: String(hour % 12 || 12),
    minute: String(minute).padStart(2, '0')
  });
  const face = useRef<HTMLDivElement>(null);
  const pm = hour >= 12;

  const typedHour = Number(text.hour);
  const typedMinute = Number(text.minute);
  const valid =
    !typing ||
    (/^\d+$/.test(text.hour) &&
      typedHour >= 1 &&
      typedHour <= 12 &&
      /^\d+$/.test(text.minute) &&
      typedMinute < 60);
  const result = typing ? ((typedHour % 12) + (pm ? 12 : 0)) * 60 + typedMinute : hour * 60 + minute;

  const point = (event: React.PointerEvent): void => {
    const box = face.current?.getBoundingClientRect();
    if (!box) return;
    const angle = Math.atan2(event.clientX - box.x - box.width / 2, box.y + box.height / 2 - event.clientY);
    const turn = (angle / (2 * Math.PI) + 1) % 1;
    if (part === 'hour') setHour((Math.round(turn * 12) % 12) + (pm ? 12 : 0));
    else setMinute(Math.round(turn * 60) % 60);
  };
  const turn = part === 'hour' ? (hour % 12) / 12 : minute / 60;
  const numbers =
    part === 'hour'
      ? Array.from({ length: 12 }, (_, i) => i || 12)
      : Array.from({ length: 12 }, (_, i) => i * 5);
  const at = (i: number): { left: number; top: number } => ({
    left: DIAL / 2 + Math.sin((i / 12) * 2 * Math.PI) * (DIAL / 2 - 26),
    top: DIAL / 2 - Math.cos((i / 12) * 2 * Math.PI) * (DIAL / 2 - 26)
  });

  const box = (which: 'hour' | 'minute', shown: string): React.JSX.Element =>
    typing ? (
      <span className='block'>
        <input
          autoFocus={which === 'hour'}
          inputMode='numeric'
          maxLength={2}
          value={text[which]}
          aria-label={which === 'hour' ? 'Hour' : 'Minute'}
          onFocus={(event) => event.target.select()}
          onChange={(event) => setText({ ...text, [which]: event.target.value.replace(/\D/g, '') })}
          onKeyDown={(event) => event.key === 'Enter' && valid && close(result)}
          className='h-[72px] w-24 rounded-lg border-2 border-transparent bg-(--highest) text-center text-[45px] outline-none focus:border-(--primary) focus:bg-(--tint) focus:text-(--on-tint)'
        />
        <span className='mt-1 block text-xs text-(--sub)'>{which === 'hour' ? 'Hour' : 'Minute'}</span>
      </span>
    ) : (
      <button
        type='button'
        aria-label={which === 'hour' ? 'Set hour' : 'Set minutes'}
        aria-pressed={part === which}
        onClick={() => setPart(which)}
        className={cn(
          'h-20 w-24 rounded-lg text-[57px] leading-none tabular-nums',
          part === which ? 'bg-(--tint) text-(--on-tint)' : 'bg-(--highest)',
          TAP
        )}
      >
        {shown}
      </button>
    );

  return (
    <Dialog open onClose={() => close()} label={title} className={cn(usePalette(), PANEL, 'w-[20.5rem] p-6')}>
      <p className='text-sm text-(--sub)'>{title}</p>
      <div className='mt-5 flex items-start justify-center'>
        {box('hour', String(hour % 12 || 12).padStart(2, '0'))}
        <span className='w-6 text-center text-[57px] leading-[72px]'>:</span>
        {box('minute', String(minute).padStart(2, '0'))}
        <span
          className={cn(
            'ml-3 grid w-13 grid-rows-2 overflow-hidden rounded-lg border border-[#747775] text-base font-medium dark:border-[#8E918F]',
            typing ? 'h-[72px]' : 'h-20'
          )}
        >
          {['AM', 'PM'].map((half, i) => (
            <button
              key={half}
              type='button'
              aria-pressed={pm === !!i}
              onClick={() => setHour((hour % 12) + i * 12)}
              className={cn(pm === !!i ? 'bg-(--green) text-(--on-green)' : 'text-(--sub)', TAP)}
            >
              {half}
            </button>
          ))}
        </span>
      </div>
      {!typing && (
        <div
          ref={face}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            point(event);
          }}
          onPointerMove={(event) => event.buttons && point(event)}
          onPointerUp={() => part === 'hour' && setPart('minute')}
          className='relative mx-auto mt-9 touch-none rounded-full bg-(--highest) select-none'
          style={{ width: DIAL, height: DIAL }}
        >
          <span className='absolute top-1/2 left-1/2 size-2 -translate-1/2 rounded-full bg-(--primary)' />
          <span
            className='absolute bottom-1/2 left-1/2 w-0.5 origin-bottom -translate-x-1/2 bg-(--primary)'
            style={{ height: DIAL / 2 - 26, rotate: `${turn * 360}deg` }}
          >
            <span className='absolute -top-6 left-1/2 size-12 -translate-x-1/2 rounded-full bg-(--primary)' />
          </span>
          {numbers.map((n, i) => (
            <span
              key={n}
              className={cn(
                'absolute grid size-12 -translate-1/2 place-items-center text-base',
                n === (part === 'hour' ? hour % 12 || 12 : minute) && 'text-(--on-primary)'
              )}
              style={at(i)}
            >
              {part === 'hour' ? n : String(n).padStart(2, '0')}
            </span>
          ))}
        </div>
      )}
      <div className='mt-6 -mr-3 -mb-2 -ml-3 flex items-center gap-2'>
        <IconBtn
          icon={typing ? 'schedule' : 'keyboard'}
          label={typing ? 'Switch to clock' : 'Switch to text input'}
          onClick={() => {
            if (typing && valid) {
              setHour((typedHour % 12) + (pm ? 12 : 0));
              setMinute(typedMinute);
            } else setText({ hour: String(hour % 12 || 12), minute: String(minute).padStart(2, '0') });
            setTyping(!typing);
          }}
          className='mr-auto text-(--sub)'
        />
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn disabled={!valid} onClick={() => close(result)}>
          OK
        </Btn>
      </div>
    </Dialog>
  );
}

export const pickTime = (value: number, title = 'Select time'): Promise<number | undefined> =>
  ask<number>((close) => <TimeDialog value={value} title={title} close={close} />);
