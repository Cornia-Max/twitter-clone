import { useState } from 'react';
import cn from 'clsx';
import { HOUR, MINUTE, SECOND, useNow } from '@/kernel/clock';
import {
  addMinute,
  addTimer,
  clocks,
  deleteTimer,
  lengthText,
  nameTimer,
  pauseTimer,
  resetTimer,
  ringing,
  runTimer,
  stopRinging,
  timerLeft,
  timerText
} from '../../engine/clock/clocks';
import { askText, Fab, Icon, IconBtn, TAP } from '../kit';
import type { Timer } from '../../engine/clock/clocks';

export function Timers(): React.JSX.Element {
  const { timers } = clocks.use();
  const [adding, setAdding] = useState(false);
  if (adding || !timers.length)
    return (
      <Keypad
        onClose={timers.length ? () => setAdding(false) : undefined}
        onStart={(length) => {
          addTimer(length);
          setAdding(false);
        }}
      />
    );
  return (
    <>
      <ul className='grid gap-2 px-4 pb-32 @min-[44rem]:grid-cols-2 @min-[44rem]:gap-3'>
        {timers.map((timer) => (
          <TimerCard key={timer.id} timer={timer} />
        ))}
      </ul>
      <Fab
        icon='add'
        label='Add timer'
        onClick={() => setAdding(true)}
        look='size-20! rounded-[22px]! bg-(--pink) text-(--pink-ink)'
        className='absolute right-4 bottom-4'
      />
    </>
  );
}

function TimerCard({ timer }: { timer: Timer }): React.JSX.Element {
  const running = timer.endsAt !== undefined;
  const now = useNow(running ? 100 : HOUR);
  const left = timerLeft(timer, now);
  const over = running && left <= 0;
  const entry = ringing.use((s) => s.now.find(({ id }) => id === timer.id));
  const part = Math.max(0, Math.min(1, left / timer.total));
  const R = 50;
  const round = 2 * Math.PI * R;
  const name = timer.label || `${lengthText(timer.length)} Timer`;
  const text = over ? `-${Math.floor(-left / SECOND)}` : timerText(left);
  return (
    <li
      className={cn(
        'rounded-3xl px-4 pt-3 pb-4 transition-colors',
        over ? 'bg-(--on) text-(--on-ink)' : 'bg-(--surface)'
      )}
    >
      <div className='flex items-center justify-between'>
        <button
          type='button'
          onClick={() =>
            void askText({
              title: 'Timer name',
              value: timer.label,
              label: 'Name',
              yes: 'OK',
              optional: true
            }).then((label) => label !== undefined && nameTimer(timer.id, label))
          }
          className={cn('-ml-1 h-9 min-w-0 truncate rounded-full px-2 text-sm', TAP)}
        >
          {name}
        </button>
        <IconBtn
          icon='close'
          label={`Delete ${name}`}
          size={32}
          iconSize={18}
          onClick={() => deleteTimer(timer.id)}
          className={over ? 'bg-[#001D4D] text-[#9BB7FF]' : 'bg-(--button)'}
        />
      </div>
      <div className='mt-1 flex items-center justify-between pr-1 pl-2'>
        <div className='relative grid size-37 place-items-center'>
          <svg viewBox='-55 -55 110 110' className='absolute inset-0 -rotate-90' aria-hidden>
            <circle r={R} fill='none' strokeWidth='4' stroke={over ? 'currentColor' : 'var(--highest)'} />
            {!over && (
              <circle
                r={R}
                fill='none'
                strokeWidth='4'
                strokeLinecap='round'
                stroke='var(--primary)'
                strokeDasharray={round}
                strokeDashoffset={round * (1 - part)}
                transform='scale(1 -1)'
              />
            )}
          </svg>
          <span
            role='timer'
            aria-label={text}
            className={cn(
              'font-medium tracking-tight tabular-nums',
              text.length > 6 ? 'text-2xl' : 'text-[32px]'
            )}
          >
            {text}
          </span>
          {!over && left < timer.total && (
            <IconBtn
              icon='refresh'
              label='Reset'
              size={36}
              iconSize={20}
              onClick={() => resetTimer(timer.id)}
              className='absolute! bottom-3 left-1/2 -translate-x-1/2 text-(--sub)'
            />
          )}
        </div>
        <div className='flex flex-col gap-1.5'>
          <button
            type='button'
            aria-label='Add 1 minute'
            onClick={() => addMinute(timer.id)}
            className={cn(
              'h-14 w-24 rounded-full text-lg font-medium',
              over ? 'bg-[#001D4D] text-[#DCE3FF]' : 'bg-(--button)',
              TAP
            )}
          >
            +1:00
          </button>
          <button
            type='button'
            aria-label={over ? 'Stop' : running ? 'Pause' : 'Start'}
            onClick={() =>
              over
                ? entry
                  ? stopRinging(entry)
                  : resetTimer(timer.id)
                : running
                  ? pauseTimer(timer.id)
                  : runTimer(timer.id)
            }
            className={cn(
              'grid h-14 w-24 place-items-center rounded-full',
              over ? 'bg-[#9BB7FF] text-[#001D4D]' : 'bg-(--primary) text-(--on-primary)',
              TAP
            )}
          >
            <Icon name={over ? 'stop_fill' : running ? 'pause_fill' : 'play_arrow_fill'} />
          </button>
        </div>
      </div>
    </li>
  );
}

/** Digits fill up from the seconds, as on a microwave. */
function Keypad({
  onStart,
  onClose
}: {
  onStart: (length: number) => void;
  onClose?: () => void;
}): React.JSX.Element {
  const [digits, setDigits] = useState('');
  const all = digits.padStart(6, '0');
  const [h, m, s] = [all.slice(0, 2), all.slice(2, 4), all.slice(4)];
  const length = Number(h) * HOUR + Number(m) * MINUTE + Number(s) * SECOND;
  const type = (key: string): void => setDigits((d) => (d + key).replace(/^0+/, '').slice(0, 6));
  return (
    <div
      ref={(node) => {
        if (node && !node.contains(document.activeElement)) node.focus();
      }}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (/^\d$/.test(event.key)) type(event.key);
        else if (event.key === 'Backspace') setDigits((d) => d.slice(0, -1));
        else if (event.key === 'Enter' && length && !(event.target instanceof HTMLButtonElement))
          onStart(length);
      }}
      className='mx-auto flex min-h-full max-w-[26rem] flex-col items-center px-4 pb-6 outline-none'
    >
      <output
        aria-label='Timer length'
        className={cn(
          'flex items-baseline pt-6 pb-7 font-medium tracking-tight tabular-nums',
          length ? 'text-(--text)' : 'text-(--sub)'
        )}
      >
        {[
          [h, 'h'],
          [m, 'm'],
          [s, 's']
        ].map(([value, unit]) => (
          <span key={unit} className='mr-2 text-[60px] leading-16'>
            {value}
            <span className='ml-0.5 text-2xl tracking-normal'>{unit}</span>
          </span>
        ))}
      </output>
      <div className='grid grid-cols-3 gap-2'>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0'].map((key) => (
          <button
            key={key}
            type='button'
            onClick={() => type(key)}
            className={cn(
              'h-20 w-24 rounded-full bg-(--surface) text-[30px] tabular-nums transition-[border-radius] active:rounded-3xl',
              TAP
            )}
          >
            {key}
          </button>
        ))}
        <button
          type='button'
          aria-label='Delete'
          disabled={!digits}
          onClick={() => setDigits((d) => d.slice(0, -1))}
          className={cn('grid h-20 w-24 place-items-center rounded-full bg-(--tint) text-(--on-tint)', TAP)}
        >
          <Icon name='backspace' />
        </button>
      </div>
      <div className='mt-6 flex h-20 w-full items-center justify-center gap-6'>
        {onClose && (
          <IconBtn icon='close' label='Cancel' onClick={onClose} className='bg-(--button)' size={56} />
        )}
        {!!length && (
          <button
            type='button'
            aria-label='Start'
            onClick={() => onStart(length)}
            className={cn(
              'grid h-20 w-28 place-items-center rounded-[28px] bg-(--pink) text-(--pink-ink)',
              TAP
            )}
          >
            <Icon name='play_arrow_fill' size={36} />
          </button>
        )}
        {onClose && <span className='size-14' />}
      </div>
    </div>
  );
}
