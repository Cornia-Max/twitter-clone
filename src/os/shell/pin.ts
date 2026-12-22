import { player } from '@/world/player';
import { createSlice } from '@/kernel/slice';
import { SECOND } from '@/kernel/clock';

const FREE_TRIES = 5;

/** Wrong guesses survive a reload, like on a phone that was restarted. */
export const pinState = createSlice('osPin', () => ({ wrong: 0, blockedUntil: 0 }));

/** Android's throttle: five free tries, then 30 seconds after every wrong one, doubling from the tenth on. */
export function lockoutAfter(wrong: number): number {
  if (wrong < FREE_TRIES) return 0;
  const doublings = Math.max(0, wrong - 9);
  return Math.min(30 * SECOND * 2 ** doublings, 3600 * SECOND);
}

/** Real time, not world time: it protects a real person's screen. */
export function tryPin(pin: string, now = Date.now()): 'ok' | 'wrong' | 'blocked' {
  const { wrong, blockedUntil } = pinState.get();
  if (now < blockedUntil) return 'blocked';
  if (pin === player.get().me?.pin) {
    pinState.set((s) => void Object.assign(s, { wrong: 0, blockedUntil: 0 }));
    return 'ok';
  }
  pinState.set((s) => {
    s.wrong = wrong + 1;
    const pause = lockoutAfter(wrong + 1);
    s.blockedUntil = pause ? now + pause : 0;
  });
  return 'wrong';
}

/** The PIN only guards this simulated phone; losing it must not cost the player their world. */
export function forgetPin(): void {
  player.set((s) => {
    if (s.me) delete s.me.pin;
  });
  pinState.reset();
}
