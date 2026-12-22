import { motionValue } from 'framer-motion';
import { createSlice } from '@/kernel/slice';
import { moveOnHome, removeFromHome } from '../../home-layout';
import { os, osUi } from '../../api';
import { swallowClick } from '../pan';
import { stage } from '../stage';
import { askUninstall } from './sheets';
import type { Spot } from '../../home-layout';
import type { IconPress } from './app-icon';

type Target = Spot | { area: 'remove' } | { area: 'uninstall' };

/** The icon in the air, if any. */
export const dragging = createSlice(
  'osIconDrag',
  () => ({ id: null as string | null, fromDrawer: false, over: null as Target | null }),
  { persist: false }
);
/** Centre of the icon in the air, in logical px. */
export const dragX = motionValue(0);
export const dragY = motionValue(0);

export const sameTarget = (a: Target | null, b: Target | null): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

export const setHome = (layout: { dock: string[]; pages: string[][] }): void =>
  os.set((s) => void Object.assign(s, layout));

/** `data-spot` of whatever is under the pointer: 'dock:2', 'page:0:7', 'remove', 'uninstall'. */
function targetAt(x: number, y: number): Target | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const [area, a, b] = (el as HTMLElement).dataset?.spot?.split(':') ?? [];
    if (area === 'dock') return { area, index: Number(a) };
    if (area === 'page') return { area, page: Number(a), cell: Number(b) };
    if (area === 'remove' || area === 'uninstall') return { area };
  }
  return null;
}

function drop(id: string, over: Target | null): void {
  const { dock, pages } = os.get();
  if (over?.area === 'uninstall') return void askUninstall(id);
  if (over?.area === 'remove') return setHome(removeFromHome({ dock, pages }, id));
  if (over) setHome(moveOnHome({ dock, pages }, id, over));
}

/**
 * After a long press the same finger may start moving: then the menu closes and the icon follows until it is let go.
 * `flip` turns the launcher page while the icon is held against an edge.
 */
export function armDrag(
  { id, x, y }: IconPress,
  options: { fromDrawer: boolean; onLift: () => void; flip: (direction: 1 | -1) => void }
): void {
  let lifted = false;
  let edge: ReturnType<typeof setTimeout> | undefined;

  const place = (event: PointerEvent): void => {
    const box = stage.screen?.getBoundingClientRect();
    if (!box) return;
    const left = (event.clientX - box.left) / stage.scale;
    dragX.set(left);
    dragY.set((event.clientY - box.top) / stage.scale);
    const over = targetAt(event.clientX, event.clientY);
    if (!sameTarget(over, dragging.get().over)) dragging.set((s) => void (s.over = over));
    const direction = left < 22 ? -1 : left > stage.width - 22 ? 1 : 0;
    if (!direction) {
      clearTimeout(edge);
      edge = undefined;
    } else
      edge ??= setTimeout(() => {
        edge = undefined;
        options.flip(direction);
      }, 550);
  };
  const disarm = (): void => {
    clearTimeout(edge);
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', end, true);
    window.removeEventListener('pointercancel', end, true);
    window.removeEventListener('touchmove', hold);
  };
  const move = (event: PointerEvent): void => {
    // The menu came from a right-click or the keyboard: nothing is being held.
    if (!(event.buttons & 1)) return disarm();
    if (!lifted) {
      if (Math.hypot(event.clientX - x, event.clientY - y) < 9) return;
      lifted = true;
      options.onLift();
      if (options.fromDrawer) osUi.set((s) => void (s.drawer = false));
      dragging.set((s) => void Object.assign(s, { id, fromDrawer: options.fromDrawer, over: null }));
    }
    place(event);
  };
  const end = (event: PointerEvent): void => {
    disarm();
    if (!lifted) return;
    swallowClick();
    const { over } = dragging.get();
    dragging.set((s) => void Object.assign(s, { id: null, over: null }));
    if (event.type === 'pointerup') drop(id, over);
  };
  // The drawer scrolls natively; without this the browser would take the finger back.
  const hold = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('touchmove', hold, { passive: false });
}
