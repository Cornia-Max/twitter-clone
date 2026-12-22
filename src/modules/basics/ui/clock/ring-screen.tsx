import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { MINUTE, SECOND, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Overlay } from '@/os/surface';
import {
  addMinute,
  clocks,
  giveUp,
  lengthText,
  ringing,
  snooze,
  stopRinging,
  timerText
} from '../../engine/clock/clocks';
import { DEFAULT_ALARM, loop, startAlarm, TIMER_SOUND } from '../../engine/sound';
import { clockText, deviceZone } from '../../engine/time';
import { Icon } from '../kit';
import { Time } from './app';

/** What rings covers the whole phone until somebody does something about it. */
export default function RingScreen({ close }: { close: () => void }): React.JSX.Element | null {
  const entry = ringing.use((s) => s.now[0]);
  const { alarms, timers, settings } = clocks.use();
  const now = useNow(SECOND / 2);
  const stop = useRef<HTMLButtonElement>(null);
  const alarm = entry?.kind === 'alarm' ? alarms.find(({ id }) => id === entry.id) : undefined;
  const timer = entry?.kind === 'timer' ? timers.find(({ id }) => id === entry.id) : undefined;
  const sound = alarm ? alarm.sound : DEFAULT_ALARM;
  const isTimer = entry?.kind === 'timer';

  useEffect(() => {
    if (!entry) return close();
    stop.current?.focus();
  }, [entry, close]);
  useEffect(() => {
    if (!entry) return;
    if (isTimer) return loop(TIMER_SOUND);
    return sound ? startAlarm(sound, settings.gently) : undefined;
  }, [entry?.id, isTimer, sound, settings.gently]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!alarm?.vibrate || !navigator.vibrate) return;
    const buzz = setInterval(() => navigator.vibrate([400, 200, 400]), 1500);
    return () => {
      clearInterval(buzz);
      navigator.vibrate(0);
    };
  }, [alarm?.vibrate]);
  const late = !!entry && now - entry.since > settings.silenceAfter * MINUTE;
  useEffect(() => {
    if (late && entry) giveUp(entry);
  }, [late, entry]);

  if (!entry) return null;
  const title = isTimer
    ? timer?.label || `${lengthText(timer?.length ?? 0)} timer`
    : entry.kind === 'bedtime'
      ? 'Wake-up'
      : alarm?.label || 'Alarm';
  const button =
    'flex h-24 w-full items-center justify-center gap-3 rounded-full text-xl font-medium outline-none focus-visible:ring-4 focus-visible:ring-white/50 active:rounded-[2rem] transition-[border-radius]';
  return (
    <Overlay>
      <div
        role='alertdialog'
        aria-label={title}
        onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
        className='absolute inset-0 flex flex-col items-center bg-[radial-gradient(120%_70%_at_50%_100%,#4C3346,#262A55_45%,#040A2F_80%)] px-6 pt-[14cqh] pb-14 font-google text-white'
      >
        <span className='mb-5 grid size-16 animate-pulse place-items-center rounded-full bg-white/12'>
          <Icon
            name={isTimer ? 'hourglass_empty_fill' : entry.kind === 'bedtime' ? 'bedtime_fill' : 'alarm_fill'}
            size={32}
          />
        </span>
        <h1 className='max-w-full truncate text-2xl'>{title}</h1>
        <div role='timer' className='mt-3 text-[88px] leading-24'>
          {isTimer ? (
            <span className='font-medium tracking-tighter tabular-nums'>
              {timerText(Math.min(0, (timer?.endsAt ?? entry.since) - now)).replace(/^(?!−)/, '')}
            </span>
          ) : (
            <Time text={clockText(now, deviceZone())} />
          )}
        </div>
        <div className='mt-auto w-full max-w-[24rem] space-y-1'>
          {isTimer ? (
            <button type='button' onClick={() => addMinute(entry.id)} className={cn(button, 'bg-white/16')}>
              +1:00
            </button>
          ) : (
            <button
              type='button'
              onClick={() => {
                const until = snooze(entry);
                toast(`Snoozing until ${clockText(until, deviceZone())}`);
              }}
              className={cn(button, 'bg-white/16')}
            >
              <Icon name='snooze' /> Snooze
            </button>
          )}
          <button
            ref={stop}
            type='button'
            onClick={() => stopRinging(entry)}
            className={cn(button, 'h-32! bg-[#FF7873] text-[#410002]')}
          >
            Stop
          </button>
        </div>
      </div>
    </Overlay>
  );
}
