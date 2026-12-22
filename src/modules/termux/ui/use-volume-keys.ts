import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

const SIDE_KEY = 'button[aria-label="Volume up"], button[aria-label="Volume down"]';

/**
 * While Termux is in front the phone's volume keys do not change the volume: held down they are Ctrl (down) and Fn
 * (up) for the next letters, on the simulated phone's edge and on a real keyboard alike.
 */
export function useVolumeKeys(on: boolean): RefObject<{ up: boolean; down: boolean }> {
  const held = useRef({ up: false, down: false });
  useEffect(() => {
    if (!on) return;
    const state = held.current;
    const side = (event: Event): 'up' | 'down' | null => {
      const key = event.target instanceof Element ? event.target.closest(SIDE_KEY) : null;
      return key ? (key.getAttribute('aria-label') === 'Volume up' ? 'up' : 'down') : null;
    };
    const onEdge = (event: Event): void => {
      const which = side(event);
      if (!which) return;
      event.stopPropagation();
      event.preventDefault();
      if (event.type === 'pointerdown') state[which] = true;
    };
    const letGo = (): void => void (state.up = state.down = false);
    const onKey = (event: KeyboardEvent): void => {
      const which = { AudioVolumeUp: 'up', AudioVolumeDown: 'down' }[event.key] as 'up' | 'down' | undefined;
      if (!which) return;
      event.preventDefault();
      event.stopPropagation();
      state[which] = event.type === 'keydown';
    };
    for (const type of ['pointerdown', 'mousedown', 'click']) addEventListener(type, onEdge, true);
    for (const type of ['pointerup', 'pointercancel', 'blur']) addEventListener(type, letGo, true);
    addEventListener('keydown', onKey, true);
    addEventListener('keyup', onKey, true);
    return () => {
      letGo();
      for (const type of ['pointerdown', 'mousedown', 'click']) removeEventListener(type, onEdge, true);
      for (const type of ['pointerup', 'pointercancel', 'blur']) removeEventListener(type, letGo, true);
      removeEventListener('keydown', onKey, true);
      removeEventListener('keyup', onKey, true);
    };
  }, [on]);
  return held;
}
