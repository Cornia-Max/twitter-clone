import { clock, MINUTE, useNow } from '@/kernel/clock';

/** '9:41' or '21:41', the way the player's locale writes it; Android leaves out AM and PM. */
export const clockTime = (at: number): string =>
  new Date(at)
    .toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    .replace(/\s*[AP]\.?M\.?/i, '')
    .trim();

/** 'Tue, Dec 22' */
export const clockDate = (at: number): string =>
  new Date(at).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });

export const useMinute = (): number => useNow(MINUTE);

/** 'now', '5m', '3h', '2d' as in the notification shade. */
export function shortAgo(at: number, now = clock.now()): string {
  const minutes = Math.floor((now - at) / MINUTE);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}
