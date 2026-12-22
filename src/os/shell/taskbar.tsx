import cn from 'clsx';
import { AnimatePresence, motion } from 'framer-motion';
import { LayoutGrid } from 'lucide-react';
import { BrandLogo } from '@/ui/brand-logo';
import { getApp, openApp, os, osUi, setMode } from '../api';
import { TASKBAR, useMetrics } from './metrics';
import { keepFocus, NAV_ACTIONS, NavMark } from './nav-buttons';
import { stage } from './stage';
import { StatusIcons } from './status-icons';
import { clockTime, useMinute } from './time';

function TaskIcon({ id, active }: { id: string; active: boolean }): React.JSX.Element | null {
  const app = getApp(id);
  if (!app) return null;
  return (
    <button
      aria-label={app.name}
      title={app.name}
      aria-current={active}
      className='relative grid h-11 w-11 place-items-center rounded-full outline-[var(--accent)] transition-transform focus-visible:outline-2 active:scale-90'
      onClick={(event) => {
        if (active) return;
        stage.openFromElement(id, event.currentTarget.firstElementChild ?? event.currentTarget);
        openApp(id);
      }}
    >
      <span data-icon={id} className='block h-10 w-10 rounded-full shadow-[0_1px_3px_rgb(0_0_0/.3)]'>
        <BrandLogo brand={app.brand} size={40} variant='tile' className='rounded-full!' />
      </span>
      {active && (
        <span aria-hidden className='absolute -bottom-0.5 h-[3px] w-3.5 rounded-full bg-[var(--accent)]' />
      )}
    </button>
  );
}

/** Bottom bar of the unfolded device: all apps, favourites, recent apps and the navigation buttons. */
export function Taskbar(): React.JSX.Element | null {
  const { view } = useMetrics();
  const { front, theme, dock } = os.use((s) => ({ front: s.front, theme: s.theme, dock: s.dock }));
  const recent = os.use((s) =>
    s.tasks
      .map((t) => t.appId)
      .filter((id) => !s.dock.includes(id))
      .slice(0, 3)
  );
  const { locked, recents } = osUi.use((s) => ({ locked: s.locked, recents: s.recents }));
  if (view !== 'wide' || locked) return null;
  const shown = Boolean(front) && !recents;
  return (
    <div
      className={cn('absolute inset-x-0 bottom-0 z-[53] font-google', theme, !shown && 'pointer-events-none')}
      style={{ height: TASKBAR }}
    >
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div
            className='absolute inset-0 flex items-center justify-center gap-2 bg-[#eceef4] dark:bg-[#17191e]'
            initial={{ y: TASKBAR }}
            animate={{ y: 0 }}
            exit={{ y: TASKBAR }}
            transition={{ duration: 0.2 }}
          >
            <button
              aria-label='All apps'
              title='All apps'
              className='grid h-11 w-11 place-items-center rounded-full text-neutral-800 outline-[var(--accent)] hover:bg-neutral-500/20 focus-visible:outline-2 dark:text-neutral-100'
              onClick={() => osUi.set((s) => void (s.drawer = !s.drawer))}
            >
              <LayoutGrid size={22} />
            </button>
            <span aria-hidden className='mx-1 h-7 w-px bg-neutral-500/40' />
            {dock.map((id) => (
              <TaskIcon key={id} id={id} active={front === id} />
            ))}
            {recent.length > 0 && <span aria-hidden className='mx-1 h-7 w-px bg-neutral-500/40' />}
            {recent.map((id) => (
              <TaskIcon key={id} id={id} active={front === id} />
            ))}
          </motion.div>
        )}
      </AnimatePresence>
      <div
        className={cn(
          'pointer-events-auto absolute inset-y-0 right-4 flex items-center gap-1',
          shown ? 'text-neutral-800 dark:text-neutral-100' : 'text-white'
        )}
      >
        {NAV_ACTIONS.map(({ id, label, run }) => (
          <button
            key={id}
            aria-label={label}
            title={label}
            className='grid h-11 w-12 place-items-center rounded-full outline-[var(--accent)] hover:bg-neutral-500/25 focus-visible:outline-2'
            onMouseDown={keepFocus}
            onClick={run}
          >
            <NavMark id={id} size={19} />
          </button>
        ))}
      </div>
    </div>
  );
}

/** One slim line above an app that has the whole browser window. */
export function WindowBar(): React.JSX.Element {
  const { statusBar } = useMetrics();
  const { front, beforeFull } = os.use((s) => ({ front: s.front, beforeFull: s.beforeFull }));
  const app = front ? getApp(front) : undefined;
  const now = useMinute();
  const button =
    'grid h-7 min-w-8 place-items-center rounded-md px-1.5 outline-[var(--accent)] hover:bg-white/12 focus-visible:outline-2';
  return (
    <div
      className='absolute inset-x-0 top-0 z-[60] flex items-center gap-1 bg-[#0c0d10] px-2 font-google text-[13px] text-neutral-300 select-none [--status-inverse:#111]'
      style={{ height: statusBar }}
    >
      {NAV_ACTIONS.map(({ id, label, run }) => (
        <button
          key={id}
          aria-label={label}
          title={label}
          className={button}
          onMouseDown={keepFocus}
          onClick={run}
        >
          <NavMark id={id} size={15} />
        </button>
      ))}
      <span aria-hidden className='mx-1.5 h-4 w-px bg-white/15' />
      {app && (
        <span className='flex min-w-0 items-center gap-2 font-medium text-neutral-100'>
          <BrandLogo brand={app.brand} size={18} variant='tile' className='rounded-full!' />
          <span className='truncate'>{app.name}</span>
        </span>
      )}
      <span className='flex-1' />
      <button
        className={cn(button, 'mr-1 px-2.5 text-[12px] font-medium')}
        onClick={() => setMode(beforeFull)}
      >
        Exit full window
      </button>
      <button
        aria-label='Notifications and quick settings'
        className='flex h-7 items-center gap-3 rounded-md px-2.5 text-neutral-100 outline-[var(--accent)] hover:bg-white/12 focus-visible:outline-2'
        onClick={() => osUi.set((s) => void (s.shade = !s.shade))}
      >
        <StatusIcons />
        <span className='font-medium'>{clockTime(now)}</span>
      </button>
    </div>
  );
}
