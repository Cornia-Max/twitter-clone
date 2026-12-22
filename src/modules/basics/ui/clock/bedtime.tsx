import cn from 'clsx';
import { clock, MINUTE, SECOND, useNow } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { changeBedtime, clocks, nextRing, untilText } from '../../engine/clock/clocks';
import { SLEEP_SOUNDS, startSleepSound } from '../../engine/sound';
import { dayAt, dayText, deviceZone, minutesText } from '../../engine/time';
import { choose, Icon, Switch, TAP } from '../kit';
import { pickTime } from '../pickers';
import { DayPills } from './alarms';
import { Time } from './app';
import type { SleepSound } from '../../engine/sound';
import type { IconName } from '../kit';

/** Plays on while other apps are used, and ends by itself. */
const playing = createSlice('basics_sleep_sound', () => ({ name: null as SleepSound | null, until: 0 }), {
  persist: false
});
let stop: (() => void) | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
function play(name: SleepSound | null): void {
  stop?.();
  clearTimeout(timer);
  stop = name ? startSleepSound(name) : null;
  playing.set(() => ({ name, until: name ? clock.now() + 30 * MINUTE : 0 }));
  if (name) timer = setTimeout(() => play(null), 30 * MINUTE);
}

const Card = ({
  icon,
  title,
  children
}: {
  icon: IconName;
  title: string;
  children: React.ReactNode;
}): React.JSX.Element => (
  <section className='rounded-3xl bg-(--surface) px-4 pt-4 pb-5'>
    <h2 className='flex items-center gap-3 text-sm text-(--sub)'>
      <span className='grid size-8 place-items-center rounded-full bg-(--button)'>
        <Icon name={icon} size={18} />
      </span>
      {title}
    </h2>
    {children}
  </section>
);

export function BedtimePage(): React.JSX.Element {
  const { bedtime } = clocks.use();
  const { name, until } = playing.use();
  const now = useNow(name ? SECOND : MINUTE);
  const { bed, wake, days, enabled } = bedtime;
  const sleep = (((wake - bed) % 1440) + 1440) % 1440;
  const next = enabled ? nextRing({ minutes: wake, days }, now, deviceZone()) : null;
  const time = (label: string, value: number, save: (minutes: number) => void): React.JSX.Element => (
    <button
      type='button'
      onClick={() => void pickTime(value, label).then((minutes) => minutes !== undefined && save(minutes))}
      className={cn('rounded-2xl p-2 text-left', TAP)}
    >
      <span className='block text-sm text-(--sub)'>{label}</span>
      <Time
        text={minutesText(value)}
        className={cn('mt-1 text-[38px] leading-11', !enabled && 'text-(--sub)')}
      />
    </button>
  );
  const row = 'flex min-h-13 w-full items-center gap-3 px-2 text-left text-sm';
  return (
    <div className='grid items-start gap-2 px-4 pb-10 @min-[44rem]:grid-cols-2 @min-[44rem]:gap-3'>
      <Card icon='alarm' title='Schedule'>
        <div className='mt-3 grid grid-cols-2'>
          {time('Bedtime', bed, (minutes) => changeBedtime({ bed: minutes, enabled: true }))}
          {time('Wake-up', wake, (minutes) => changeBedtime({ wake: minutes, enabled: true }))}
        </div>
        <p className='py-4 text-center text-sm'>
          {untilText(sleep * MINUTE)}
          {next
            ? ` • next alarm on ${dayText(dayAt(next, deviceZone()), { weekday: 'long' })}`
            : enabled
              ? ''
              : ' • off'}
        </p>
        <DayPills
          days={days}
          onChange={(d) => changeBedtime({ days: d, enabled: d.length > 0 && enabled })}
        />
        <div className='mt-3'>
          <div className={row}>
            <span className='flex-1'>Use bedtime schedule</span>
            <Switch
              label='Use bedtime schedule'
              on={enabled}
              onChange={(on) =>
                changeBedtime({ enabled: on, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] })
              }
            />
          </div>
          <button
            type='button'
            onClick={() =>
              void choose({
                title: 'Reminder notification',
                value: bedtime.remind,
                options: [0, 15, 30, 45, 60].map((n) => ({
                  value: n,
                  label: n ? `${n} minutes before bedtime` : 'Off'
                }))
              }).then((remind) => remind !== undefined && changeBedtime({ remind }))
            }
            className={cn(row, 'rounded-xl', TAP)}
          >
            <span className='flex-1'>Reminder notification</span>
            <span className='text-(--sub)'>{bedtime.remind ? `${bedtime.remind} min before` : 'Off'}</span>
          </button>
          <div className={row}>
            <span className='flex-1'>Wake-up alarm</span>
            <Switch
              label='Wake-up alarm'
              on={bedtime.wakeAlarm}
              onChange={(wakeAlarm) => changeBedtime({ wakeAlarm })}
            />
          </div>
        </div>
      </Card>
      <Card icon='music_note' title='Sleep sounds'>
        <ul className='mt-3 space-y-1'>
          {SLEEP_SOUNDS.map((sound) => {
            const on = name === sound;
            return (
              <li key={sound}>
                <button
                  type='button'
                  aria-pressed={on}
                  onClick={() => play(on ? null : sound)}
                  className={cn(
                    'flex h-18 w-full items-center gap-4 rounded-2xl px-2 text-left',
                    on && 'bg-(--button)',
                    TAP
                  )}
                >
                  <span className='grid size-13 place-items-center rounded-xl bg-(--tint) text-(--on-tint)'>
                    <Icon
                      name={
                        (
                          {
                            'Ocean waves': 'waves',
                            Rain: 'rainy',
                            'Brown noise': 'graphic_eq',
                            'White noise': 'air'
                          } as const
                        )[sound]
                      }
                    />
                  </span>
                  <span className='min-w-0 flex-1'>
                    <span className='block'>{sound}</span>
                    <span className='block text-sm text-(--sub)'>
                      {on ? `Stops in ${untilText(Math.max(MINUTE, until - now))}` : 'Plays for 30 minutes'}
                    </span>
                  </span>
                  <span className='grid size-12 place-items-center rounded-full bg-(--on) text-(--on-ink)'>
                    <Icon name={on ? 'pause_fill' : 'play_arrow_fill'} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
