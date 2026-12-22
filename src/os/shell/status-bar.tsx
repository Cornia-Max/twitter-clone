import cn from 'clsx';
import { FastForward } from 'lucide-react';
import { useSpeed } from '@/kernel/time';
import { AutopilotMark } from '@/ui/autopilot/mark';
import { BrandLogo } from '@/ui/brand-logo';
import { pathOf, running } from '@/world/autopilot';
import { openApp, os, osUi } from '../api';
import { SETUP } from './app-windows';
import { tones } from './chrome-tone';
import { whenUnlocked } from './lock';
import { useMetrics } from './metrics';
import { useNotificationGroups } from './notifications';
import { usePan } from './pan';
import { shadePanel } from './panels';
import { StatusIcons } from './status-icons';
import { clockDate, clockTime, useMinute } from './time';

/** Light icons over dark content and the other way round, from the app in front. */
function useLightIcons(): boolean {
  const { setup } = useMetrics();
  const { front, theme } = os.use((s) => ({ front: setup ? SETUP : s.front, theme: s.theme }));
  const tone = tones.use((s) => (front ? s.byApp[front]?.lightIcons : undefined));
  const ui = osUi.use((s) => ({ shade: s.shade, over: !setup && (s.locked || s.recents), drawer: s.drawer }));
  if (ui.shade || ui.drawer) return theme === 'dark';
  if (ui.over || !front) return true;
  return tone ?? theme === 'dark';
}

function NotificationIcons(): React.JSX.Element {
  const groups = useNotificationGroups().filter((g) => !g.silent);
  return (
    <span className='flex items-center gap-1.5' aria-hidden>
      {groups.slice(0, 4).map((g) => (
        <BrandLogo key={g.appId} brand={g.brand} size={13} mono />
      ))}
      {groups.length > 4 && <span className='h-1 w-1 rounded-full bg-current' />}
    </span>
  );
}

function Clock({ date }: { date: boolean }): React.JSX.Element {
  const now = useMinute();
  return (
    <span>
      {clockTime(now)}
      {date && ` ${clockDate(now)}`}
    </span>
  );
}

/** Shown while the clock runs faster than the real one. */
function SpeedMark(): React.JSX.Element | null {
  const { now } = useSpeed();
  if (now <= 1) return null;
  return (
    <span
      data-speed
      className='-my-2 -mr-1 -ml-1 flex items-center py-2 pr-1 pl-1'
      aria-label={`Time runs ${now} times as fast`}
    >
      <span className='flex h-[17px] items-center gap-0.5 rounded-full bg-current/20 pr-1.5 pl-1 text-[11px] tabular-nums'>
        <FastForward size={10} fill='currentColor' strokeWidth={0} />
        {now}×
      </span>
    </span>
  );
}

/** Pull (or press) it to open the notification shade. */
export function StatusBar(): React.JSX.Element {
  const { statusBar, handheld, view, setup, starting } = useMetrics();
  const light = useLightIcons();
  const { locked, shade } = osUi.use((s) => ({ locked: s.locked, shade: s.shade }));
  const pan = usePan({
    onStart: ({ axis, dy }) => axis === 'y' && dy > 0 && !osUi.get().shade,
    onMove: ({ dy }) => shadePanel.pull(0, dy),
    onEnd: ({ vy }) => shadePanel.release(vy)
  });
  return (
    <button
      {...pan}
      aria-label={shade ? 'Close notification shade' : 'Open notification shade'}
      aria-expanded={shade}
      disabled={setup || starting}
      onClick={(event) => {
        if ((event.target as Element).closest('[data-speed]'))
          return whenUnlocked(() => openApp('settings', '/time'));
        const [flying] = running();
        if (flying && (event.target as Element).closest('[data-autopilot]'))
          return whenUnlocked(() => openApp('company', pathOf(flying.companyId)));
        osUi.set((s) => void (s.shade = !s.shade));
      }}
      className={cn(
        'absolute inset-x-0 top-0 z-[60] flex touch-none items-end justify-between font-google text-[14px] leading-none font-medium transition-colors duration-200 outline-none select-none focus-visible:underline',
        light ? 'text-white [--status-inverse:#111]' : 'text-[#1c1b1f] [--status-inverse:#fff]',
        view === 'wide' ? 'px-6' : handheld ? 'px-4' : 'px-7'
      )}
      style={{ height: statusBar }}
    >
      <span
        className={cn(
          'flex w-full items-center justify-between',
          view === 'wide' ? 'h-8' : 'h-[30px]',
          !handheld && view === 'phone' && 'mb-2'
        )}
      >
        <span className='flex items-center gap-2.5'>
          {locked && !setup && !shade ? <span className='text-[12.5px]'>SIM</span> : <Clock date={shade} />}
          <SpeedMark />
          {!setup && <AutopilotMark />}
          {!shade && <NotificationIcons />}
        </span>
        <StatusIcons carrier={locked && !setup && !shade ? '' : 'SIM'} />
      </span>
    </button>
  );
}
