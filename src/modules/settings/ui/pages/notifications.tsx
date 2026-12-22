import { BellOff, History, MoonStar } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { getApp, openApp, openUrl, os } from '@/os/api';
import { timeAgo } from '@/ui/format';
import { setSchedule } from '../../engine/quiet-hours';
import { notificationHistory, quietHours } from '../../engine/state';
import { Button } from '../../shared/controls';
import { Cell, Empty, Group, Line, MainSwitch, Page, Row, SwitchRow } from '../kit';
import { AppIcon, setMuted, useInstalledApps } from './apps';

export function NotificationsPage(): React.JSX.Element {
  const apps = useInstalledApps();
  const muted = os.use((s) => s.muted);
  const { dnd } = os.use((s) => ({ dnd: s.quick.dnd }));
  const { on, items } = notificationHistory.use((s) => ({ on: s.on, items: s.items }));
  const counts = new Map<string, number>();
  for (const { appId } of items) counts.set(appId, (counts.get(appId) ?? 0) + 1);
  // Whoever sends the most is who people come here to silence.
  const sorted = [...apps].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
  return (
    <Page title='Notifications'>
      <Group>
        <Row
          to='/notifications/history'
          icon={<Line>{<History />}</Line>}
          title='Notification history'
          detail={on ? `${items.length} in the last 24 hours` : 'Off'}
        />
        <Row
          to='/dnd'
          icon={<Line>{<MoonStar />}</Line>}
          title='Do Not Disturb'
          detail={dnd ? 'On' : 'Off'}
        />
      </Group>
      <Group
        title='App notifications'
        note='Switched off apps still collect their notifications silently in the shade.'
      >
        {sorted.map((app) => {
          const count = counts.get(app.id);
          return (
            <SwitchRow
              key={app.id}
              icon={<AppIcon app={app} />}
              title={app.name}
              detail={count ? `${count} in the last 24 hours` : undefined}
              on={!muted.includes(app.id)}
              onChange={(value) => setMuted(app.id, !value)}
            />
          );
        })}
      </Group>
    </Page>
  );
}

export function HistoryPage(): React.JSX.Element {
  const now = useNow(30_000);
  const { on, items } = notificationHistory.use();
  return (
    <Page title='Notification history'>
      <MainSwitch
        label='Use notification history'
        on={on}
        onChange={(value) =>
          notificationHistory.set((s) => {
            s.on = value;
            if (!value) s.items = [];
          })
        }
      />
      {items.length ? (
        <>
          <Group title='Last 24 hours'>
            {items.map((item) => {
              const app = getApp(item.appId);
              return (
                <Row
                  key={item.id}
                  icon={app && <AppIcon app={app} />}
                  title={item.title}
                  detail={<span className='trim-lines [--lines:3]'>{item.body}</span>}
                  end={timeAgo(item.at, { now })}
                  onClick={
                    app
                      ? () =>
                          item.path || !item.url
                            ? openApp(item.appId, item.path)
                            : openUrl(item.url, { preferApp: true })
                      : undefined
                  }
                />
              );
            })}
          </Group>
          <div className='flex justify-center'>
            <Button look='text' size='s' onClick={() => notificationHistory.set((s) => void (s.items = []))}>
              Clear history
            </Button>
          </div>
        </>
      ) : (
        <Empty icon={<BellOff />} title={on ? 'No recent notifications' : 'Notification history is off'}>
          {on
            ? 'Recent notifications will appear here, also the ones you dismissed.'
            : 'Turn it on to see recent and dismissed notifications.'}
        </Empty>
      )}
    </Page>
  );
}

const toClock = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const inWords = (minutes: number): string =>
  new Date(2026, 0, 1, 0, minutes).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fromClock = (text: string): number => {
  const [hours, minutes] = text.split(':').map(Number);
  return hours * 60 + minutes;
};

function TimeField({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (minutes: number) => void;
}): React.JSX.Element {
  return (
    <label className='flex-1 text-[13px] text-(--m-sub)'>
      {label}
      <input
        type='time'
        required
        value={toClock(value)}
        className='mt-1.5 block h-12 w-full rounded-[14px] bg-(--m-tonal) px-4 text-[18px] text-(--m-on-tonal) outline-(--m-accent) focus-visible:outline-2 [color-scheme:light] dark:[color-scheme:dark]'
        onChange={(event) => event.target.value && onChange(fromClock(event.target.value))}
      />
    </label>
  );
}

export function DndPage(): React.JSX.Element {
  const dnd = os.use((s) => s.quick.dnd);
  const { on, from, to } = quietHours.use((s) => ({ on: s.on, from: s.from, to: s.to }));
  return (
    <Page title='Do Not Disturb'>
      <MainSwitch
        label='Use Do Not Disturb'
        on={dnd}
        onChange={(value) => os.set((s) => void (s.quick.dnd = value))}
      />
      <Group note='Notifications still arrive and wait in the shade. They make no sound and show no banner.'>
        <SwitchRow
          title='Turn on at night'
          detail={on ? `Every day from ${inWords(from)} to ${inWords(to)}` : 'Starts and ends by itself'}
          on={on}
          onChange={(value) => setSchedule({ on: value })}
        />
        {on && (
          <Cell>
            <div className='flex gap-4'>
              <TimeField label='Start' value={from} onChange={(value) => setSchedule({ from: value })} />
              <TimeField label='End' value={to} onChange={(value) => setSchedule({ to: value })} />
            </div>
          </Cell>
        )}
      </Group>
    </Page>
  );
}
