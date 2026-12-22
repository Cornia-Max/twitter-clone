import { useEffect, useMemo, useRef } from 'react';
import cn from 'clsx';
import { AppWindow, Lock, Smartphone, TabletSmartphone } from 'lucide-react';
import { os, setMode } from '../api';
import { fitPhone, fitSize, fitWide, isHandheld } from './fit';
import { holdPower, pressPower, pressVolume } from './hardware';
import { iconFor, metricsFor } from './metrics';
import { keepFocus, NAV_ACTIONS, NavMark } from './nav-buttons';
import { Screen } from './screen';
import { useViewport } from './viewport';
import type { DeviceMode } from '../api';

const RIM = 3;
const BEZEL = 9;
const RAIL = 76;

/** A key on the edge of the phone. Holding power opens the power menu; holding volume repeats. */
function SideKey({
  label,
  top,
  height,
  onPress,
  onHold,
  repeat
}: {
  label: string;
  top: string;
  height: number;
  onPress: () => void;
  onHold?: () => void;
  repeat?: boolean;
}): React.JSX.Element {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const release = (): void => clearTimeout(timer.current);
  useEffect(() => release, []);
  return (
    <button
      aria-label={label}
      title={label}
      className='group absolute -right-[13px] w-[16px] outline-none'
      style={{ top, height }}
      onMouseDown={keepFocus}
      onPointerDown={() => {
        held.current = false;
        const fire = (): void => {
          held.current = true;
          if (onHold) return onHold();
          onPress();
          timer.current = setTimeout(fire, 110);
        };
        if (onHold || repeat) timer.current = setTimeout(fire, onHold ? 600 : 420);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onClick={() => !held.current && onPress()}
    >
      <span className='absolute inset-y-0 left-0 w-[4px] rounded-r-[3px] bg-linear-to-r from-[#3b3e45] to-[#777b84] transition-[width,background-color] group-hover:w-[6px] group-focus-visible:bg-white group-active:w-[2px]' />
    </button>
  );
}

const MODES: { mode: DeviceMode; label: string; hint: string; icon: React.ReactNode }[] = [
  { mode: 'phone', label: 'Phone', hint: 'Phone', icon: <Smartphone size={19} /> },
  { mode: 'wide', label: 'Unfold', hint: 'Unfold to a tablet', icon: <TabletSmartphone size={19} /> },
  { mode: 'full', label: 'Window', hint: 'Give the open app the whole window', icon: <AppWindow size={19} /> }
];

/** Navigation and display size, next to the device where a mouse finds them. */
function Rail(): React.JSX.Element {
  const { mode, front } = os.use((s) => ({ mode: s.mode, front: s.front }));
  const button =
    'flex w-[60px] flex-col items-center gap-1 rounded-xl py-2 text-[10.5px] leading-none font-medium text-neutral-400 outline-neutral-300 transition-colors hover:bg-white/8 hover:text-neutral-100 focus-visible:outline-2 disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-white/12 aria-pressed:text-white';
  return (
    <nav aria-label='Device controls' className='flex flex-col items-center gap-0.5 font-google select-none'>
      {NAV_ACTIONS.map(({ id, label, run }) => (
        <button key={id} className={button} onMouseDown={keepFocus} onClick={run}>
          <NavMark id={id} size={18} />
          {label}
        </button>
      ))}
      <button className={button} onMouseDown={keepFocus} onClick={pressPower}>
        <Lock size={17} />
        Lock
      </button>
      <span aria-hidden className='my-2 h-px w-8 bg-white/12' />
      {MODES.map(({ mode: value, label, hint, icon }) => (
        <button
          key={value}
          className={button}
          title={value === 'full' && !front ? 'Open an app first' : hint}
          aria-pressed={mode === value}
          disabled={value === 'full' && !front}
          onClick={() => setMode(value)}
        >
          {icon}
          {label}
        </button>
      ))}
    </nav>
  );
}

/** The phone as an object on the desk, or, on a real phone, just its display. */
export function Device({
  awake = true,
  setup
}: {
  /** The apps are loaded. */
  awake?: boolean;
  setup?: React.ReactNode;
}): React.JSX.Element {
  const { width, height, coarse, free } = useViewport();
  const { mode, front, buttons, chosen } = os.use((s) => ({
    chosen: s.size,
    mode: s.mode,
    front: s.front,
    buttons: s.navigation === 'buttons'
  }));
  const handheld = isHandheld(width, height, coarse);
  const view = handheld || setup ? 'phone' : mode === 'full' && !front ? 'phone' : mode;
  const framed = !handheld && view !== 'full';

  const hasSetup = Boolean(setup);
  const short = handheld && height < 520;
  const typing = Boolean(free);
  const edge = 2 * (RIM + BEZEL);
  const margin = height > 900 ? 24 : 12;
  const room = { width: width - 2 * RAIL - edge - 8, height: height - 2 * margin - edge };
  const fit = !framed
    ? { width, height, scale: 1 }
    : view === 'wide'
      ? fitWide({ ...room, width: width - RAIL - edge - 44 })
      : fitPhone(room);
  const size = setup ? 1 : fitSize(chosen, fit.width);
  const icon = short ? 42 : iconFor(view === 'phone' ? fit.width / size : Infinity);
  const metrics = useMemo(
    () => ({
      ...metricsFor(view, handheld, { typing, buttons: buttons && !hasSetup }),
      setup: hasSetup,
      short,
      icon,
      starting: !awake
    }),
    [view, handheld, typing, buttons, hasSetup, short, icon, awake]
  );
  const radius = !framed ? 0 : view === 'wide' ? 30 : 46;

  return (
    <div
      className={cn(
        'relative flex w-full justify-center overflow-hidden',
        framed ? 'h-full items-center' : 'h-dvh items-start',
        framed && 'bg-[radial-gradient(120%_90%_at_50%_0%,#1b1e26_0%,#0d0f14_55%,#07080b_100%)]'
      )}
    >
      {framed && view === 'phone' && <div aria-hidden style={{ width: RAIL }} />}
      <div
        className='relative shrink-0'
        style={
          framed
            ? { zoom: fit.scale, width: fit.width + edge, height: fit.height + edge }
            : { width: '100%', height: free?.height ?? '100dvh', top: free?.top }
        }
      >
        {framed && (
          <div
            aria-hidden
            className='absolute inset-0 bg-linear-150 from-[#8b8f98] via-[#3a3d44] to-[#6c7079] shadow-[0_30px_70px_-10px_rgb(0_0_0/.75),0_6px_18px_rgb(0_0_0/.5)]'
            style={{ borderRadius: radius + BEZEL + RIM }}
          >
            <div className='absolute inset-[2px] bg-[#15171b]' style={{ borderRadius: radius + BEZEL + 1 }} />
            <div className='absolute inset-[3px] bg-black' style={{ borderRadius: radius + BEZEL }} />
          </div>
        )}
        <div className='absolute' style={{ inset: framed ? RIM + BEZEL : 0 }} data-screen>
          <div className='absolute inset-0' style={size === 1 ? undefined : { zoom: size }}>
            <Screen metrics={metrics} radius={radius / size} setup={setup} />
          </div>
          {framed && view === 'phone' && (
            <div
              aria-hidden
              className='pointer-events-none absolute top-[13px] left-1/2 z-10 h-[21px] w-[21px] -translate-x-1/2 rounded-full bg-black shadow-[inset_0_0_0_1.5px_#101114]'
            >
              <span className='absolute top-1/2 left-1/2 h-[9px] w-[9px] -translate-1/2 rounded-full bg-[radial-gradient(circle_at_35%_30%,#33415c,#0a0c12_65%)]' />
            </div>
          )}
        </div>
        {framed && view === 'phone' && (
          <>
            <SideKey label='Power' top='24%' height={62} onPress={pressPower} onHold={holdPower} />
            <SideKey label='Volume up' top='34%' height={56} repeat onPress={() => pressVolume(1)} />
            <SideKey label='Volume down' top='41%' height={56} repeat onPress={() => pressVolume(-1)} />
          </>
        )}
      </div>
      {framed && awake && !setup && (
        <div
          className='grid shrink-0 place-items-center'
          style={{ width: RAIL, marginLeft: view === 'wide' ? 8 : 0 }}
        >
          <Rail />
        </div>
      )}
      {framed && (setup || !awake) && <div aria-hidden style={{ width: RAIL }} />}
    </div>
  );
}
