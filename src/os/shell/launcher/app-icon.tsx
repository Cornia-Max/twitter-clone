import cn from 'clsx';
import { SECOND, useNow } from '@/kernel/clock';
import { notifications } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { useLongPress } from '@/ui/gestures';
import { getApp, openApp, os } from '../../api';
import { useMetrics } from '../metrics';
import { stage } from '../stage';

/** Ring that fills while the Play Store installs the app; computed from its timestamps. */
function InstallRing({
  startedAt,
  readyAt,
  size
}: {
  startedAt: number;
  readyAt: number;
  size: number;
}): React.JSX.Element {
  const now = useNow(SECOND / 2);
  const done = Math.max(0.03, Math.min(1, (now - startedAt) / Math.max(1, readyAt - startedAt)));
  return (
    <svg
      viewBox='0 0 40 40'
      width={size + 8}
      height={size + 8}
      className='absolute -inset-1 -rotate-90'
      aria-hidden
    >
      <circle cx='20' cy='20' r='18.5' fill='none' stroke='#fff' strokeOpacity='.3' strokeWidth='2' />
      <circle
        cx='20'
        cy='20'
        r='18.5'
        fill='none'
        stroke='var(--accent)'
        strokeWidth='2'
        strokeLinecap='round'
        pathLength='1'
        strokeDasharray={`${done} 1`}
      />
    </svg>
  );
}

export interface IconPress {
  id: string;
  /** The round tile, in client coordinates. */
  tile: HTMLElement;
  x: number;
  y: number;
}

/** One launcher icon: tap opens, press and hold (or right-click) asks what to do with it. */
export function AppIcon({
  id,
  label = true,
  onHold,
  onOpen,
  onNudge,
  lifted,
  home,
  className
}: {
  id: string;
  label?: boolean;
  onHold?: (press: IconPress) => void;
  onOpen?: () => void;
  /** Alt + arrow keys move the icon, for keyboards. */
  onNudge?: (key: string) => void;
  /** Being dragged: leaves an empty place. */
  lifted?: boolean;
  /** Its place on the home screen: the window closes into it. */
  home?: boolean;
  className?: string;
}): React.JSX.Element | null {
  const { icon: size } = useMetrics();
  const app = getApp(id);
  const installing = os.use((s) => s.installing[id]);
  const dot = notifications.use((s) => s.items.some((n) => n.appId === id && !n.read)) && !installing;
  const hold = useLongPress(
    ({ target, x, y }) => {
      const tile = target.querySelector<HTMLElement>('[data-tile]');
      if (tile) onHold?.({ id, tile, x, y });
    },
    { ms: 420, disabled: !onHold || Boolean(installing) }
  );
  if (!app) return null;
  return (
    <button
      {...hold}
      aria-label={`${app.name}${dot ? ', new notifications' : ''}${installing ? ', installing' : ''}`}
      aria-keyshortcuts={onNudge ? 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown' : undefined}
      className={cn(
        'group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl font-google outline-none select-none',
        lifted && 'opacity-0',
        className
      )}
      onClick={(event) => {
        if (installing) return openApp('play', `/details/${id}`);
        const tile = event.currentTarget.querySelector('[data-tile]');
        if (tile) stage.openFromElement(id, tile);
        onOpen?.();
        openApp(id);
      }}
      onKeyDown={(event) => {
        if (!onNudge || !event.altKey || !event.key.startsWith('Arrow')) return;
        event.preventDefault();
        onNudge(event.key);
      }}
    >
      <span className='relative transition-transform duration-150 group-focus-visible:scale-110 group-active:scale-90'>
        <span
          data-tile
          data-icon={home && !lifted ? id : undefined}
          className={cn(
            'block rounded-full shadow-[0_1px_3px_rgb(0_0_0/.25)] group-focus-visible:ring-2 group-focus-visible:ring-white',
            installing && 'opacity-45 grayscale'
          )}
          style={{ width: size, height: size }}
        >
          <BrandLogo
            brand={app.brand}
            size={size}
            variant='tile'
            className='rounded-full!'
            title={app.name}
          />
        </span>
        {installing && <InstallRing {...installing} size={size} />}
        {dot && (
          <span
            aria-hidden
            className='absolute top-0 right-0 h-3.5 w-3.5 rounded-full border-2 border-black/20 bg-[var(--accent)] bg-clip-padding'
          />
        )}
      </span>
      {label && (
        <span className='-mx-1 w-[calc(100%+8px)] truncate text-center text-[12px] leading-4 font-medium tracking-[-0.012em]'>
          {installing ? 'Installing…' : app.name}
        </span>
      )}
    </button>
  );
}
