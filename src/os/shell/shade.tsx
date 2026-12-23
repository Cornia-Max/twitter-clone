import { useState } from 'react';
import cn from 'clsx';
import { AnimatePresence, motion, useTransform } from 'framer-motion';
import {
  BatteryPlus,
  Bell,
  Bluetooth,
  BluetoothOff,
  ChevronDown,
  CircleMinus,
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
import { replyTimeInWords, setHurried, useMessagesOnTheWay, useNotReadYet, useReplyTime } from '@/world/pace';
import { getApp, hasMobile, openApp, os, osUi, setMode, wifiState } from '../api';
import { useMetrics } from './metrics';
import { NotificationCard } from './notification-card';
import { dismiss, openNotification, useNotificationGroups } from './notifications';
import { whenUnlocked } from './lock';
import { usePan } from './pan';
import { shadePanel, usePanel } from './panels';
import { Slider } from './slider';
import { playSound } from './sound';

const flip = (key: string): void => os.set((s) => void (s.quick[key] = !s.quick[key]));
const closeShade = (): void => osUi.set((s) => void (s.shade = false));

interface TileProps {
  label: string;
  /** Only when the name does not say it all. */
  detail?: string;
  on: boolean;
  icon: React.ReactNode;
  disabled?: boolean;
  onClick: () => void;
  /** The page of the settings that has more. Then the icon switches, and the rest of the tile leads there. */
  page?: string;
  /** Filled as a whole when on, like the internet tile. */
  whole?: boolean;
}

const openSettings = (path: string): void =>
  whenUnlocked(() => {
    closeShade();
    openApp('settings', path);
  });

const SOFT =
  'bg-[color-mix(in_oklab,var(--accent)_7%,#fff)] text-neutral-900 dark:bg-[color-mix(in_oklab,var(--accent)_14%,#0b0b14)] dark:text-[#e6e7f2]';
const RING = 'outline-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2';

function Tile({ label, detail, on, icon, disabled, onClick, page, whole }: TileProps): React.JSX.Element {
  const text = (
    <span className='min-w-0 flex-1'>
      <span className='block truncate text-[15px] leading-5 font-medium'>{label}</span>
      {detail && <span className='block truncate text-[12.5px] leading-4 opacity-80'>{detail}</span>}
    </span>
  );
  const shape =
    'flex h-[72px] min-w-0 items-center text-left transition-[background-color,border-radius,scale] duration-200';
  if (page && !whole)
    return (
      <div className={cn(shape, SOFT, 'rounded-[28px] pl-2')}>
        <button
          aria-label={label}
          aria-pressed={on}
          onClick={onClick}
          className={cn(
            'grid h-14 w-14 shrink-0 place-items-center transition-[background-color,border-radius] duration-200',
            RING,
            on
              ? 'rounded-[18px] bg-[var(--accent)] text-[var(--on-accent)]'
              : 'rounded-full bg-black/6 dark:bg-white/14'
          )}
        >
          {icon}
        </button>
        <button
          aria-label={`${label} settings`}
          onClick={() => openSettings(page)}
          className={cn('flex h-full min-w-0 flex-1 items-center rounded-[24px] pr-2 pl-2.5 text-left', RING)}
        >
          {text}
        </button>
      </div>
    );
  return (
    <button
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      onContextMenu={(event) => {
        if (!page) return;
        event.preventDefault();
        openSettings(page);
      }}
      className={cn(
        shape,
        RING,
        'gap-4 px-5 active:scale-[.97] disabled:opacity-45',
        on ? 'rounded-[20px] bg-[var(--accent)] text-[var(--on-accent)]' : cn(SOFT, 'rounded-[28px]')
      )}
    >
      <span className='shrink-0'>{icon}</span>
      {text}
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
  const unanswered = useNotReadYet();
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

  const wifi = wifiState({ quick, cut });
  const mobile = hasMobile({ quick, cut });
  const tiles: (TileProps & { key: string })[] = [
    {
      key: 'internet',
      label: wifi === 'on' || wifi === 'dead' ? 'Home' : 'Internet',
      detail:
        wifi === 'dead'
          ? 'No internet'
          : wifi === 'on'
            ? undefined
            : mobile
              ? 'Mobile data'
              : quick.airplane
                ? 'Unavailable'
                : 'No service',
      on: quick.wifi,
      icon: quick.wifi ? <Wifi size={24} /> : <WifiOff size={24} />,
      onClick: () => flip('wifi'),
      page: '/network',
      whole: true
    },
    {
      key: 'hurry',
      label: 'Speed up',
      detail: onTheWay
        ? `${onTheWay} on the way`
        : unanswered
          ? `${unanswered} not answered yet`
          : replyTimeInWords(replyTime),
      on: replyTime !== null,
      icon: <FastForward size={24} />,
      onClick: () => setHurried(replyTime === null),
      page: '/time'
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
      on: quick.bluetooth,
      icon: quick.bluetooth ? <Bluetooth size={24} /> : <BluetoothOff size={24} />,
      onClick: () => flip('bluetooth'),
      page: '/devices'
    },
    {
      key: 'dnd',
      label: quick.dnd ? 'Do Not Disturb' : 'Modes',
      detail: quick.dnd ? 'On' : undefined,
      on: quick.dnd,
      icon: <CircleMinus size={24} />,
      onClick: () => flip('dnd'),
      page: '/dnd'
    },
    {
      key: 'dark',
      label: 'Dark theme',
      on: theme === 'dark',
      icon: <Moon size={24} />,
      onClick: () => os.set((s) => void (s.theme = s.theme === 'dark' ? 'light' : 'dark'))
    },
    {
      key: 'battery',
      label: 'Battery Saver',
      detail: quick.battery ? 'Less motion' : undefined,
      on: quick.battery,
      icon: <BatteryPlus size={24} />,
      onClick: () => flip('battery')
    },
    {
      key: 'airplane',
      label: 'Airplane mode',
      on: quick.airplane,
      icon: <Plane size={24} />,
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
        icon: mode === 'wide' ? <TabletSmartphone size={24} /> : <Smartphone size={24} />,
        onClick: () => view(mode === 'wide' ? 'phone' : 'wide')
      },
      {
        key: 'window',
        label: 'Full window',
        detail: front ? (getApp(front)?.name ?? '') : 'Open an app first',
        on: mode === 'full',
        icon: <AppWindow size={24} />,
        disabled: !front,
        onClick: () => view(mode === 'full' ? os.get().beforeFull : 'full')
      }
    );
  else if (document.fullscreenEnabled)
    tiles.push({
      key: 'fullscreen',
      label: 'Hide browser',
      on: fullscreen,
      icon: <Maximize size={24} />,
      onClick: () => {
        toggleFullscreen();
        setFullscreen(!fullscreen);
      }
    });

  return (
    <div className='flex flex-col gap-2'>
      {expanded && (
        <Slider
          label='Display brightness'
          className='mb-1 h-12 rounded-full'
          value={brightness}
          min={0.1}
          icon={<Sun size={20} />}
          onChange={(value) => os.set((s) => void (s.brightness = value))}
        />
      )}
      <div className='grid grid-cols-2 gap-2'>
        {(expanded ? tiles : tiles.slice(0, 4)).map(({ key, ...tile }) => (
          <Tile key={key} {...tile} />
        ))}
      </div>
      {expanded && (
        <Slider
          label='Volume'
          className='mt-1 h-12 rounded-full'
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
  className = 'h-11 w-11'
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  className?: string;
}): React.JSX.Element {
  return (
    <button
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        'grid place-items-center rounded-full hover:brightness-95 dark:hover:brightness-125',
        SOFT,
        RING,
        className
      )}
    >
      {children}
    </button>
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

  const all = groups.flatMap((g) => g.items.filter((i) => !i.ongoing).map((i) => i.id));
  const wide = view !== 'phone';
  return (
    <motion.section
      aria-label='Notification shade'
      className={cn('absolute inset-0 z-[58] font-google', theme)}
      style={{ opacity: shadePanel.progress }}
    >
      <div className='absolute inset-0 bg-[color-mix(in_oklab,color-mix(in_oklab,var(--accent)_16%,#eceef6)_90%,transparent)] backdrop-blur-2xl dark:bg-[color-mix(in_oklab,color-mix(in_oklab,var(--accent)_26%,#07081a)_90%,transparent)]' />
      <motion.div
        {...pan}
        className='thin-scrollbar relative h-full touch-pan-down overflow-y-auto overscroll-contain px-4 pb-10'
        style={{ y, paddingTop: `calc(${statusBar} + 6px)` }}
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
            <QuickSettings expanded={expanded || wide} />
            <div className={cn('flex items-center justify-between', !(expanded || wide) && '-my-1.5')}>
              {(expanded || wide) && (
                <RoundButton label='Settings' onClick={() => openSettings('/')}>
                  <Settings size={20} />
                </RoundButton>
              )}
              {!wide && (
                <button
                  aria-expanded={expanded}
                  aria-label={expanded ? 'Fewer quick settings' : 'All quick settings'}
                  className='mx-auto grid h-8 w-24 place-items-center rounded-full text-neutral-800 outline-[var(--accent)] hover:bg-neutral-900/10 focus-visible:outline-2 dark:text-neutral-200 dark:hover:bg-white/10'
                  onClick={() => setExpanded(!expanded)}
                >
                  <ChevronDown size={20} className={cn('transition-transform', expanded && 'rotate-180')} />
                </button>
              )}
              {(expanded || wide) && (
                <RoundButton
                  label='Power menu'
                  onClick={() =>
                    osUi.set((s) => {
                      s.shade = false;
                      s.powerMenu = true;
                    })
                  }
                >
                  <Power size={20} />
                </RoundButton>
              )}
            </div>
          </div>
          <div data-blank className={cn('flex flex-col gap-2', !wide && 'pt-2.5')}>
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
                  <NotificationCard
                    group={group}
                    onOpen={openNotification}
                    onDismiss={dismiss}
                    first={i === 0}
                  />
                </motion.div>
              ))}
            </AnimatePresence>
            {!groups.length && (
              <p
                data-blank
                className='py-7 text-center text-[14px] font-medium text-neutral-700 dark:text-neutral-300'
              >
                No notifications
              </p>
            )}
            <div className='flex gap-2'>
              <RoundButton
                label='Notification history'
                className='h-12 w-[68px]'
                onClick={() => openSettings('/notifications/history')}
              >
                <History size={19} />
              </RoundButton>
              {all.length > 0 ? (
                <button
                  className={cn(
                    'h-12 flex-1 rounded-full text-[15px] font-medium hover:brightness-95 dark:hover:brightness-125',
                    SOFT,
                    RING
                  )}
                  onClick={() => {
                    dismiss(all);
                    closeShade();
                  }}
                >
                  Clear all
                </button>
              ) : (
                <span data-blank className='flex-1' />
              )}
              <RoundButton
                label='Notification settings'
                className='h-12 w-[68px]'
                onClick={() => openSettings('/notifications')}
              >
                <span className='relative'>
                  <Bell size={19} fill='currentColor' />
                  <Settings size={11} strokeWidth={3} className='absolute -top-1.5 -right-2' />
                </span>
              </RoundButton>
            </div>
          </div>
        </div>
      </motion.div>
    </motion.section>
  );
}
