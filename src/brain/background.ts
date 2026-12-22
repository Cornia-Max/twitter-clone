import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { settings } from '@/world/settings';
import type { Activity } from '@/world/settings';

/**
 * The world living its own life costs what it costs per REAL hour, also while its clock runs sixty times as fast or
 * jumps a week ahead. In real time everybody who asks in the background keeps their own pace; as soon as the clock runs
 * faster than that, they share what a real hour would have brought.
 */
const PER_HOUR: Record<Activity, number> = { calm: 6, normal: 12, busy: 24 };
/** Saved up at most, so the first minutes of a fast world are not silent. */
const MOST = 3;

let left = MOST;
let countedAt = 0;
/** What the background may still ask while time is being skipped. */
let forSkip = 0;

/** About as many as somebody finds who was away for that long. */
const forAbsence = (span: number): number => (span < 3 * HOUR ? 2 : span < DAY ? 4 : span < 3 * DAY ? 6 : 8);
bus.on('world.skipping', ({ from, to }) => void (forSkip = forAbsence(to - from)));

function refill(): void {
  const now = Date.now();
  const share = ((now - countedAt) / HOUR) * PER_HOUR[settings.get().activity];
  left = Math.min(MOST, left + Math.max(0, share));
  countedAt = now;
}

export function backgroundMay(): boolean {
  const speed = clock.speed();
  if (speed === 1) return true;
  if (!speed) return forSkip > 0;
  refill();
  return left >= 1;
}

export function backgroundAsked(): void {
  const speed = clock.speed();
  if (!speed) forSkip--;
  else if (speed > 1) {
    refill();
    left--;
  }
}
