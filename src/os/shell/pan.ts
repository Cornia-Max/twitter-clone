import { useLayoutEffect, useMemo, useRef } from 'react';
import { stage } from './stage';
import type { PointerEvent as ReactPointerEvent } from 'react';

/** Movement since the press, in logical px of the display; `v` in px per ms. */
export interface Pan {
  axis: 'x' | 'y';
  dx: number;
  dy: number;
  vx: number;
  vy: number;
}
export interface PanHandlers {
  /** The finger has clearly started to move. Return false to leave this gesture alone. */
  onStart?: (pan: Pan, event: PointerEvent) => boolean | void;
  onMove?: (pan: Pan) => void;
  onEnd?: (pan: Pan, cancelled: boolean) => void;
}

const SLOP = 7;

/** The click that follows a drag belongs to the drag. */
export function swallowClick(): void {
  const stop = (event: Event): void => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 60);
}

/** Follows one pointer from press to release. The element needs a fitting `touch-action`. */
export function trackPan(start: PointerEvent, handlers: PanHandlers): void {
  if (!start.isPrimary || start.button !== 0) return;
  const scale = stage.scale;
  const samples = [{ x: start.clientX, y: start.clientY, t: start.timeStamp }];
  let axis: Pan['axis'] | null = null;

  const pan = (event: PointerEvent): Pan => {
    const first = samples.find((s) => event.timeStamp - s.t < 90) ?? samples[samples.length - 1];
    const dt = Math.max(1, event.timeStamp - first.t);
    return {
      axis: axis ?? 'x',
      dx: (event.clientX - start.clientX) / scale,
      dy: (event.clientY - start.clientY) / scale,
      vx: (event.clientX - first.x) / scale / dt,
      vy: (event.clientY - first.y) / scale / dt
    };
  };
  const stop = (): void => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
  };
  const move = (event: PointerEvent): void => {
    if (event.pointerId !== start.pointerId) return;
    samples.push({ x: event.clientX, y: event.clientY, t: event.timeStamp });
    if (samples.length > 24) samples.shift();
    if (!axis) {
      const dx = Math.abs(event.clientX - start.clientX);
      const dy = Math.abs(event.clientY - start.clientY);
      if (Math.hypot(dx, dy) < SLOP) return;
      axis = dx > dy ? 'x' : 'y';
      if (handlers.onStart?.(pan(event), event) === false) return stop();
      // Keeps the drag alive over embedded pages, which would otherwise swallow the pointer.
      if (start.target instanceof Element && start.target.isConnected)
        start.target.setPointerCapture?.(start.pointerId);
    }
    handlers.onMove?.(pan(event));
  };
  const end = (event: PointerEvent): void => {
    if (event.pointerId !== start.pointerId) return;
    stop();
    if (!axis) return;
    swallowClick();
    handlers.onEnd?.(pan(event), event.type === 'pointercancel');
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
}

export function usePan(handlers: PanHandlers): { onPointerDown: (event: ReactPointerEvent) => void } {
  const latest = useRef(handlers);
  useLayoutEffect(() => {
    latest.current = handlers;
  });
  return useMemo(
    () => ({
      onPointerDown: (event) =>
        trackPan(event.nativeEvent, {
          onStart: (pan, e) => latest.current.onStart?.(pan, e),
          onMove: (pan) => latest.current.onMove?.(pan),
          onEnd: (pan, cancelled) => latest.current.onEnd?.(pan, cancelled)
        })
    }),
    []
  );
}
