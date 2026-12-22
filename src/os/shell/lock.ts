import { player } from '@/world/player';
import { osUi } from '../api';
import { playSound } from './sound';

export function unlock(): void {
  const then = osUi.get().unlocking?.then;
  if (osUi.get().locked) playSound('unlock');
  osUi.set((s) => {
    s.locked = s.asleep = false;
    s.unlocking = null;
  });
  then?.();
}

/** Runs `then` on an unlocked phone, asking for the PIN first when there is one. */
export function whenUnlocked(then?: () => void): void {
  if (!osUi.get().locked) return then?.();
  osUi.set((s) => {
    s.shade = s.asleep = false;
    s.unlocking = { then };
  });
  if (!player.get().me?.pin) unlock();
}
