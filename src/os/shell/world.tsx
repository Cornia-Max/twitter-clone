import { lazy, Suspense, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { startFromCopy } from '@/kernel/keep';
import { spareInfo } from '@/kernel/spare';
import { bootWorld, runtimeState } from '@/kernel/world';
import { here } from '@/world/here';
import { player } from '@/world/player';
import { getApp, openApp, os, osUi, registerModules } from '../api';
import { followSupply } from '../connection';
import { BENCH } from '../dev';
import { followHome } from '../phone-zone';
import { startBrowserBack } from './browser-back';
import { BootScreen } from './boot';
import { Device } from './device';
import { prepareHome } from './first-boot';
import { startSounds } from './sound';
import { calm } from './stage';
import { buildId, installed, isInstalling, update } from './updates';
import type { ModuleDef } from '@/contracts/module';

const loadOnboarding = () => import('@/onboarding');
const Onboarding = lazy(loadOnboarding);

// Before the first module looks at the time: the saved player is there earlier than any of them.
// Away from home it shows the time of the place it is in.
followHome(
  () => here.get().timezone ?? player.get().me?.home.timezone,
  (listener) => {
    const stops = [player.subscribe(listener), here.subscribe(listener)];
    return () => stops.forEach((stop) => stop());
  }
);

const STEAL = 'mirrorworld:steal';
/** The boot animation is worth seeing on a new phone, and not worth waiting for after that. */
const MIN_BOOT_MS = 900;
const INSTALLING = 'Installing the new version';

type Source = ModuleDef[] | (() => Promise<ModuleDef[]>);

const register = (defs: ModuleDef[]): ModuleDef[] => {
  registerModules(defs);
  return defs;
};

let onScreen = (): void => undefined;
/** Unpacking the modules keeps a slow phone busy for a while, so the first picture goes before them. */
const shown = new Promise<void>((resolve) => (onScreen = resolve));

const boot = (source: Source, steal: boolean): Promise<void> =>
  bootWorld(Array.isArray(source) ? register(source) : () => shown.then(source).then(register), {
    steal,
    build: buildId()
  });

/** Takes the world over from the other tab. A tab that ran before reloads first: its copy of the world is outdated. */
function takeOver(ranBefore: boolean, modules: Source): void {
  if (!ranBefore) return void boot(modules, true);
  sessionStorage.setItem(STEAL, '1');
  location.reload();
}

const BootButton = ({ label, onClick }: { label: string; onClick: () => void }): React.JSX.Element => (
  <button
    autoFocus
    className='mt-6 rounded-full bg-white px-6 py-2.5 text-[15px] font-medium text-black outline-offset-4 outline-white hover:bg-neutral-200 focus-visible:outline-2'
    onClick={onClick}
  >
    {label}
  </button>
);

/** For a database that stays broken however often the page is loaded. */
function CopyButton(): React.JSX.Element | null {
  const [copy] = useState(() => spareInfo('now'));
  if (!copy) return null;
  return (
    <button
      className='mt-3 rounded-full px-6 py-2.5 text-[15px] font-medium text-white outline-offset-4 outline-white hover:bg-white/10 focus-visible:outline-2'
      onClick={startFromCopy}
    >
      Use the copy from {new Date(copy.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
    </button>
  );
}

interface WorldProps {
  /** A function loads them while the phone already shows its lock screen. */
  modules: Source;
  /** Runs after the world is up and before the phone shows (workbench). */
  prepare?: () => void | Promise<void>;
}

/** Boots the world and shows the phone it is lived through. */
export function World({ modules, prepare }: WorldProps): React.JSX.Element {
  const phase = runtimeState.use((s) => s.phase);
  /** The phone is on the screen. */
  const [ready, setReady] = useState(false);
  /** The apps are there and the world is going on. */
  const [awake, setAwake] = useState(false);
  const [setup, setSetup] = useState(false);
  const quiet = os.use((s) => s.quick.battery);
  const { installing, filing } = update.use((s) => ({ installing: s.installing, filing: s.filing }));
  /** This page came up because the phone installed a newer version of itself. */
  const [arriving] = useState(isInstalling);

  useEffect(() => {
    if (phase !== 'cold') return;
    const steal = sessionStorage.getItem(STEAL) === '1';
    sessionStorage.removeItem(STEAL);
    void boot(modules, steal);
    // The world starts once per page; `phase` guards against a second start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'running' || awake) return;
    void (async () => {
      prepareHome();
      await prepare?.();
      setAwake(true);
      installed();
      if (BENCH) Object.assign(window, { __world: (await import('../bench')).devHandle });
    })();
  }, [phase, awake, prepare]);

  const showable = awake || (phase === 'waking' && !prepare);
  useEffect(() => {
    if (!showable || ready) return;
    const fresh = !player.get().me?.setupComplete;
    // Its first page needs no app, so it comes before them, on a slow line too.
    if (fresh) void loadOnboarding().catch(() => undefined);
    const wait = !fresh || calm() ? 0 : Math.max(0, MIN_BOOT_MS - performance.now());
    const timer = setTimeout(() => {
      setSetup(fresh);
      setReady(true);
    }, wait);
    return () => clearTimeout(timer);
  }, [showable, ready]);

  useEffect(() => {
    if (!ready && !prepare) return;
    const painted = (): void => {
      // Two frames later it is on the screen; a tab in the background paints nothing.
      if (document.hidden) onScreen();
      else requestAnimationFrame(() => requestAnimationFrame(onScreen));
    };
    if (setup) void loadOnboarding().then(painted, painted);
    else painted();
  }, [ready, setup, prepare]);

  useEffect(() => {
    if (!awake || !ready || setup) return;
    const stops = [startSounds(), followSupply()];
    return () => stops.forEach((stop) => stop());
  }, [awake, ready, setup]);

  useEffect(() => (ready && (awake || setup) ? startBrowserBack() : undefined), [awake, ready, setup]);

  if (phase === 'elsewhere')
    return (
      <BootScreen note='This world is running in another tab. It can only run in one place at a time.'>
        <BootButton label='Use here' onClick={() => takeOver(ready, modules)} />
      </BootScreen>
    );
  if (phase === 'unreadable')
    return (
      <BootScreen note='Your world could not be read from this browser. Nothing was changed.'>
        <BootButton label='Try again' onClick={() => location.reload()} />
        <CopyButton />
      </BootScreen>
    );
  if (phase === 'unreachable')
    return (
      <BootScreen note='The phone could not be loaded. Check your internet connection. Your world is safe in this browser.'>
        <BootButton label='Try again' onClick={() => location.reload()} />
      </BootScreen>
    );
  if (!ready) return <BootScreen note={arriving ? INSTALLING : undefined} />;

  const finish = (): void => {
    if (!player.get().me?.setupComplete) return;
    osUi.set((s) => void (s.locked = s.asleep = false));
    prepareHome();
    // X is the main app: the phone opens on it, and leaving it reveals the rest.
    if (getApp('x')) openApp('x');
    setSetup(false);
  };
  return (
    <MotionConfig reducedMotion={quiet ? 'always' : 'user'}>
      <Device
        awake={awake}
        setup={
          setup ? (
            <Suspense fallback={<div className='h-full bg-black' />}>
              <Onboarding onDone={finish} />
            </Suspense>
          ) : undefined
        }
      />
      {installing && (
        <div role='status' className='absolute inset-0 z-[90]'>
          <BootScreen note={filing ? 'Saving your world to a file on this phone' : INSTALLING} />
        </div>
      )}
    </MotionConfig>
  );
}
