import { useState } from 'react';
import cn from 'clsx';
import { AnimatePresence, motion, useTransform } from 'framer-motion';
import {
  BatteryPlus,
  BellOff,
  Bluetooth,
  BluetoothOff,
  ChevronDown,
  FastForward,
  History,
  Maximize,
  Moon,
  Plane,
  Power,
  Settings,
  Smartphone,
  Sun,
  TabletSmartphone,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  AppWindow
} from 'lucide-react';
import { useSpeed } from '@/kernel/time';
import { replyTimeInWords, setHurried, useMessagesOnTheWay, useReplyTime } from '@/world/pace';
import { getApp, hasMobile, openApp, os, osUi, setMode, wifiState } from '../api';
import { useMetrics } from './metrics';
import { NotificationCard } from './notification-card';
import { dismiss, openNotification, useNotificationGroups } from './notifications';
import { whenUnlocked } from './lock';
import { usePan } from './pan';
import { shadePanel, usePanel } from './panels';
import { Slider } from './slider';
import { playSound } from './sound';
import { clockDate, clockTime, useMinute } from './time';

const flip = (key: string): void => os.set((s) => void (s.quick[key] = !s.quick[key]));
const closeShade = (): void => osUi.set((s) => void (s.shade = false));

interface TileProps {
  label: string;
  detail: string;
  on: boolean;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
}

function Tile({ label, detail, on, icon, disabled, onClick }: TileProps): React.JSX.Element {
  return (
    <button
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'disabled:opacity-45 flex h-[68px] min-w-0 items-center gap-3 px-4 text-left transition-[background-color,border-radius,scale] duration-200 outline-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[.97]',
        on
          ? 'rounded-[22px] bg-[var(--accent)] text-[var(--on-accent)]'
          : 'rounded-[34px] bg-neutral-900/10 text-neutral-900 dark:bg-white/15 dark:text-white'
      )}
    >
      <span className='shrink-0'>{icon}</span>
      <span className='min-w-0'>
        <span className='block truncate text-[14px] leading-[18px] font-medium'>{label}</span>
        <span className='block truncate text-[12px] leading-4 opacity-80'>{detail}</span>
      </span>
    </button>
  );
}

function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

function QuickSettings({ expanded }: { expanded: boolean }): React.JSX.Element {
  const { quick, cut, theme, brightness, volume, mode, front } = os.use((s) => ({
    quick: s.quick,
    cut: s.cut,
    theme: s.theme,
    brightness: s.brightness,
    volume: s.volume,
    mode: s.mode,
    front: s.front
  }));
  const { handheld } = useMetrics();
  const speed = useSpeed();
  const replyTime = useReplyTime();
  const onTheWay = useMessagesOnTheWay();
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));

  const toggleAirplane = (): void =>
    os.set((s) => {
      s.quick.airplane = !s.quick.airplane;
      s.quick.wifi = !s.quick.airplane;
      s.quick.bluetooth = !s.quick.airplane;
    });
  const view = (next: typeof mode): void => {
    whenUnlocked(() => {
      setMode(next);
      closeShade();
    });
  };

  const tiles: (TileProps & { key: string })[] = [
    {
      key: 'internet',
      label: 'Internet',
      detail: {
        on: 'Home',
        dead: 'No internet',
        gone: hasMobile({ quick, cut }) ? 'Mobile data' : 'Unavailable',
        off: hasMobile({ quick, cut }) ? 'Mobile data' : quick.airplane ? 'Unavailable' : 'No service'
      }[wifiState({ quick, cut })],
      on: quick.wifi,
      icon: quick.wifi ? <Wifi size={22} /> : <WifiOff size={22} />,
      onClick: () => flip('wifi')
    },
    {
      key: 'hurry',
      label: 'Speed up',
      detail: onTheWay ? `${onTheWay} on the way` : replyTimeInWords(replyTime),
      on: replyTime !== null,
      icon: <FastForward size={22} />,
      onClick: () => setHurried(replyTime === null)
    },
    {
      key: 'time',
      label: 'Time',
      detail: speed.now > 1 ? `${speed.now} times as fast` : 'Skip ahead',
      on: speed.now > 1,
      icon: <History size={22} className='-scale-x-100' />,
      onClick: () =>
        whenUnlocked(() => {
          closeShade();
          openApp('settings', '/time');
        })
    },
    {
      key: 'bluetooth',
      label: 'Bluetooth',
      detail: quick.bluetooth ? 'On' : 'Off',
      on: quick.bluetooth,
      icon: quick.bluetooth ? <Bluetooth size={22} /> : <BluetoothOff size={22} />,
      onClick: () => flip('bluetooth')
    },
    {
      key: 'dnd',
      label: 'Do Not Disturb',
      detail: quick.dnd ? 'On' : 'Off',
      on: quick.dnd,
      icon: <BellOff size={22} />,
      onClick: () => flip('dnd')
    },
    {
      key: 'dark',
      label: 'Dark theme',
      detail: theme === 'dark' ? 'On' : 'Off',
      on: theme === 'dark',
      icon: <Moon size={22} />,
      onClick: () => os.set((s) => void (s.theme = s.theme === 'dark' ? 'light' : 'dark'))
    },
    {
      key: 'battery',
      label: 'Battery Saver',
      detail: quick.battery ? 'On · Less motion' : 'Off',
      on: quick.battery,
      icon: <BatteryPlus size={22} />,
      onClick: () => flip('battery')
    },
    {
      key: 'airplane',
      label: 'Airplane mode',
      detail: quick.airplane ? 'On' : 'Off',
      on: quick.airplane,
      icon: <Plane size={22} />,
      onClick: toggleAirplane
    }
  ];
  if (!handheld)
    tiles.push(
      {
        key: 'unfold',
        label: mode === 'wide' ? 'Unfolded' : 'Unfold',
        detail: mode === 'wide' ? 'Tap to fold' : 'Tablet size',
        on: mode === 'wide',
        icon: mode === 'wide' ? <TabletSmartphone size={22} /> : <Smartphone size={22} />,
        onClick: () => view(mode === 'wide' ? 'phone' : 'wide')
      },
      {
        key: 'window',
        label: 'Full window',
        detail: front ? (getApp(front)?.name ?? '') : 'Open an app first',
        on: mode === 'full',
        icon: <AppWindow size={22} />,
        disabled: !front,
        onClick: () => view(mode === 'full' ? os.get().beforeFull : 'full')
      }
    );
  else if (document.fullscreenEnabled)
    tiles.push({
      key: 'fullscreen',
      label: 'Hide browser',
      detail: fullscreen ? 'On' : 'Off',
      on: fullscreen,
      icon: <Maximize size={22} />,
      onClick: () => {
        toggleFullscreen();
        setFullscreen(!fullscreen);
      }
    });

  return (
    <div className='flex flex-col gap-2'>
      <Slider
        label='Display brightness'
        className='h-12 rounded-full'
        value={brightness}
        min={0.1}
        icon={<Sun size={20} />}
        onChange={(value) => os.set((s) => void (s.brightness = value))}
      />
      <div className='grid grid-cols-2 gap-2'>
        {(expanded ? tiles : tiles.slice(0, 4)).map(({ key, ...tile }) => (
          <Tile key={key} {...tile} />
        ))}
      </div>
      {expanded && (
        <Slider
          label='Volume'
          className='h-12 rounded-full'
          value={volume}
          icon={volume ? <Volume2 size={20} /> : <VolumeX size={20} />}
          onChange={(value) => os.set((s) => void (s.volume = value))}
          onRelease={() => playSound('volume')}
        />
      )}
    </div>
  );
}

function RoundButton({
  label,
  onClick,
  children,
  expanded
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  expanded?: boolean;
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      aria-expanded={expanded}
      title={label}
      onClick={onClick}
      className='grid h-10 w-10 place-items-center rounded-full bg-neutral-900/10 text-neutral-900 outline-[var(--accent)] hover:bg-neutral-900/15 focus-visible:outline-2 dark:bg-white/15 dark:text-white dark:hover:bg-white/25'
    >
      {children}
    </button>
  );
}

function ShadeHeader(): React.JSX.Element {
  const now = useMinute();
  return (
    <div className='flex items-baseline gap-3 px-2 text-neutral-900 dark:text-white'>
      <span className='text-[28px] leading-9 font-medium tracking-tight'>{clockTime(now)}</span>
      <span className='text-[14px] font-medium opacity-80'>{clockDate(now)}</span>
    </div>
  );
}

/** Quick settings and notifications. Pull again (or press the chevron) for all tiles. */
export function Shade(): React.JSX.Element | null {
  const open = osUi.use((s) => s.shade);
  const theme = os.use((s) => s.theme);
  const { statusBar, view } = useMetrics();
  const showing = usePanel(shadePanel, open);
  const [expanded, setExpanded] = useState(false);
  const groups = useNotificationGroups();
  const y = useTransform(shadePanel.progress, [0, 1], [-46, 0]);
  const pan = usePan({
    onStart: ({ axis, dy }) => axis === 'y' && (dy < 0 || !expanded),
    onMove: ({ dy }) => dy < 0 && shadePanel.pull(1, dy),
    onEnd: ({ dy, vy }) => {
      if (dy > 30) setExpanded(true);
      shadePanel.release(dy < 0 ? vy : 0);
    }
  });
  if (!showing && !open) {
    if (expanded) setExpanded(false);
    return null;
  }

  const all = groups.flatMap((g) => g.items.map((i) => i.id));
  const wide = view !== 'phone';
  return (
    <motion.section
      aria-label='Notification shade'
      className={cn('absolute inset-0 z-[58] font-google', theme)}
      style={{ opacity: shadePanel.progress }}
    >
      <div className='absolute inset-0 bg-[#e6e8ee]/88 backdrop-blur-2xl dark:bg-[#101218]/84' />
      <motion.div
        {...pan}
        className='thin-scrollbar relative h-full touch-pan-down overflow-y-auto overscroll-contain px-3.5 pb-10'
        style={{ y, paddingTop: `calc(${statusBar} + 2px)` }}
        onClick={(e) => (e.target as HTMLElement).dataset.blank !== undefined && closeShade()}
        data-blank
      >
        <div
          data-blank
          className={cn(
            'mx-auto min-h-full',
            wide ? 'grid max-w-[900px] grid-cols-2 items-start gap-5 pt-3' : 'max-w-[480px]'
          )}
        >
          <div className={cn('flex flex-col gap-3', wide && 'order-2')}>
            <ShadeHeader />
            <QuickSettings expanded={expanded || wide} />
            <div className='flex items-center justify-between px-1'>
              <RoundButton
                label='Settings'
                onClick={() =>
                  whenUnlocked(() => {
                    closeShade();
                    openApp('settings');
                  })
                }
              >
                <Settings size={19} />
              </RoundButton>
              {!wide && (
                <button
                  aria-expanded={expanded}
                  aria-label={expanded ? 'Fewer quick settings' : 'All quick settings'}
                  className='grid h-8 w-20 place-items-center rounded-full text-neutral-900 outline-[var(--accent)] hover:bg-neutral-900/10 focus-visible:outline-2 dark:text-white dark:hover:bg-white/10'
                  onClick={() => setExpanded(!expanded)}
                >
                  <ChevronDown size={20} className={cn('transition-transform', expanded && 'rotate-180')} />
                </button>
              )}
              <RoundButton
                label='Power menu'
                onClick={() =>
                  osUi.set((s) => {
                    s.shade = false;
                    s.powerMenu = true;
                  })
                }
              >
                <Power size={19} />
              </RoundButton>
            </div>
          </div>
          <div data-blank className={cn('flex flex-col gap-1.5', !wide && 'pt-3')}>
            <AnimatePresence initial={false}>
              {groups.map((group, i) => (
                <motion.div
                  key={group.appId}
                  layout='position'
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  {group.silent && !groups[i - 1]?.silent && (
                    <p className='px-3 pt-2 pb-1 text-[13px] font-medium text-neutral-700 dark:text-neutral-300'>
                      Silent
                    </p>
                  )}
                  <NotificationCard group={group} onOpen={openNotification} onDismiss={dismiss} />
                </motion.div>
              ))}
            </AnimatePresence>
            {all.length ? (
              <div className='flex justify-end pt-1'>
                <button
                  className='rounded-full bg-neutral-900/10 px-4 py-2 text-[13px] font-medium text-neutral-900 outline-[var(--accent)] hover:bg-neutral-900/15 focus-visible:outline-2 dark:bg-white/15 dark:text-white dark:hover:bg-white/25'
                  onClick={() => {
                    dismiss(all);
                    closeShade();
                  }}
                >
                  Clear all
                </button>
              </div>
            ) : (
              <p
                data-blank
                className='py-8 text-center text-[14px] font-medium text-neutral-700 dark:text-neutral-300'
              >
                No notifications
              </p>
            )}
          </div>
        </div>
      </motion.div>
    </motion.section>
  );
}
