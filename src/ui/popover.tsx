import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import cn from 'clsx';
import { Overlay } from '@/os/surface';
import { SEALED, trapTab, useFocusReturn } from './focus';
import { placePopover } from './place';
import type { Align, Side } from './place';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';

export interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The element to hang from, or a point in client coordinates (long press, right-click). */
  anchor: Element | { x: number; y: number } | null;
  children: ReactNode;
  side?: Side;
  align?: Align;
  /** Distance from the anchor in px. */
  gap?: number;
  /** Makes the panel at least as wide as the anchor (select boxes). */
  matchWidth?: boolean;
  /** Dims the app behind it, like Android's long-press menus. Invisible by default. */
  backdropClassName?: string;
  className?: string;
  style?: CSSProperties;
  role?: 'menu' | 'listbox' | 'dialog';
  label?: string;
  /** Slides up from the bottom edge instead of hanging from its anchor, as the apps on a phone do it. */
  sheet?: boolean;
  /** False leaves focus where it is (autocomplete under a text field). */
  takeFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}

function PopoverPanel({
  onClose,
  anchor,
  children,
  side = 'bottom',
  align = 'start',
  gap = 4,
  matchWidth,
  backdropClassName,
  className,
  style,
  role = 'dialog',
  label,
  sheet,
  takeFocus = true,
  onKeyDown
}: Omit<PopoverProps, 'open'>): React.JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number; minWidth?: number }>();
  useFocusReturn(panel, takeFocus);

  const update = useCallback(() => {
    if (!root.current || !panel.current || !anchor) return;
    if (anchor instanceof Element && !anchor.isConnected) return onClose();
    if (sheet) return;
    const frame = root.current.getBoundingClientRect();
    // The phone may be drawn scaled down; positions inside it are in unscaled px.
    const scale = frame.width / root.current.offsetWidth || 1;
    const box =
      anchor instanceof Element
        ? anchor.getBoundingClientRect()
        : { left: anchor.x, top: anchor.y, width: 0, height: 0 };
    const rect = {
      left: (box.left - frame.left) / scale,
      top: (box.top - frame.top) / scale,
      width: box.width / scale,
      height: box.height / scale
    };
    const next = placePopover({
      anchor: rect,
      panel: {
        width: Math.max(panel.current.offsetWidth, matchWidth ? rect.width : 0),
        height: panel.current.scrollHeight + panel.current.offsetHeight - panel.current.clientHeight
      },
      frame: { width: root.current.offsetWidth, height: root.current.offsetHeight },
      side,
      align,
      gap
    });
    setPlace({ ...next, minWidth: matchWidth ? rect.width : undefined });
  }, [anchor, side, align, gap, matchWidth, sheet, onClose]);

  useLayoutEffect(update, [update, children]);
  useEffect(() => {
    const observer = new ResizeObserver(update);
    for (const el of [root.current, panel.current]) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, [update]);

  useEffect(() => {
    if (!sheet || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    panel.current?.animate?.([{ transform: 'translateY(100%)' }, {}], {
      duration: 240,
      easing: 'cubic-bezier(0.2, 0, 0, 1)'
    });
    root.current?.animate?.([{ backgroundColor: 'transparent' }, {}], { duration: 140 });
  }, [sheet]);

  return (
    <div
      ref={root}
      {...SEALED}
      className={cn(
        'absolute inset-0',
        sheet && 'overflow-hidden',
        takeFocus ? backdropClassName : 'pointer-events-none!'
      )}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === event.currentTarget) onClose();
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        onKeyDown?.(event);
        if (event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault();
          onClose();
        } else if (role === 'dialog') trapTab(event, panel.current);
        else if (event.key === 'Tab') {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={panel}
        role={role}
        aria-label={label}
        tabIndex={-1}
        className={cn(
          'pointer-events-auto absolute overflow-y-auto outline-none',
          sheet ? 'inset-x-0 bottom-0 max-h-[85%]' : 'w-max max-w-[calc(100%-16px)]',
          className
        )}
        style={
          sheet
            ? style
            : {
                ...style,
                left: place?.left ?? 0,
                top: place?.top ?? 0,
                maxHeight: place?.maxHeight,
                minWidth: place?.minWidth ?? style?.minWidth,
                // Not `visibility`: hidden elements cannot take the focus they get on mount.
                opacity: place ? undefined : 0
              }
        }
      >
        {children}
      </div>
    </div>
  );
}

/** An unstyled panel that hangs from an element or a point and stays inside the app window (flips, shifts, scrolls). */
export function Popover({ open, ...props }: PopoverProps): React.JSX.Element | null {
  return open && props.anchor ? (
    <Overlay>
      <PopoverPanel {...props} />
    </Overlay>
  ) : null;
}
