import cn from 'clsx';
import { BrandLogo } from '@/ui/brand-logo';
import { os, osUi } from '../api';
import { SETUP } from './app-windows';
import { tones } from './chrome-tone';
import { useMetrics } from './metrics';
import { useNotificationGroups } from './notifications';
import { usePan } from './pan';
import { shadePanel } from './panels';
import { StatusIcons } from './status-icons';
import { clockTime, useMinute } from './time';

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

const Clock = (): React.JSX.Element => <span>{clockTime(useMinute())}</span>;

/** Pull (or press) it to open the notification shade. */
export function StatusBar(): React.JSX.Element {
  const { statusBar, handheld, view, setup } = useMetrics();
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
      disabled={setup}
      onClick={() => osUi.set((s) => void (s.shade = !s.shade))}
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
          {locked && !setup ? <span className='text-[12.5px]'>SIM</span> : <Clock />}
          <NotificationIcons />
        </span>
        <StatusIcons carrier={locked && !setup ? '' : 'SIM'} />
      </span>
    </button>
  );
}
