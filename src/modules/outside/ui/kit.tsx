import { useCallback, useEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { X } from 'lucide-react';
import { iconColour, iconPath, isIconName, ICON_OF_CLASS } from '@/ui/map/icons';
import { groupOf } from '../engine/kinds';
import type { ButtonHTMLAttributes, PointerEvent, ReactNode } from 'react';
import type { Actor } from '@/contracts/actors';
import type { Provenance } from '@/contracts/common';
import type { Place } from '@/contracts/outside';
import type { IconName } from '@/ui/map/icons';

/* The look of a map app on Android: teal actions, tonal chips, white cards that float over the map. */

export const SURFACE = 'bg-white text-[#1f1f1f] dark:bg-[#1b2127] dark:text-[#e3e6ea]';
export const SOFT = 'text-[#5e6166] dark:text-[#a6adb6]';
export const LINE = 'border-[#e3e5e8] dark:border-[#333b44]';
export const FLOAT = 'shadow-[0_1px_3px_rgba(0,0,0,.3),0_2px_8px_rgba(0,0,0,.12)]';
export const LINK = 'text-[#007b8b] dark:text-[#7fd6e3]';
export const FOCUS =
  'outline-none focus-visible:ring-2 focus-visible:ring-[#007b8b] dark:focus-visible:ring-[#7fd6e3]';

interface PillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'primary' | 'tonal' | 'outline' | 'danger';
  icon?: ReactNode;
}
export function Pill({ tone = 'tonal', icon, className, children, ...rest }: PillProps): React.JSX.Element {
  return (
    <button
      type='button'
      {...rest}
      className={cn(
        'flex h-10 shrink-0 items-center justify-center gap-2 rounded-full px-4 text-[14px] font-medium transition-[filter] enabled:hover:brightness-95 enabled:active:brightness-90 disabled:opacity-45',
        FOCUS,
        tone === 'primary' && 'bg-[#007b8b] text-white dark:bg-[#7fd6e3] dark:text-[#00363d]',
        tone === 'tonal' && 'bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]',
        tone === 'outline' && cn('border bg-transparent', LINE),
        tone === 'danger' && 'bg-[#fce8e6] text-[#b3261e] dark:bg-[#5c1f1b] dark:text-[#f9dedc]',
        className
      )}
    >
      {icon}
      {children}
    </button>
  );
}

interface RoundProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  /** Over the map it floats; in a sheet it is flat and tinted. */
  flat?: boolean;
  size?: number;
}
export function Round({
  label,
  flat,
  size = 44,
  className,
  children,
  ...rest
}: RoundProps): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label={label}
      title={label}
      {...rest}
      style={{ width: size, height: size }}
      className={cn(
        'pointer-events-auto grid shrink-0 place-items-center rounded-full disabled:opacity-45',
        FOCUS,
        flat
          ? 'bg-[#eff1f3] hover:bg-[#e4e7ea] dark:bg-[#2c343c] dark:hover:bg-[#37404a]'
          : cn(SURFACE, FLOAT),
        className
      )}
    >
      {children}
    </button>
  );
}

export function Chip({
  selected,
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean; icon?: ReactNode }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-pressed={selected}
      {...rest}
      className={cn(
        'pointer-events-auto flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13.5px] font-medium whitespace-nowrap',
        FOCUS,
        FLOAT,
        selected ? 'bg-[#d2f7ff] text-[#00545f] dark:bg-[#004f59] dark:text-[#b5f1fd]' : SURFACE,
        className
      )}
    >
      {icon}
      {children}
    </button>
  );
}

const GROUP_ICON: Record<string, IconName> = { transit: 'train', culture: 'culture' };
export function iconOf(place: Pick<Place, 'kind' | 'category' | 'id'>): IconName {
  if (place.kind === 'home') return 'home';
  if (place.kind === 'court') return 'court';
  if (place.category === 'Bus stop') return 'bus';
  if (/grocer|supermarket/i.test(place.category ?? '')) return 'grocery';
  const group = groupOf(place);
  const name = GROUP_ICON[group] ?? group;
  return isIconName(name) ? name : 'other';
}
export const iconOfClass = (className: string): IconName =>
  (Object.entries(ICON_OF_CLASS).find(([, classes]) => classes.includes(className))?.[0] as
    IconName | undefined) ?? 'shop';

export function PlaceIcon({ name, size = 40 }: { name: IconName; size?: number }): React.JSX.Element {
  return (
    <svg width={size} height={size} viewBox='0 0 40 40' className='shrink-0' aria-hidden>
      <circle cx='20' cy='20' r='20' fill={iconColour(name)} />
      <path
        transform='translate(8.6 8.6) scale(.95)'
        d={iconPath(name)}
        fill='none'
        stroke='#fff'
        strokeWidth='2'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
    </svg>
  );
}

export type Snap = 'peek' | 'half' | 'full';

/**
 * The card a map app keeps its answers in: slides up from the bottom of a phone and can be dragged between three
 * heights; on a wide window it is a panel at the left.
 */
export function Sheet({
  wide,
  label,
  snap: wanted = 'half',
  peek = 150,
  onHeight,
  onClose,
  children,
  footer,
  below = 76
}: {
  wide: boolean;
  /** On a wide window: where the panel begins, under what stands above it. */
  below?: number;
  label: string;
  snap?: Snap;
  /** Height of the lowest position in px. */
  peek?: number;
  /** Covered height of the map, after it settles. */
  onHeight?: (px: number) => void;
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
}): React.JSX.Element {
  const [snap, setSnap] = useState<Snap>(wanted);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; at: number; height: number } | null>(null);
  const panel = useRef<HTMLElement>(null);
  const height = useCallback(
    (to: Snap): number => {
      const all = panel.current?.parentElement?.clientHeight ?? 800;
      return Math.round(to === 'peek' ? peek : to === 'half' ? Math.max(peek, all * 0.5) : all - 64);
    },
    [peek]
  );
  const [size, setSize] = useState(0);
  useEffect(() => {
    const parent = panel.current?.parentElement;
    if (!parent) return;
    const settle = (): void => {
      setSize(height(snap));
      onHeight?.(wide || snap === 'full' ? 0 : height(snap));
    };
    settle();
    const watch = new ResizeObserver(settle);
    watch.observe(parent);
    return () => watch.disconnect();
    // `onHeight` is a setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, wide, height]);

  const down = (event: PointerEvent): void => {
    if (wide || (event.target as HTMLElement).closest('button,a,input,[role=radio]')) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { y: event.clientY, at: event.timeStamp, height: size };
  };
  const move = (event: PointerEvent): void => {
    if (start.current) setDrag(Math.max(60, start.current.height + start.current.y - event.clientY));
  };
  const up = (event: PointerEvent): void => {
    const from = start.current;
    start.current = null;
    setDrag(null);
    if (!from) return;
    const moved = from.y - event.clientY;
    if (Math.abs(moved) < 6)
      return void setSnap(snap === 'full' ? 'half' : snap === 'half' ? 'full' : 'half');
    const fast = Math.abs(moved) / Math.max(1, event.timeStamp - from.at) > 0.5;
    const order: Snap[] = ['peek', 'half', 'full'];
    if (fast) {
      const next = order.indexOf(snap) + Math.sign(moved);
      if (next < 0) return void onClose?.();
      return setSnap(order[Math.min(2, next)]);
    }
    const now = from.height + moved;
    if (now < height('peek') * 0.55 && onClose) return onClose();
    setSnap(order.reduce((a, b) => (Math.abs(height(a) - now) <= Math.abs(height(b) - now) ? a : b)));
  };

  return (
    <section
      ref={panel}
      aria-label={label}
      style={wide ? { top: below, maxHeight: `calc(100% - ${below + 16}px)` } : { height: drag ?? size }}
      className={cn(
        'pointer-events-auto absolute z-20 flex flex-col overflow-hidden font-google',
        SURFACE,
        wide
          ? 'left-4 w-[392px] rounded-[20px] shadow-[0_1px_3px_rgba(0,0,0,.3),0_4px_16px_rgba(0,0,0,.14)]'
          : cn(
              'inset-x-0 bottom-0 rounded-t-[28px] shadow-[0_-1px_10px_rgba(0,0,0,.22)]',
              drag === null && 'transition-[height] duration-300 ease-[cubic-bezier(.2,0,0,1)]'
            )
      )}
    >
      <div
        className={cn(
          'relative shrink-0 touch-none',
          wide ? 'h-3' : 'h-6 cursor-grab active:cursor-grabbing'
        )}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        {!wide && (
          <button
            type='button'
            aria-label={snap === 'full' ? 'Show less' : 'Show more'}
            onClick={() => setSnap(snap === 'full' ? 'half' : 'full')}
            className={cn(
              'absolute top-2.5 left-1/2 h-1 w-9 -translate-x-1/2 rounded-full bg-[#c4c7cc] dark:bg-[#5b636c]',
              FOCUS
            )}
          />
        )}
      </div>
      <div className='thin-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain'>{children}</div>
      {footer && <div className={cn('shrink-0 border-t px-4 py-3', LINE)}>{footer}</div>}
    </section>
  );
}

export function SheetTitle({
  title,
  children,
  onClose,
  actions
}: {
  title: string;
  children?: ReactNode;
  onClose?: () => void;
  actions?: ReactNode;
}): React.JSX.Element {
  return (
    <div className='flex items-start gap-2 px-5 pt-1'>
      <div className='min-w-0 flex-1'>
        <h2 className='text-[22px] leading-7 font-medium text-balance'>{title}</h2>
        {children}
      </div>
      {actions}
      {onClose && (
        <Round flat size={36} label='Close' onClick={onClose}>
          <X size={19} />
        </Round>
      )}
    </div>
  );
}

export const Row = ({ icon, children }: { icon: ReactNode; children: ReactNode }): React.JSX.Element => (
  <div className={cn('flex items-start gap-5 border-t px-5 py-3.5 text-[14.5px] leading-5', LINE)}>
    <span className={cn('mt-px shrink-0', LINK)}>{icon}</span>
    <div className='min-w-0 flex-1'>{children}</div>
  </div>
);

/** Real organisations and public figures only ever speak through a simulation; everybody else is invented. */
export const provenanceOf = (actor: Actor): Provenance => (actor.real ? 'simulated' : 'fictional');

export const distanceText = (metres: number, countryCode = 'US'): string => {
  if (['US', 'GB', 'LR', 'MM'].includes(countryCode)) {
    const miles = metres / 1609.34;
    return miles < 0.1
      ? `${Math.max(10, Math.round((metres * 3.281) / 50) * 50)} ft`
      : `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
  }
  return metres < 950
    ? `${Math.max(10, Math.round(metres / 10) * 10)} m`
    : `${metres < 9500 ? (metres / 1000).toFixed(1) : Math.round(metres / 1000)} km`;
};
