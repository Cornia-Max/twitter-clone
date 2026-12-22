import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { MouseEvent, PointerEvent, RefObject } from 'react';

const SLOP = 10;

/** Always calls the latest function without changing identity. */
function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

export interface LongPressHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onPointerLeave: () => void;
  onClickCapture: (event: MouseEvent) => void;
  onContextMenu: (event: MouseEvent) => void;
}

/**
 * Press and hold (touch, pen or mouse) or right-click. Spread the result on the element. The click that would follow
 * a long press is swallowed. The callback gets where it happened, in client coordinates, e.g. for a <Popover at>.
 */
export function useLongPress(
  onLongPress: (point: { x: number; y: number; target: HTMLElement }) => void,
  options: { ms?: number; disabled?: boolean; contextMenu?: boolean } = {}
): LongPressHandlers {
  const latest = useLatest({ onLongPress, ms: 450, contextMenu: true, ...options });
  const press = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const fired = useRef(false);
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  return useMemo(() => {
    const cancel = (): void => {
      clearTimeout(press.current?.timer);
      press.current = null;
    };
    return {
      onPointerDown(event) {
        cancel();
        fired.current = false;
        if (latest.current.disabled || event.button !== 0) return;
        const point = { x: event.clientX, y: event.clientY, target: event.currentTarget as HTMLElement };
        press.current = {
          ...point,
          timer: setTimeout(() => {
            fired.current = true;
            press.current = null;
            navigator.vibrate?.(12);
            latest.current.onLongPress(point);
          }, latest.current.ms)
        };
      },
      onPointerMove(event) {
        const start = press.current;
        if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > SLOP) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onClickCapture(event) {
        if (!fired.current) return;
        fired.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
      onContextMenu(event) {
        if (latest.current.disabled || !latest.current.contextMenu) return;
        event.preventDefault();
        // Touch browsers raise contextmenu for the same long press the timer already handled.
        if (fired.current) return;
        cancel();
        fired.current = (event.nativeEvent as globalThis.PointerEvent).pointerType === 'touch';
        latest.current.onLongPress({
          x: event.clientX,
          y: event.clientY,
          target: event.currentTarget as HTMLElement
        });
      }
    };
  }, [latest]);
}

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';
export interface SwipeOptions {
  onLeft?: () => void;
  onRight?: () => void;
  onUp?: () => void;
  onDown?: () => void;
  /** While dragging along a handled axis; `null` when the finger lifts. For following the finger. */
  onMove?: (delta: { dx: number; dy: number } | null) => void;
  /** Distance that counts, in px. A quick flick counts from a third of it. */
  threshold?: number;
  disabled?: boolean;
}
export interface SwipeHandlers {
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: (event: PointerEvent) => void;
  onPointerCancel: (event: PointerEvent) => void;
  onClickCapture: (event: MouseEvent) => void;
  style: { touchAction: string };
}

/** Swipes on touch and mouse. Spread the result; it sets `touch-action` so the other axis still scrolls natively. */
export function useSwipe(options: SwipeOptions): SwipeHandlers {
  const latest = useLatest(options);
  const drag = useRef<{ id: number; x: number; y: number; at: number; axis: 'x' | 'y' | null } | null>(null);
  const swiped = useRef(false);
  const horizontal = Boolean(options.onLeft || options.onRight);
  const vertical = Boolean(options.onUp || options.onDown);

  return useMemo(
    () => ({
      style: { touchAction: horizontal && vertical ? 'none' : horizontal ? 'pan-y' : 'pan-x' },
      onPointerDown(event) {
        swiped.current = false;
        if (latest.current.disabled || !event.isPrimary || event.button !== 0) return;
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          at: event.timeStamp,
          axis: null
        };
      },
      onPointerMove(event) {
        const start = drag.current;
        if (start?.id !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (!start.axis) {
          if (Math.hypot(dx, dy) < SLOP) return;
          start.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
          if (!(start.axis === 'x' ? horizontal : vertical)) {
            drag.current = null;
            return;
          }
          event.currentTarget.setPointerCapture(event.pointerId);
          swiped.current = true;
        }
        latest.current.onMove?.({ dx: start.axis === 'x' ? dx : 0, dy: start.axis === 'y' ? dy : 0 });
      },
      onPointerUp(event) {
        const start = drag.current;
        drag.current = null;
        if (start?.id !== event.pointerId || !start.axis) return;
        latest.current.onMove?.(null);
        const distance = start.axis === 'x' ? event.clientX - start.x : event.clientY - start.y;
        const { threshold = 60 } = latest.current;
        const speed = Math.abs(distance) / Math.max(1, event.timeStamp - start.at);
        if (Math.abs(distance) < threshold && !(speed > 0.5 && Math.abs(distance) > threshold / 3)) return;
        if (start.axis === 'x') (distance < 0 ? latest.current.onLeft : latest.current.onRight)?.();
        else (distance < 0 ? latest.current.onUp : latest.current.onDown)?.();
      },
      onPointerCancel() {
        if (drag.current?.axis) latest.current.onMove?.(null);
        drag.current = null;
      },
      onClickCapture(event) {
        if (!swiped.current) return;
        swiped.current = false;
        event.preventDefault();
        event.stopPropagation();
      }
    }),
    [horizontal, vertical, latest]
  );
}

/**
 * Live content size of an element; 0x0 until it is mounted and measured. Measured before the first paint, also when the
 * element only appears later or is replaced by another one.
 */
export function useSize(ref: RefObject<HTMLElement | SVGElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const watched = useRef<{ element: Element; observer?: ResizeObserver }>(undefined);
  // On every render: a ref does not tell when it changes.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || element === watched.current?.element) return;
    watched.current?.observer?.disconnect();
    watched.current = { element };
    const update = (width: number, height: number): void =>
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    const box = getComputedStyle(element);
    update(
      element.clientWidth - parseFloat(box.paddingLeft || '0') - parseFloat(box.paddingRight || '0'),
      element.clientHeight - parseFloat(box.paddingTop || '0') - parseFloat(box.paddingBottom || '0')
    );
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      update(entry.contentRect.width, entry.contentRect.height)
    );
    observer.observe(element);
    watched.current.observer = observer;
  });
  useLayoutEffect(
    () => () => {
      watched.current?.observer?.disconnect();
      watched.current = undefined;
    },
    []
  );
  return size;
}
