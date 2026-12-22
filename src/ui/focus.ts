import { useEffect, useRef } from 'react';
import type { KeyboardEvent, RefObject, SyntheticEvent } from 'react';

const FOCUSABLE =
  'a[href], button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), iframe, [contenteditable=true], [tabindex]:not([tabindex="-1"])';

export const focusable = (root: HTMLElement): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);

/** Moves focus into `ref` on mount and gives it back to whoever had it on unmount. */
export function useFocusReturn(ref: RefObject<HTMLElement | null>, moveInside = true): void {
  const inside = useRef(moveInside);
  useEffect(() => {
    const root = ref.current;
    const before = document.activeElement as HTMLElement | null;
    if (inside.current && root && !root.contains(before))
      (root.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? root).focus({
        preventScroll: true
      });
    return () => {
      const lost = document.activeElement === document.body || root?.contains(document.activeElement);
      if (lost && before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [ref]);
}

/** Keeps Tab inside `root`. */
export function trapTab(event: KeyboardEvent, root: HTMLElement | null): void {
  if (event.key !== 'Tab' || !root) return;
  const stops = focusable(root);
  if (!stops.length) return event.preventDefault();
  const active = document.activeElement;
  const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
  if (active !== edge && active !== root && root.contains(active)) return;
  if (active === root && !event.shiftKey) return;
  event.preventDefault();
  (event.shiftKey ? stops[stops.length - 1] : stops[0]).focus();
}

const stop = (event: SyntheticEvent): void => event.stopPropagation();
/**
 * React events bubble through portals to the React parent: without these a click in a dialog opened from a list row
 * would also "click" the row.
 */
export const SEALED = {
  onClick: stop,
  onDoubleClick: stop,
  onContextMenu: stop,
  onPointerDown: stop,
  onPointerMove: stop,
  onPointerUp: stop,
  onTouchStart: stop,
  onTouchMove: stop,
  onTouchEnd: stop,
  onWheel: stop,
  onKeyUp: stop,
  onFocus: stop,
  onBlur: stop,
  onSubmit: stop,
  onChange: stop
};
