import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BrandLogo } from '@/ui/brand-logo';
import { getBrand } from '@/ui/brands';
import { getApp, os, osUi } from '../api';
import { AppSurface, HostedSurface } from '../surface';
import { colourAt, css, isDark, pictureAt, runsAcross, tones } from './chrome-tone';
import { useMetrics } from './metrics';
import { stage } from './stage';

/** Apps kept running in the background, so coming back finds them exactly as they were left. */
const KEEP = 4;
/** Owned by the stage from the first paint on; React never writes these styles again. */
const HIDDEN = { visibility: 'hidden', transformOrigin: '0 0' } as const;

/** First-run setup is not an app but its edges are treated like one's. */
export const SETUP = '~setup';

/** Colours the strips behind the status bar and the pill like the app's own edges. */
function useEdges(id: string, ref: React.RefObject<HTMLDivElement | null>): void {
  const awake = osUi.use((s) => id === SETUP || (!s.recents && !s.locked));
  const { active, path, theme, mode } = os.use((s) => ({
    active: s.front === id || id === SETUP,
    path: s.tasks.find((t) => t.appId === id)?.stack.at(-1),
    theme: s.theme,
    mode: s.mode
  }));

  useEffect(() => {
    const root = ref.current;
    if (!root || !active || !awake) return;
    const manifest = getApp(id)?.chrome;
    const fixed = typeof manifest === 'object' ? manifest : null;
    const read = (): void => {
      const surface = root.querySelector('[data-surface]')?.getBoundingClientRect();
      if (!surface || root.style.transform || document.hidden) return;
      const top = colourAt(root, surface.left + 3, surface.top + 2);
      const right = colourAt(root, surface.right - 3, surface.top + 2);
      const picture = pictureAt(root, surface);
      // The rounded corner of a drawn phone cuts the edge off.
      const bottom =
        colourAt(root, surface.left + 3, surface.bottom - 2) ??
        colourAt(root, surface.left + surface.width / 5, surface.bottom - 2) ??
        top;
      const old = tones.get().byApp[id];
      const next = {
        top: top
          ? right && css(right) !== css(top) && runsAcross(surface)
            ? `linear-gradient(90deg, ${css(top)}, ${css(right)})`
            : css(top)
          : (old?.top ?? fixed?.background ?? ''),
        bottom: bottom ? css(bottom) : (old?.bottom ?? fixed?.background ?? ''),
        lightIcons:
          !!picture ||
          (top
            ? isDark(top)
            : (old?.lightIcons ?? (fixed ? fixed.foreground === 'light' : theme === 'dark'))),
        lightPill: bottom ? isDark(bottom) : (old?.lightPill ?? theme === 'dark'),
        picture
      };
      if (old && JSON.stringify(old) === JSON.stringify(next)) return;
      tones.set((s) => void (s.byApp[id] = next));
    };
    const soon = [60, 250, 440, 540].map((ms) => setTimeout(read, ms));
    const timer = setInterval(read, 700);
    // A banner under the bar moves along with every bit of scrolling; for plain colours the timer is enough.
    let asked = 0;
    const scrolled = (): void => {
      if (!tones.get().byApp[id]?.picture) return;
      asked ||= requestAnimationFrame(() => {
        asked = 0;
        read();
      });
    };
    root.addEventListener('scroll', scrolled, { capture: true, passive: true });
    return () => {
      root.removeEventListener('scroll', scrolled, { capture: true });
      cancelAnimationFrame(asked);
      soon.forEach(clearTimeout);
      clearInterval(timer);
    };
  }, [id, ref, active, awake, path, theme, mode]);
}

/**
 * A banner goes on under the status bar: its upper edge mirrored and out of focus, a little darker so that the clock
 * can be read.
 */
function PictureTop({
  src,
  width,
  height,
  x,
  y,
  bar
}: NonNullable<ReturnType<typeof pictureAt>> & { bar: number | string }): React.JSX.Element {
  return (
    <div aria-hidden className='absolute inset-x-0 top-0 overflow-hidden' style={{ height: bar }}>
      <div
        className='absolute inset-0 -scale-y-100 blur-[5px]'
        style={{
          backgroundImage: `url(${JSON.stringify(src)})`,
          backgroundSize: `${width}px ${height}px`,
          backgroundPosition: `${x}px ${y}px`,
          backgroundRepeat: 'no-repeat'
        }}
      />
      <div className='absolute inset-0 bg-linear-to-b from-black/45 to-black/10' />
    </div>
  );
}

const AppWindow = memo(function AppWindow({ id }: { id: string }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const { statusBar, appBottom, view } = useMetrics();
  const theme = os.use((s) => s.theme);
  const tone = tones.use((s) => s.byApp[id]);
  const app = getApp(id);
  const fallback = theme === 'dark' ? '#0a0a0a' : '#ffffff';
  const fixed = typeof app?.chrome === 'object' ? app.chrome.background : undefined;
  const brand = getBrand(app?.brand);
  useLayoutEffect(() => (ref.current ? stage.register(id, ref.current) : undefined), [id]);
  useEdges(id, ref);

  return (
    <div ref={ref} data-window={id} className='absolute inset-0 overflow-clip' style={HIDDEN}>
      <div
        className='absolute inset-x-0 top-0 transition-colors duration-150'
        style={{ height: statusBar, background: tone?.top || fixed || fallback }}
      />
      {tone?.picture && <PictureTop {...tone.picture} bar={statusBar} />}
      <div className='absolute inset-x-0' style={{ top: statusBar, bottom: appBottom }}>
        <AppSurface appId={id} />
      </div>
      {view !== 'full' && (
        <div
          className='absolute inset-x-0 bottom-0 transition-colors duration-150'
          style={{ height: appBottom, background: tone?.bottom || fixed || fallback }}
        />
      )}
      <div
        data-splash
        aria-hidden
        className='pointer-events-none absolute inset-0'
        style={{ visibility: 'hidden', background: brand?.tile ?? '#ffffff' }}
      >
        <BrandLogo brand={app?.brand ?? id} size={stage.width} variant='tile' className='rounded-none!' />
      </div>
    </div>
  );
});

/** The first-run setup, full screen on the device. */
export function SetupWindow({ children }: { children: React.ReactNode }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const { statusBar, navBar } = useMetrics();
  const tone = tones.use((s) => s.byApp[SETUP]);
  useEdges(SETUP, ref);
  return (
    <div ref={ref} data-window={SETUP} className='absolute inset-0 z-[55] bg-black'>
      <div className='absolute inset-x-0 top-0' style={{ height: statusBar, background: tone?.top }} />
      <div className='absolute inset-x-0' style={{ top: statusBar, bottom: navBar }}>
        <HostedSurface name='Setup'>{children}</HostedSurface>
      </div>
      <div className='absolute inset-x-0 bottom-0' style={{ height: navBar, background: tone?.bottom }} />
    </div>
  );
}

/** Every running app, and the moves between them. */
export function AppWindows(): React.JSX.Element {
  const front = os.use((s) => s.front);
  const recent = os.use((s) => s.tasks.slice(0, KEEP).map((t) => t.appId));
  const { recents, covered } = osUi.use((s) => ({
    recents: s.recents,
    covered: s.shade || s.locked || s.powerMenu || s.sheets.length > 0
  }));
  const [running, setRunning] = useState<string[]>([]);
  const before = useRef<{ front: string | null; recents: boolean } | null>(null);

  // Order of first opening, never of use: moving a DOM node would reload the iframes inside it.
  const wanted = [
    ...running.filter((id) => recent.includes(id)),
    ...(front && getApp(front) && !running.includes(front) ? [front] : [])
  ];
  if (wanted.join() !== running.join()) setRunning(wanted);

  useLayoutEffect(() => {
    const last = before.current;
    before.current = { front, recents };
    if (recents) return stage.freeze();
    const target = front && stage.has(front) ? front : null;
    if (!last) return void (target ? stage.settle(target) : stage.setHome(1));
    if (target) stage.open(target, Boolean(last.front) && last.front !== target && !last.recents);
    else stage.goHome();
  }, [front, recents]);

  return (
    <div className='pointer-events-none absolute inset-0 *:pointer-events-auto' inert={covered}>
      {running.map((id) => (
        <AppWindow key={id} id={id} />
      ))}
    </div>
  );
}
