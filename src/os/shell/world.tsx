import { lazy, Suspense, useEffect, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { bootWorld, runtimeState } from '@/kernel/world';
import { player } from '@/world/player';
import { getApp, openApp, os, osUi, registerModules } from '../api';
import { followSupply } from '../connection';
import { BENCH } from '../dev';
import { startBrowserBack } from './browser-back';
import { BootScreen } from './boot';
import { Device } from './device';
import { prepareHome } from './first-boot';
import { startSounds } from './sound';
import { calm } from './stage';
import type { ModuleDef } from '@/contracts/module';

const Onboarding = lazy(() => import('@/onboarding'));

const STEAL = 'mirrorworld:steal';
/** The boot animation is worth seeing once, not waiting for. */
const MIN_BOOT_MS = 900;

/** Takes the world over from the other tab. A tab that ran before reloads first: its copy of the world is outdated. */
function takeOver(ranBefore: boolean, modules: ModuleDef[]): void {
  if (!ranBefore) return void bootWorld(modules, { steal: true });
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

interface WorldProps {
  modules: ModuleDef[];
  /** Runs after the world is up and before the phone shows (workbench). */
  prepare?: () => void | Promise<void>;
}

/** Boots the world and shows the phone it is lived through. */
export function World({ modules, prepare }: WorldProps): React.JSX.Element {
  const phase = runtimeState.use((s) => s.phase);
  const [ready, setReady] = useState(false);
  const [setup, setSetup] = useState(false);
  const quiet = os.use((s) => s.quick.battery);

  useEffect(() => {
    if (phase !== 'cold') return;
    registerModules(modules);
    const steal = sessionStorage.getItem(STEAL) === '1';
    sessionStorage.removeItem(STEAL);
    void bootWorld(modules, { steal });
    // The world starts once per page; `phase` guards against a second start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase !== 'running' || ready) return;
    let gone = false;
    const shown = performance.now();
    void (async () => {
      prepareHome();
      await prepare?.();
      const wait = calm() ? 0 : Math.max(0, MIN_BOOT_MS - (performance.now() - shown));
      await new Promise((resolve) => setTimeout(resolve, wait));
      if (gone) return;
      setSetup(!player.get().me?.setupComplete);
      setReady(true);
      if (BENCH) Object.assign(window, { __world: (await import('../bench')).devHandle });
    })();
    return () => void (gone = true);
  }, [phase, ready, prepare]);

  useEffect(() => {
    if (!ready || setup) return;
    const stops = [startBrowserBack(), startSounds(), followSupply()];
    return () => stops.forEach((stop) => stop());
  }, [ready, setup]);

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
      </BootScreen>
    );
  if (!ready) return <BootScreen />;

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
        setup={
          setup ? (
            <Suspense fallback={<div className='h-full bg-black' />}>
              <Onboarding onDone={finish} />
            </Suspense>
          ) : undefined
        }
      />
    </MotionConfig>
  );
}
