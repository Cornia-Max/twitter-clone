import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Asterisk, LockKeyhole, Power, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { os, osUi, sleep } from '../api';
import { useMetrics } from './metrics';
import { Slider } from './slider';
import { playSound } from './sound';
import type {} from '@/contracts/emergency';

const showVolume = (): void => osUi.set((s) => void (s.volumeUntil = Date.now() + 2.5 * SECOND));

async function restart(): Promise<void> {
  await Promise.all([slices.flushAll(), vfs.flush()]);
  location.reload();
}

export function pressPower(): void {
  if (osUi.get().off) return void restart();
  if (osUi.get().asleep) return osUi.set((s) => void (s.asleep = false));
  playSound('lock');
  sleep();
}
export const holdPower = (): void =>
  osUi.set((s) => {
    if (s.off) return;
    s.asleep = s.shade = false;
    s.powerMenu = true;
  });
export function pressVolume(step: 1 | -1): void {
  os.set((s) => void (s.volume = Math.round(Math.max(0, Math.min(1, s.volume + step / 15)) * 1000) / 1000));
  showVolume();
  playSound('volume');
}

/** The slim slider that appears next to the volume keys. */
export function VolumePanel(): React.JSX.Element {
  const until = osUi.use((s) => s.volumeUntil);
  const volume = os.use((s) => s.volume);
  const shown = until > Date.now();
  useEffect(() => {
    if (!until) return;
    const timer = setTimeout(
      () => osUi.set((s) => void (s.volumeUntil = 0)),
      Math.max(0, until - Date.now())
    );
    return () => clearTimeout(timer);
  }, [until]);
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          className='absolute top-[24%] right-2.5 z-[63] flex flex-col items-center gap-2 rounded-[30px] bg-white/90 p-1.5 font-google text-neutral-900 shadow-xl backdrop-blur-xl dark:bg-[#26282e]/90 dark:text-white'
          initial={{ x: 70, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 70, opacity: 0 }}
          transition={{ duration: 0.18 }}
        >
          <Slider
            vertical
            label='Volume'
            value={volume}
            className='h-[200px] w-12 rounded-[24px]'
            icon={volume ? <Volume2 size={20} /> : <VolumeX size={20} />}
            onChange={(value) => {
              os.set((s) => void (s.volume = value));
              showVolume();
            }}
            onRelease={() => playSound('volume')}
          />
          <button
            aria-label={volume ? 'Mute' : 'Unmute'}
            className='grid h-10 w-10 place-items-center rounded-full hover:bg-neutral-500/20'
            onClick={() => {
              os.set((s) => void (s.volume = s.volume ? 0 : 0.6));
              showVolume();
            }}
          >
            {volume ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Holding the power key: lock, restart, turn off. */
export function PowerMenu(): React.JSX.Element {
  const open = osUi.use((s) => s.powerMenu);
  const close = (): void => osUi.set((s) => void (s.powerMenu = false));
  const emergency = tryService('emergency');
  const items = [
    ...(emergency
      ? [
          {
            label: 'Emergency',
            icon: <Asterisk size={26} className='text-[#ff8a80]' />,
            run: emergency.openDialler
          }
        ]
      : []),
    {
      label: 'Lockdown',
      icon: <LockKeyhole size={24} />,
      run: () =>
        osUi.set((s) => {
          s.locked = true;
          s.recents = s.drawer = false;
        })
    },
    { label: 'Restart', icon: <RotateCcw size={24} />, run: () => void restart() },
    {
      label: 'Power off',
      icon: <Power size={24} />,
      run: () => osUi.set((s) => void (s.off = s.locked = true))
    }
  ];
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role='dialog'
          aria-modal
          aria-label='Power menu'
          className='absolute inset-0 z-[64] grid place-items-center bg-black/60 font-google backdrop-blur-md'
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={close}
        >
          <div
            className='grid grid-cols-2 gap-x-8 gap-y-6 rounded-[32px] bg-[#1e1f24] p-7 text-white'
            onClick={(e) => e.stopPropagation()}
          >
            {items.map(({ label, icon, run }, i) => (
              <button
                key={label}
                autoFocus={i === 0}
                className='group flex w-[76px] flex-col items-center gap-2.5 text-[13px] outline-none'
                onClick={() => {
                  close();
                  run();
                }}
              >
                <span className='grid h-16 w-16 place-items-center rounded-full bg-white/12 outline-[var(--accent)] group-hover:bg-white/20 group-focus-visible:outline-2 group-active:rounded-[22px]'>
                  {icon}
                </span>
                {label}
              </button>
            ))}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function PoweredOff(): React.JSX.Element | null {
  const off = osUi.use((s) => s.off);
  const { handheld } = useMetrics();
  if (!off) return null;
  return (
    <button
      autoFocus
      className='absolute inset-0 z-[95] flex items-end justify-center bg-black pb-16 font-google text-[13px] text-neutral-600 outline-none'
      onClick={pressPower}
    >
      {handheld ? 'Tap to turn on' : 'Press the power key to turn on'}
    </button>
  );
}

/** Brightness really dims the display; the shade's slider stays readable at its lowest. */
export function Dimmer(): React.JSX.Element | null {
  const brightness = os.use((s) => s.brightness);
  if (brightness >= 0.995) return null;
  return (
    <div
      aria-hidden
      className='pointer-events-none absolute inset-0 z-[90] bg-black'
      style={{ opacity: (1 - brightness) * 0.8 }}
    />
  );
}
