import { clock } from '@/kernel/clock';
import { os } from '@/os/api';
import { quietHours } from './state';
import type { Ms } from '@/contracts/common';

/** `from` is included, `to` is not; a window may run past midnight. Equal ends mean the whole day. */
export const isInside = (minute: number, from: number, to: number): boolean =>
  from === to || (from < to ? minute >= from && minute < to : minute >= from || minute < to);

const minuteOfDay = (at: Ms): number => {
  const date = new Date(at);
  return date.getHours() * 60 + date.getMinutes();
};

/** Switches Do Not Disturb when a window begins or ends. In between the player's own choice stands. */
export function followSchedule(now: Ms = clock.now()): void {
  const { on, from, to, inside } = quietHours.get();
  const next = on && isInside(minuteOfDay(now), from, to);
  if (next === inside) return;
  quietHours.set((s) => void (s.inside = next));
  os.set((s) => void (s.quick.dnd = next));
}

export function setSchedule(patch: { on?: boolean; from?: number; to?: number }): void {
  quietHours.set((s) => void Object.assign(s, patch));
  followSchedule();
}
