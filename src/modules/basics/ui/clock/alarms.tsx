import { useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { Dialog } from '@/ui/dialog';
import {
  changeAlarm,
  clocks,
  daysText,
  deleteAlarm,
  newAlarm,
  nextRing,
  saveAlarm,
  skipNext,
  untilText
} from '../../engine/clock/clocks';
import { ALARM_SOUNDS, startAlarm } from '../../engine/sound';
import { clockText, dayAt, dayText, deviceZone, minutesAt, minutesText } from '../../engine/time';
import { askText, Btn, Check, Empty, Fab, Icon, IconBtn, Switch, TAP, usePalette } from '../kit';
import { pickDate, pickTime } from '../pickers';
import { ask } from '../root';
import { Time } from './app';
import type { Alarm } from '../../engine/clock/clocks';

export function Alarms({ open }: { open?: string }): React.JSX.Element {
  const { alarms } = clocks.use();
  const now = useNow(MINUTE / 4);
  const zone = deviceZone();
  const [editing, setEditing] = useState<Alarm | null>(() => alarms.find(({ id }) => id === open) ?? null);

  const tell = (alarm: Alarm): void => {
    const at = nextRing(alarm, clock.now(), zone);
    if (at) toast(`Alarm set for ${untilText(at - clock.now())} from now.`);
  };
  const add = (): void =>
    void pickTime(minutesAt(clock.now(), zone), 'Select time').then((minutes) => {
      if (minutes === undefined) return;
      const alarm = newAlarm(minutes);
      saveAlarm(alarm);
      tell(alarm);
      setEditing(alarm);
    });

  const sorted = [...alarms].sort((a, b) => a.minutes - b.minutes);
  return (
    <>
      <ul className='grid gap-2 px-4 pb-32 @min-[44rem]:grid-cols-2 @min-[44rem]:gap-3'>
        {sorted.map((alarm) => {
          const at = alarm.enabled ? nextRing(alarm, now, zone) : null;
          const soon = at && at - now < 2 * 60 * MINUTE && alarm.days.length > 0 && !alarm.snoozedUntil;
          return (
            <li
              key={alarm.id}
              className={cn(
                'relative rounded-3xl transition-colors',
                alarm.enabled ? 'bg-(--on) text-(--on-ink)' : 'bg-(--surface)'
              )}
            >
              <button
                type='button'
                aria-label={`Edit alarm ${minutesText(alarm.minutes)}`}
                onClick={() => setEditing(alarm)}
                className={cn('block w-full rounded-3xl px-5 pt-4 pb-4 text-left', TAP)}
              >
                <span
                  className={cn('flex h-5 items-center gap-1.5 text-sm', !alarm.enabled && 'text-(--sub)')}
                >
                  {alarm.label && (
                    <>
                      <span className='max-w-40 truncate font-medium'>{alarm.label}</span> •
                    </>
                  )}
                  <span className='truncate'>
                    {alarm.snoozedUntil
                      ? `Snoozed until ${clockText(alarm.snoozedUntil, zone)}`
                      : daysText(alarm, now, zone)}
                  </span>
                </span>
                <Time
                  text={minutesText(alarm.minutes)}
                  className={cn('mt-1 text-[52px] leading-14', !alarm.enabled && 'text-(--sub)')}
                />
              </button>
              <Switch
                label={`Alarm ${minutesText(alarm.minutes)}`}
                on={alarm.enabled}
                onChange={(enabled) => {
                  changeAlarm(alarm.id, { enabled });
                  if (enabled) tell({ ...alarm, enabled, skip: undefined });
                }}
                className={cn(
                  'absolute! right-5 bottom-6',
                  alarm.enabled &&
                    'border-[#001D4D]! bg-[#001D4D]! [--on-primary:#9BB7FF] [--primary:#001D4D]'
                )}
              />
              {(soon || alarm.skip) && alarm.enabled && (
                <div className='-mt-2 px-3 pb-3'>
                  <button
                    type='button'
                    onClick={() =>
                      alarm.skip
                        ? changeAlarm(alarm.id, { skip: undefined, enabled: true })
                        : skipNext(alarm.id)
                    }
                    className={cn('h-9 rounded-full bg-[#001D4D]/12 px-4 text-sm font-medium', TAP)}
                  >
                    {alarm.skip
                      ? `Skipped ${dayText(alarm.skip, { weekday: 'long' })} • Undo`
                      : 'Skip next alarm'}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {!alarms.length && <Empty icon='alarm' title='No alarms' text='Tap + to set one' />}
      <Fab
        icon='add'
        label='Add alarm'
        onClick={add}
        look='size-20! rounded-[22px]! bg-(--pink) text-(--pink-ink)'
        className='absolute right-4 bottom-4'
      />
      {editing && (
        <AlarmSheet
          key={editing.id}
          alarm={editing}
          onClose={() => setEditing(null)}
          onSaved={(alarm) => alarm.enabled && tell(alarm)}
        />
      )}
    </>
  );
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export function DayPills({
  days,
  onChange
}: {
  days: number[];
  onChange: (days: number[]) => void;
}): React.JSX.Element {
  return (
    <div className='grid grid-cols-7 gap-1'>
      {DAY_NAMES.map((name, i) => {
        const on = days.includes(i);
        return (
          <button
            key={name}
            type='button'
            aria-label={name}
            aria-pressed={on}
            onClick={() => onChange(on ? days.filter((d) => d !== i) : [...days, i].sort())}
            className={cn(
              'h-10 rounded-full text-sm font-medium',
              on ? 'bg-(--on) text-(--on-ink)' : 'bg-(--button) text-(--sub) dark:bg-black',
              TAP
            )}
          >
            {name[0]}
          </button>
        );
      })}
    </div>
  );
}

function AlarmSheet({
  alarm,
  onClose,
  onSaved
}: {
  alarm: Alarm;
  onClose: () => void;
  onSaved: (alarm: Alarm) => void;
}): React.JSX.Element {
  const palette = usePalette();
  const [draft, setDraft] = useState(alarm);
  const zone = deviceZone();
  const set = (patch: Partial<Alarm>): void =>
    setDraft((d) => ({ ...d, ...patch, skip: undefined, snoozedUntil: undefined }));
  const at = draft.enabled ? nextRing(draft, clock.now(), zone) : null;
  const row =
    'flex h-13 w-full items-center gap-3 bg-(--surface) px-4 text-left text-sm first:rounded-t-[10px] last:rounded-b-[10px] dark:bg-(--high)';
  return (
    <Dialog
      open
      onClose={onClose}
      label='Edit alarm'
      placement='sheet'
      className={cn(
        palette,
        'max-h-[92%] w-full max-w-[34rem] overflow-y-auto rounded-t-[28px] bg-(--page) px-4 pt-3 pb-6 dark:bg-[#070F38]'
      )}
    >
      <div className='mx-auto h-1 w-8 rounded-full bg-(--sub) opacity-60' />
      <div className='flex items-center justify-between px-2 pt-6 pb-6'>
        <Time text={minutesText(draft.minutes)} className='text-[46px] leading-12' />
        <button
          type='button'
          onClick={() =>
            void pickTime(draft.minutes).then(
              (minutes) => minutes !== undefined && set({ minutes, enabled: true })
            )
          }
          className={cn('h-9 rounded-full bg-(--button) px-4 text-sm', TAP)}
        >
          Edit
        </button>
      </div>
      <DayPills days={draft.days} onChange={(days) => set({ days, date: undefined, enabled: true })} />
      <div className='flex h-14 items-center justify-between px-1 text-[13px]'>
        <span>
          {!draft.enabled
            ? 'Alarm is off'
            : at
              ? `Rings in ${untilText(at - clock.now())}`
              : 'This time has passed'}
        </span>
        <button
          type='button'
          onClick={() =>
            void pickDate(draft.date ?? dayAt(clock.now(), zone), {
              title: 'Schedule alarm',
              min: dayAt(clock.now(), zone)
            }).then((date) => date && set({ date, days: [], enabled: true }))
          }
          className={cn('-mr-2 flex h-9 items-center gap-2 rounded-full px-2', TAP)}
        >
          <Icon name='edit_calendar' size={18} />
          {draft.date
            ? dayText(draft.date, { weekday: 'short', month: 'short', day: 'numeric' })
            : 'Schedule alarm'}
        </button>
      </div>
      <div className='space-y-0.5'>
        <button
          type='button'
          onClick={() => set({ enabled: !draft.enabled })}
          className={cn(row, 'rounded-[10px]!', TAP)}
        >
          <Icon name={draft.enabled ? 'snooze' : 'alarm'} size={20} className='text-(--sub)' />
          <span className='flex-1'>{draft.enabled ? 'Pause alarm' : 'Turn alarm on'}</span>
          <Icon name={draft.enabled ? 'pause' : 'add'} size={18} className='text-(--sub)' />
        </button>
      </div>
      <div className='mt-3 space-y-0.5'>
        <button
          type='button'
          onClick={() =>
            void askText({
              title: 'Alarm name',
              value: draft.label,
              label: 'Name',
              yes: 'OK',
              optional: true
            }).then((label) => label !== undefined && setDraft((d) => ({ ...d, label })))
          }
          className={cn(row, TAP)}
        >
          <Icon name='label_fill' size={20} className='text-(--sub)' />
          <span className='flex-1'>Alarm name</span>
          <span className='max-w-40 truncate text-(--sub)'>{draft.label || 'Alarm'}</span>
        </button>
        <button
          type='button'
          onClick={() =>
            void pickSound(draft.sound).then(
              (sound) => sound !== undefined && setDraft((d) => ({ ...d, sound }))
            )
          }
          className={cn(row, TAP)}
        >
          <Icon name='notifications_active_fill' size={20} className='text-(--sub)' />
          <span className='flex-1'>Sound</span>
          <span className='text-(--sub)'>{draft.sound ?? 'Silent'}</span>
        </button>
        <div className={row}>
          <Icon name='vibration' size={20} className='text-(--sub)' />
          <span className='flex-1'>Vibrate</span>
          <Switch
            label='Vibrate'
            on={draft.vibrate}
            onChange={(vibrate) => setDraft((d) => ({ ...d, vibrate }))}
          />
        </div>
      </div>
      <div className='mt-6 flex justify-between'>
        <button
          type='button'
          onClick={() => {
            const gone = deleteAlarm(alarm.id);
            onClose();
            toast('Alarm deleted', { label: 'Undo', run: () => gone && saveAlarm(gone) });
          }}
          className={cn(
            'h-10 rounded-full bg-(--button) px-5 text-sm font-medium text-[#B3261E] dark:text-[#FF9C97]',
            TAP
          )}
        >
          Delete
        </button>
        <button
          type='button'
          disabled={draft.enabled && !at}
          onClick={() => {
            saveAlarm(draft);
            onClose();
            if (JSON.stringify(draft) !== JSON.stringify(alarm)) onSaved(draft);
          }}
          className={cn('h-10 rounded-full bg-(--pink) px-6 text-sm font-medium text-(--pink-ink)', TAP)}
        >
          Save
        </button>
      </div>
    </Dialog>
  );
}

function SoundDialog({
  first,
  close
}: {
  first: string | null;
  close: (sound?: string | null) => void;
}): React.JSX.Element {
  const [sound, setSound] = useState(first);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const pick = (name: string | null): void => {
    setSound(name);
    stop.current?.();
    stop.current = name ? startAlarm(name, false) : null;
  };
  return (
    <Dialog
      open
      onClose={() => close()}
      label='Alarm sound'
      className={cn(
        usePalette(),
        'flex max-h-[84%] w-[22rem] flex-col rounded-[28px] bg-(--surface) pt-3 pb-4 dark:bg-(--high)'
      )}
    >
      <div className='flex items-center px-2'>
        <IconBtn icon='arrow_back' label='Back' onClick={() => close()} />
        <h2 className='px-1 text-[22px]'>Alarm sound</h2>
      </div>
      <div role='radiogroup' className='mt-2 min-h-0 overflow-y-auto'>
        {[null, ...Object.keys(ALARM_SOUNDS)].map((name) => (
          <button
            key={name ?? 'silent'}
            type='button'
            role='radio'
            aria-checked={sound === name}
            onClick={() => pick(name)}
            className={cn('flex h-14 w-full items-center gap-4 px-6 text-left', TAP)}
          >
            <Icon name={name ? 'notifications' : 'notifications_off'} className='text-(--sub)' />
            <span className='flex-1'>{name ?? 'Silent'}</span>
            <Check round on={sound === name} />
          </button>
        ))}
      </div>
      <div className='flex justify-end gap-2 px-4 pt-3'>
        <Btn onClick={() => close()}>Cancel</Btn>
        <Btn onClick={() => close(sound)}>OK</Btn>
      </div>
    </Dialog>
  );
}
export const pickSound = (first: string | null): Promise<string | null | undefined> =>
  ask<string | null>((close) => <SoundDialog first={first} close={close} />);
