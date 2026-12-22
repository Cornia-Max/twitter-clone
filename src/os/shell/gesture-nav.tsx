import { useEffect, useRef } from 'react';
import cn from 'clsx';
import { goHome, openApp, openRecents, os, osUi, systemBack } from '../api';
import { tones } from './chrome-tone';
import { useMetrics } from './metrics';
import { keepFocus, NAV_ACTIONS, NavMark } from './nav-buttons';
import { trackPan, usePan } from './pan';
import { drawerPanel } from './panels';
import { stage } from './stage';
import type { Pan } from './pan';

const HOLD_MS = 170;

const atHome = (): boolean => {
  const { recents, shade, drawer } = osUi.get();
  return !os.get().front && !recents && !shade && !drawer;
};

/** The window follows the finger: shrinks, lifts off and moves sideways. */
function lift({ dx, dy }: Pan, id: string): void {
  const { width: w, height: h, radius } = stage;
  const up = Math.max(0, -dy) / h;
  const s = 1 - Math.min(0.62, up * 0.95);
  stage.put(
    id,
    {
      w: w * s,
      h: h * s,
      x: (w * (1 - s)) / 2 + dx * 0.8,
      y: h + Math.min(0, dy) * 0.85 - h * s,
      r: radius + (28 - Math.min(28, radius)) * Math.min(1, up * 8),
      o: 1
    },
    true
  );
}

/** The pill at the bottom: up goes home, up and hold shows recent apps, sideways switches to the previous app. */
export function GestureNav(): React.JSX.Element | null {
  const { navBar, handheld } = useMetrics();
  const { front, theme, buttons } = os.use((s) => ({
    front: s.front,
    theme: s.theme,
    buttons: s.navigation === 'buttons'
  }));
  const { locked, covered, panel } = osUi.use((s) => ({
    locked: s.locked,
    covered: s.recents,
    panel: s.shade || s.drawer
  }));
  const tone = tones.use((s) => (front ? s.byApp[front]?.lightPill : undefined));
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pressedLong = useRef(false);
  const gesture = useRef({ dy: 0, moved: 0, axis: 'y' as 'x' | 'y', app: '' });

  const pan = usePan({
    onStart: ({ axis, dy }) => {
      clearTimeout(press.current);
      if (axis === 'y' && dy > 0) return false;
      const ui = osUi.get();
      const app = !ui.recents && !ui.shade && !ui.drawer ? (os.get().front ?? '') : '';
      if (axis === 'x' && !app) return false;
      gesture.current = { dy: 0, moved: performance.now(), axis, app };
    },
    onMove: (move) => {
      const g = gesture.current;
      const now = performance.now();
      if (Math.abs(move.dy - g.dy) > 5) {
        g.dy = move.dy;
        g.moved = now;
      }
      if (g.axis === 'y' && g.app) lift(move, g.app);
      else if (g.axis === 'x') {
        const { width, full } = stage;
        const x = move.dx > 0 ? move.dx : move.dx * 0.25;
        stage.put(g.app, { ...full, x, w: width - 0.6 }, true);
        const previous = os.get().tasks.find((t) => t.appId !== g.app)?.appId;
        if (previous && move.dx > 0 && stage.has(previous))
          stage.put(previous, { ...full, x: x - width - 16, w: width - 0.6 });
      } else if (atHome()) drawerPanel.pull(0, -move.dy);
    },
    onEnd: (move, cancelled) => {
      const g = gesture.current;
      const resting = performance.now() - g.moved > HOLD_MS;
      if (g.axis === 'x') {
        const previous = os.get().tasks.find((t) => t.appId !== g.app)?.appId;
        if (!cancelled && previous && (move.dx > stage.width * 0.3 || move.vx > 0.5))
          return openApp(previous);
        if (previous && stage.has(previous)) stage.hide(previous);
        return stage.restore(g.app);
      }
      if (!g.app && atHome()) {
        if (!resting || -move.dy < 50) return drawerPanel.release(cancelled ? -1 : -move.vy);
        drawerPanel.settle(false);
        return openRecents();
      }
      if (cancelled || (-move.dy < 24 && move.vy > -0.3)) return g.app ? stage.restore(g.app) : undefined;
      if (resting && -move.dy > 50) return openRecents();
      goHome();
    }
  });
  useEffect(() => () => clearTimeout(press.current), []);

  if (locked || navBar === '0px') return null;
  const light = panel ? theme === 'dark' : covered || !front ? true : (tone ?? theme === 'dark');
  if (buttons)
    return (
      <div
        className={cn(
          'absolute inset-x-0 bottom-0 z-[61] flex justify-around px-7 transition-colors',
          light ? 'text-white' : 'text-[#1c1b1f]'
        )}
        style={{ height: navBar }}
      >
        {NAV_ACTIONS.map(({ id, label, run }) => (
          <button
            key={id}
            aria-label={label}
            className='grid h-12 w-20 place-items-center rounded-full outline-[var(--accent)] focus-visible:outline-2 active:bg-neutral-500/25'
            onMouseDown={keepFocus}
            onClick={run}
          >
            <NavMark id={id} size={20} />
          </button>
        ))}
      </div>
    );
  return (
    <button
      aria-label='Home. Press and hold for recent apps'
      className='group absolute inset-x-0 bottom-0 z-[61] flex touch-none items-end justify-center outline-none'
      style={{ height: navBar }}
      onPointerDown={(event) => {
        clearTimeout(press.current);
        pressedLong.current = false;
        press.current = setTimeout(() => {
          pressedLong.current = true;
          navigator.vibrate?.(12);
          openRecents();
        }, 480);
        pan.onPointerDown(event);
      }}
      onPointerUp={() => clearTimeout(press.current)}
      onPointerCancel={() => clearTimeout(press.current)}
      onContextMenu={(event) => {
        event.preventDefault();
        openRecents();
      }}
      onClick={() => !pressedLong.current && goHome()}
    >
      <span
        className={cn(
          'h-[4.5px] w-[108px] rounded-full transition-[background-color,width] duration-200 group-hover:w-[124px] group-focus-visible:outline-2 group-focus-visible:outline-offset-4 group-focus-visible:outline-[var(--accent)]',
          light ? 'bg-white' : 'bg-[#1c1b1f]'
        )}
        style={{ marginBottom: handheld ? 'calc(9px + env(safe-area-inset-bottom) * 0.7)' : 9 }}
      />
    </button>
  );
}

const EDGE = 16;
const FIRE = 42;

/** Swipe in from either side for Back, with Android's arrow bubble. */
export function EdgeBack({ screen }: { screen: HTMLElement | null }): React.JSX.Element | null {
  const bubble = useRef<HTMLDivElement>(null);
  const usable = osUi.use((s) => !s.locked);
  const { handheld } = useMetrics();

  useEffect(() => {
    if (!screen || !usable) return;
    const down = (event: PointerEvent): void => {
      const box = screen.getBoundingClientRect();
      const x = (event.clientX - box.left) / stage.scale;
      const y = (event.clientY - box.top) / stage.scale;
      const side = x < EDGE ? 1 : x > stage.width - EDGE ? -1 : 0;
      if (!side || y < 46 || y > stage.height - 30) return;
      // On the launcher the edges belong to its pages.
      const { front } = os.get();
      if (!front && !osUi.get().shade && !osUi.get().drawer) return;
      const draw = (pull: number): void => {
        const el = bubble.current;
        if (!el) return;
        const reach = Math.min(1, pull / FIRE);
        el.style.opacity = String(reach);
        el.style.left = side > 0 ? '0' : '';
        el.style.right = side < 0 ? '0' : '';
        el.style.transform = `translate(${side * (reach * 26 - 24)}px, ${y - 22}px) scale(${0.7 + reach * 0.3}) ${side < 0 ? 'scaleX(-1)' : ''}`;
        el.dataset.ready = String(pull > FIRE);
      };
      trackPan(event, {
        onStart: ({ axis, dx }) => {
          if (axis !== 'x' || Math.sign(dx) !== side) return false;
          getSelection()?.removeAllRanges();
        },
        onMove: ({ dx }) => draw(Math.max(0, dx * side)),
        onEnd: ({ dx, vx }, cancelled) => {
          draw(0);
          if (!cancelled && (dx * side > FIRE || vx * side > 0.6)) systemBack();
        }
      });
    };
    screen.addEventListener('pointerdown', down, true);
    return () => screen.removeEventListener('pointerdown', down, true);
  }, [screen, usable]);

  if (!usable) return null;
  return (
    <>
      <div
        ref={bubble}
        aria-hidden
        className='pointer-events-none absolute top-0 z-[59] grid h-11 w-11 place-items-center rounded-full bg-neutral-800 text-white opacity-0 data-[ready=true]:bg-[var(--accent)] data-[ready=true]:text-[var(--on-accent)]'
      >
        <svg viewBox='0 0 24 24' width='20' height='20' fill='none' stroke='currentColor' strokeWidth='2.4'>
          <path d='M14.5 6l-6 6 6 6' strokeLinecap='round' strokeLinejoin='round' />
        </svg>
      </div>
      {handheld && <TouchEdges />}
    </>
  );
}

/**
 * On touch screens the browser would scroll the app instead of letting us see the swipe, so thin strips opt out of
 * native panning there. A plain tap goes through to whatever is underneath.
 */
function TouchEdges(): React.JSX.Element | null {
  const front = os.use((s) => s.front);
  if (!front) return null;
  const passOn = (event: React.MouseEvent<HTMLDivElement>): void => {
    const strip = event.currentTarget;
    const below = document.elementsFromPoint(event.clientX, event.clientY).find((el) => el !== strip);
    if (below instanceof HTMLElement) below.click();
    else below?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };
  return (
    <>
      {['left-0', 'right-0'].map((side) => (
        <div
          key={side}
          aria-hidden
          className={cn('absolute top-20 bottom-20 z-[45] w-3 touch-none', side)}
          onClick={passOn}
        />
      ))}
    </>
  );
}
