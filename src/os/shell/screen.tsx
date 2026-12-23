import { useCallback, useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { motion, useTransform } from 'framer-motion';
import { os, osUi, systemBack } from '../api';
import { SystemOverlays } from '../overlays';
import { CallStrip, useStrip } from '@/ui/autopilot/call/strip';
import { accentVars, Wallpaper } from '../wallpapers';
import { AppWindows, SetupWindow } from './app-windows';
import { EdgeBack, GestureNav } from './gesture-nav';
import { Dimmer, PoweredOff, PowerMenu, VolumePanel } from './hardware';
import { HeadsUp } from './heads-up';
import { Launcher } from './launcher/launcher';
import { LockScreen } from './lock-screen';
import { MetricsContext } from './metrics';
import { clearSeen } from './notifications';
import { Recents, RecentsBackdrop } from './recents';
import { Shade } from './shade';
import { Sirens } from './sirens';
import { SkipScreen } from './skip-screen';
import { stage } from './stage';
import { Starting } from './starting';
import { StatusBar } from './status-bar';
import { Taskbar, WindowBar } from './taskbar';
import type { Metrics } from './metrics';

function Backdrop(): React.JSX.Element {
  const wallpaper = os.use((s) => s.wallpaper);
  const scale = useTransform(stage.home, [0, 1], [1.12, 1]);
  return (
    <motion.div className='absolute inset-0' style={{ scale }}>
      <Wallpaper id={wallpaper} />
    </motion.div>
  );
}

/** Reading something in the app also clears its notification. */
function SeenWatcher(): null {
  const front = os.use((s) => {
    const task = s.front ? s.tasks.find((t) => t.appId === s.front) : undefined;
    return task ? { id: task.appId, path: task.stack.at(-1) ?? '/' } : { id: '', path: '' };
  });
  const locked = osUi.use((s) => s.locked);
  useEffect(() => {
    if (front.id && !locked) clearSeen(front.id, front.path);
  }, [front.id, front.path, locked]);
  return null;
}

/** Esc closes the system panel on top, wherever the focus is. Apps keep the key for themselves. */
function useEscape(): void {
  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      const { shade, drawer, recents, powerMenu } = osUi.get();
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (shade || drawer || recents || powerMenu) systemBack();
    };
    addEventListener('keydown', press);
    return () => removeEventListener('keydown', press);
  }, []);
}

/**
 * Everything on the display, back to front. `setup` (first-run) covers the phone until it is done. The tree keeps the
 * same shape in every view, so folding the device never restarts an app.
 */
export function Screen({
  metrics,
  radius,
  setup
}: {
  metrics: Metrics;
  radius: number;
  setup?: React.ReactNode;
}): React.JSX.Element {
  const awake = !metrics.starting;
  const strip = useStrip();
  // While Autopilot is on the phone everything makes room for the green line below the clock.
  const lower = useMemo(
    () => (strip ? { ...metrics, statusBar: `calc(${metrics.statusBar} + ${strip}px)` } : metrics),
    [metrics, strip]
  );
  const { theme, wallpaper } = os.use((s) => ({ theme: s.theme, wallpaper: s.wallpaper }));
  const [screen, setScreen] = useState<HTMLElement | null>(null);
  const attach = useCallback((el: HTMLDivElement | null) => {
    stage.screen = el;
    if (el) {
      stage.width = el.offsetWidth;
      stage.height = el.offsetHeight;
    }
    setScreen(el);
  }, []);
  useEffect(() => {
    if (!screen) return;
    const observer = new ResizeObserver(() => {
      stage.width = screen.offsetWidth;
      stage.height = screen.offsetHeight;
    });
    observer.observe(screen);
    return () => observer.disconnect();
  }, [screen]);
  useEscape();
  useEffect(() => {
    stage.radius = radius;
  }, [radius]);

  return (
    <MetricsContext.Provider value={metrics}>
      <div
        ref={attach}
        className={cn('absolute inset-0 isolate overflow-clip bg-black text-[16px]', theme)}
        style={{ ...accentVars(wallpaper, theme), borderRadius: radius }}
      >
        {screen && (
          <>
            <Backdrop />
            <MetricsContext.Provider value={lower}>
              {!setup && (awake ? <Launcher /> : <Starting />)}
              <RecentsBackdrop />
              {awake && <AppWindows />}
            </MetricsContext.Provider>
            <Recents />
            {awake && <Taskbar />}
            {setup && <SetupWindow>{setup}</SetupWindow>}
            {!setup && awake && <CallStrip top={metrics.statusBar} />}
            {awake && <HeadsUp />}
            {!setup && <EdgeBack screen={screen} />}
            {!setup && <LockScreen />}
            {!setup && awake && <Shade />}
            {!setup && awake && <Sirens />}
            {metrics.view === 'full' ? <WindowBar /> : <StatusBar />}
            {metrics.view === 'phone' && !setup && awake && <GestureNav />}
            <VolumePanel />
            <SystemOverlays />
            <PowerMenu />
            {!setup && <SkipScreen />}
            <Dimmer />
            <PoweredOff />
            <SeenWatcher />
          </>
        )}
      </div>
    </MetricsContext.Provider>
  );
}
