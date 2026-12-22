import { useSyncExternalStore } from 'react';

/** The part of the page that can be seen, and whether the on-screen keyboard of a real phone takes some of it. */
export interface Viewport {
  width: number;
  /** Without the keyboard. */
  height: number;
  coarse: boolean;
  /** Between the browser and the keyboard while that is up, otherwise null. */
  free: { top: number; height: number } | null;
}

/** Smaller changes are the browser's own bars coming and going. */
const KEYBOARD = 120;

const canType = (el: Element | null): boolean =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement &&
    !/^(button|checkbox|radio|range|submit|reset|file|color)$/.test(el.type));

/** Full height by width: what the page had before the keyboard came. Chrome shrinks the page itself, Safari does not. */
const tall = new Map<number, number>();

function measure(): Viewport {
  const width = innerWidth;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const view = window.visualViewport;
  const typing = coarse && canType(document.activeElement);
  // Zoomed in with two fingers, the visible part says nothing about a keyboard.
  const seen = view && Math.abs(view.scale - 1) < 0.02 ? Math.round(view.height) : innerHeight;
  const before = tall.get(width) ?? innerHeight;
  const up = typing && Math.max(before, innerHeight) - seen > KEYBOARD;
  if (!up) tall.set(width, innerHeight);
  return {
    width,
    height: up ? Math.max(before, innerHeight) : innerHeight,
    coarse,
    free: up ? { top: Math.max(0, Math.round(view?.offsetTop ?? 0)), height: seen } : null
  };
}

let current: Viewport | undefined;
const listeners = new Set<() => void>();
const same = (a: Viewport, b: Viewport): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The field being written in stays in sight above the keyboard. */
function reveal(): void {
  const el = document.activeElement;
  if (current?.free && canType(el)) el?.scrollIntoView({ block: 'nearest' });
}

function update(): void {
  const next = measure();
  if (current && same(current, next)) return;
  const rose = next.free && next.free.height !== current?.free?.height;
  current = next;
  for (const listener of listeners) listener();
  if (rose) requestAnimationFrame(reveal);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    addEventListener('resize', update);
    addEventListener('focusin', update);
    addEventListener('focusout', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    removeEventListener('resize', update);
    removeEventListener('focusin', update);
    removeEventListener('focusout', update);
    window.visualViewport?.removeEventListener('resize', update);
    window.visualViewport?.removeEventListener('scroll', update);
  };
}

export const useViewport = (): Viewport => useSyncExternalStore(subscribe, () => (current ??= measure()));
