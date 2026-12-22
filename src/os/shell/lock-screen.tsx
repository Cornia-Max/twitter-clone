import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { animate, AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion';
import { Camera, ChevronUp, LockKeyhole, Wallet } from 'lucide-react';
import { player } from '@/world/player';
import { BrandLogo } from '@/ui/brand-logo';
import { getApp, isInstalled, openApp, os, osUi } from '../api';
import { accentVars, Wallpaper } from '../wallpapers';
import { eventLine, useNextEvent } from './launcher/at-a-glance';
import { whenUnlocked } from './lock';
import { useMetrics } from './metrics';
import { NotificationCard } from './notification-card';
import { dismiss, openNotification, useNotificationGroups } from './notifications';
import { usePan } from './pan';
import { PinPad } from './pin-pad';
import { calm } from './stage';
import { clockDate, clockTime, useMinute } from './time';
import { UpdateStrip } from './update-strip';
import { SkyIcon, useWeather } from './weather';

function DateLine({ className, stacked }: { className?: string; stacked?: boolean }): React.JSX.Element {
  const now = useMinute();
  const event = useNextEvent();
  const { weather, temperature } = useWeather();
  return (
    <div
      className={cn(
        'flex flex-col font-medium',
        stacked ? 'gap-0.5 text-[14px]' : 'gap-1 text-[16px]',
        className
      )}
    >
      <span className={cn('flex', stacked ? 'flex-col gap-0.5' : 'items-center gap-2')}>
        {clockDate(now)}
        {weather && (
          <span className='flex items-center gap-1.5'>
            <SkyIcon code={weather.code} isDay={weather.isDay} size={stacked ? 17 : 19} />
            {temperature}
          </span>
        )}
      </span>
      {event && (
        <span className='truncate text-[14px] opacity-90'>
          {event.title} · {eventLine(event, now)}
        </span>
      )}
    </div>
  );
}

/** Two stacked lines while the screen is empty, one line at the top once there is something to read. */
function BigClock({ small, wallpaper }: { small: boolean; wallpaper: string }): React.JSX.Element {
  const [hours, minutes] = clockTime(useMinute()).split(/[:.]/);
  // It stands on the picture, which is dark in both themes.
  const colour = accentVars(wallpaper, 'dark');
  if (small)
    return (
      <span
        style={colour}
        className='text-[56px] leading-none font-medium text-[var(--accent)] tracking-[-0.02em] tabular-nums'
      >
        {hours}:{minutes}
      </span>
    );
  return (
    <span
      aria-label={`${hours}:${minutes}`}
      style={colour}
      className='flex flex-col items-center text-[168px] leading-[0.86] font-medium tracking-[-0.04em] text-[var(--accent)] tabular-nums [@container(height<620px)]:text-[120px]'
    >
      <span aria-hidden>{hours.padStart(2, '0')}</span>
      <span aria-hidden>{minutes}</span>
    </span>
  );
}

function Shortcut({
  appId,
  icon,
  label
}: {
  appId: string;
  icon: React.ReactNode;
  label: string;
}): React.JSX.Element {
  const { starting } = useMetrics();
  if (starting || !getApp(appId) || !isInstalled(appId)) return <span className='h-14 w-14' />;
  return (
    <button
      aria-label={label}
      className='grid h-14 w-14 place-items-center rounded-full bg-black/30 text-white outline-white backdrop-blur-md hover:bg-black/45 focus-visible:outline-2'
      onClick={() => whenUnlocked(() => openApp(appId))}
    >
      {icon}
    </button>
  );
}

/** Swipe up (or press anything that says so) to unlock; PIN first when one is set. */
function LockedScreen(): React.JSX.Element {
  const { wallpaper, theme } = os.use((s) => ({ wallpaper: s.wallpaper, theme: s.theme }));
  const entering = osUi.use((s) => Boolean(s.unlocking));
  const hasPin = player.use((s) => Boolean(s.me?.pin));
  const groups = useNotificationGroups();
  const { statusBar, view } = useMetrics();
  const y = useMotionValue(0);
  const faded = useTransform(y, [-260, 0], [0, 1]);
  const root = useRef<HTMLElement>(null);
  const asleep = osUi.use((s) => s.asleep);

  useEffect(() => {
    if (!asleep && !entering) root.current?.focus({ preventScroll: true });
  }, [asleep, entering]);

  const pan = usePan({
    onStart: ({ axis, dy }) => axis === 'y' && dy < 0 && !osUi.get().unlocking,
    onMove: ({ dy }) => y.set(Math.min(0, dy)),
    onEnd: ({ dy, vy }) => {
      if (dy < -120 || vy < -0.45) {
        whenUnlocked();
        // Under the PIN pad the lock screen waits in place.
        setTimeout(() => y.set(0), 260);
      } else animate(y, 0, { type: 'spring', stiffness: 420, damping: 36 });
    }
  });

  return (
    <motion.section
      ref={root}
      tabIndex={-1}
      aria-label='Lock screen'
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || !['Enter', ' ', 'ArrowUp'].includes(event.key)) return;
        event.preventDefault();
        whenUnlocked();
      }}
      className={cn('outline-none absolute inset-0 z-[57] overflow-hidden font-google text-white', theme)}
      exit={
        calm()
          ? undefined
          : { y: '-18%', opacity: 0, transition: { duration: 0.24, ease: [0.3, 0, 0.8, 0.15] } }
      }
    >
      <Wallpaper id={wallpaper} />
      <div
        className={cn(
          'absolute inset-0 transition-[background-color,backdrop-filter] duration-200',
          entering && hasPin && 'bg-black/45 backdrop-blur-xl'
        )}
      />
      <motion.div
        {...pan}
        inert={entering && hasPin}
        style={{ y, opacity: entering && hasPin ? 0 : faded, paddingTop: statusBar }}
        className='[container-type:size] absolute inset-0 flex touch-none flex-col select-none [text-shadow:0_1px_4px_rgb(0_0_0/.35)]'
      >
        <div className='grid h-9 place-items-center'>
          <LockKeyhole size={18} aria-label={hasPin ? 'Locked' : 'Not secured'} />
        </div>
        {groups.length ? (
          <div className='mx-auto flex w-full max-w-[520px] items-center gap-4 px-7 pt-2 pb-5'>
            <BigClock small wallpaper={wallpaper} />
            <DateLine stacked className='min-w-0' />
          </div>
        ) : (
          <div className='flex min-h-0 flex-1 flex-col'>
            <DateLine className='px-7 pt-2 @3xl:items-center' />
            <div className='grid min-h-0 flex-1 place-items-center'>
              <BigClock small={false} wallpaper={wallpaper} />
            </div>
          </div>
        )}
        {groups.length > 0 && (
          <div className='no-scrollbar mx-auto flex min-h-0 w-full max-w-[520px] flex-1 flex-col gap-2 overflow-y-auto px-4 [text-shadow:none]'>
            {groups.map((group) => (
              <NotificationCard
                key={group.appId}
                group={group}
                onOpen={openNotification}
                onDismiss={dismiss}
              />
            ))}
          </div>
        )}
        <UpdateStrip locked className='pt-3 [text-shadow:none]' />
        <div className='flex shrink-0 items-end justify-between px-7 pt-3 pb-5'>
          <Shortcut appId='wallet' label='Wallet' icon={<Wallet size={23} />} />
          <button
            className={cn(
              'flex flex-col items-center gap-0.5 rounded-xl px-4 pb-1 text-[14px] font-medium outline-white focus-visible:outline-2',
              view !== 'phone' && 'pb-3'
            )}
            onClick={() => whenUnlocked()}
          >
            <ChevronUp size={20} className='motion-safe:animate-[bounce_2.2s_ease-in-out_3]' aria-hidden />
            Swipe up to open
          </button>
          <Shortcut appId='camera' label='Camera' icon={<Camera size={23} />} />
        </div>
      </motion.div>
      {entering && hasPin && <PinPad />}
    </motion.section>
  );
}

/** Display off: the dim always-on clock of a Pixel. Any press wakes it. */
function Asleep(): React.JSX.Element {
  const now = useMinute();
  const groups = useNotificationGroups();
  const [hours, minutes] = clockTime(now).split(/[:.]/);
  return (
    <motion.button
      autoFocus
      aria-label={`${hours}:${minutes}. Display is off. Press to wake`}
      className='absolute inset-0 z-[66] flex flex-col items-center justify-center gap-5 bg-black font-google text-neutral-400 outline-none'
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={() => osUi.set((s) => void (s.asleep = false))}
    >
      <span className='flex flex-col items-center text-[150px] leading-[0.86] font-light tracking-[-0.04em] tabular-nums'>
        <span>{hours.padStart(2, '0')}</span>
        <span>{minutes}</span>
      </span>
      <span className='text-[15px]'>{clockDate(now)}</span>
      <span className='flex h-5 items-center gap-3'>
        {groups.slice(0, 5).map((g) => (
          <BrandLogo key={g.appId} brand={g.brand} size={17} mono />
        ))}
      </span>
    </motion.button>
  );
}

export function LockScreen(): React.JSX.Element {
  const { locked, asleep } = osUi.use((s) => ({ locked: s.locked, asleep: s.asleep }));
  return (
    <>
      <AnimatePresence>{locked && <LockedScreen key='locked' />}</AnimatePresence>
      <AnimatePresence>{asleep && <Asleep key='asleep' />}</AnimatePresence>
    </>
  );
}
