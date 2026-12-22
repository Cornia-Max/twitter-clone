import cn from 'clsx';
import { useEffect } from 'react';
import { useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { choose, IconBtn, More, Nav, routeOf, Setting, Switch } from '../kit';
import { Root } from '../root';
import { clocks, ringing } from '../../engine/clock/clocks';
import { Alarms } from './alarms';
import { BedtimePage } from './bedtime';
import { CLOCK } from './look';
import { StopwatchPage } from './stopwatch';
import { Timers } from './timers';
import { WorldClock } from './world';
import type { SurfaceProps } from '@/contracts/module';

const TABS = [
  { id: 'alarms', label: 'Alarms', icon: 'alarm', iconOn: 'alarm_fill' },
  { id: 'clock', label: 'World Clock', icon: 'language', iconOn: 'language_fill' },
  { id: 'timers', label: 'Timers', icon: 'hourglass_empty', iconOn: 'hourglass_empty_fill' },
  { id: 'stopwatch', label: 'Stopwatch', icon: 'timer', iconOn: 'timer_fill' },
  { id: 'bedtime', label: 'Bedtime', icon: 'hotel', iconOn: 'hotel_fill' }
] as const;

let lastTab = 'alarms';

export default function Clock({ path, navigate, back }: SurfaceProps): React.JSX.Element {
  const [page, id] = routeOf(path).parts;
  const tab = TABS.find((t) => t.id === page)?.id ?? lastTab;
  useEffect(() => void (lastTab = tab), [tab]);
  const noisy = ringing.use((s) => s.now.length);

  if (page === 'settings')
    return (
      <Root palette={CLOCK} className='bg-(--page)'>
        <ClockSettings back={back} />
      </Root>
    );
  return (
    <Root palette={CLOCK} className='flex-col bg-(--page) @min-[44rem]:flex-row'>
      <div className='relative flex min-h-0 min-w-0 flex-1 flex-col'>
        <header className='flex h-16 shrink-0 items-center pr-1 pl-4'>
          <h1 className='flex-1 text-[22px]'>{TABS.find((t) => t.id === tab)?.label}</h1>
          <More
            items={[
              { label: 'Screen saver', onSelect: () => navigate('/clock/full') },
              { label: 'Settings', onSelect: () => navigate('/settings') }
            ]}
          />
        </header>
        <div className='min-h-0 flex-1 overflow-y-auto'>
          <div className='mx-auto h-full max-w-[60rem]'>
            {tab === 'alarms' && <Alarms open={id} />}
            {tab === 'clock' && <WorldClock full={id === 'full'} back={back} />}
            {tab === 'timers' && <Timers key={noisy ? 'ringing' : 'quiet'} />}
            {tab === 'stopwatch' && <StopwatchPage />}
            {tab === 'bedtime' && <BedtimePage />}
          </div>
        </div>
      </div>
      <Nav
        items={[...TABS]}
        active={tab}
        onSelect={(next) => navigate(`/${next}`, { replace: true })}
        className='bg-(--surface) @min-[44rem]:bg-transparent!'
      />
    </Root>
  );
}

/** Large digits with the small half of the day beside them. */
export function Time({
  text,
  className,
  small = 'text-[0.36em]'
}: {
  /** '7:00 AM' */
  text: string;
  className?: string;
  small?: string;
}): React.JSX.Element {
  const [digits, half] = text.split(/[\s\u202f]/);
  return (
    <span
      className={cn('inline-flex items-baseline font-medium tracking-[-0.045em] tabular-nums', className)}
    >
      {digits}
      {half && <span className={cn('ml-[0.12em] tracking-normal', small)}>{half}</span>}
    </span>
  );
}

function ClockSettings({ back }: { back: () => void }): React.JSX.Element {
  const { settings } = clocks.use();
  useNow(60_000);
  const set = (patch: Partial<typeof settings>): void =>
    clocks.set((s) => void Object.assign(s.settings, patch));
  const minutes = (title: string, options: number[], value: number, save: (n: number) => void): void =>
    void choose({
      title,
      value,
      options: options.map((n) => ({ label: `${n} ${n === 1 ? 'minute' : 'minutes'}`, value: n }))
    }).then((n) => n !== undefined && save(n));
  return (
    <section className='flex h-full w-full flex-col'>
      <header className='flex h-16 shrink-0 items-center px-1'>
        <IconBtn icon='arrow_back' label='Back' onClick={back} />
        <h1 className='px-2 text-[22px]'>Settings</h1>
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <div className='mx-auto max-w-[40rem] px-3 pb-10'>
          <Heading>Clock</Heading>
          <Rows>
            <Setting
              title='Style'
              text={settings.analog ? 'Analog' : 'Digital'}
              onClick={() =>
                void choose({
                  title: 'Style',
                  value: settings.analog,
                  options: [
                    { label: 'Analog', value: true },
                    { label: 'Digital', value: false }
                  ]
                }).then((analog) => analog !== undefined && set({ analog }))
              }
            />
            <Setting title='Display time with seconds'>
              <Switch
                label='Display time with seconds'
                on={settings.seconds}
                onChange={(seconds) => set({ seconds })}
              />
            </Setting>
            <Setting title='Change date & time' onClick={() => openApp('settings', '/')} />
          </Rows>
          <Heading>Alarms</Heading>
          <Rows>
            <Setting
              title='Silence after'
              text={`${settings.silenceAfter} minutes`}
              onClick={() =>
                minutes('Silence after', [1, 5, 10, 15, 20, 25], settings.silenceAfter, (silenceAfter) =>
                  set({ silenceAfter })
                )
              }
            />
            <Setting
              title='Snooze length'
              text={`${settings.snooze} minutes`}
              onClick={() =>
                minutes('Snooze length', [1, 3, 5, 10, 15, 20, 30], settings.snooze, (snooze) =>
                  set({ snooze })
                )
              }
            />
            <Setting title='Gradually increase volume' text='Alarms start quietly and get louder'>
              <Switch
                label='Gradually increase volume'
                on={settings.gently}
                onChange={(gently) => set({ gently })}
              />
            </Setting>
          </Rows>
          <p className='px-4 pt-4 text-sm leading-5 text-(--sub)'>
            Alarms and timers ring while this page is open in your browser. If it was closed, you will find a
            note about what you missed.
          </p>
        </div>
      </div>
    </section>
  );
}
const Heading = ({ children }: { children: string }): React.JSX.Element => (
  <h2 className='px-4 pt-5 pb-2 text-sm font-medium text-(--primary)'>{children}</h2>
);
const Rows = ({ children }: { children: React.ReactNode }): React.JSX.Element => (
  <div className='space-y-0.5 overflow-hidden rounded-[20px] *:bg-(--surface)'>{children}</div>
);
