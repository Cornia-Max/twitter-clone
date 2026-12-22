import { MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';

/**
 * Who has shown a finger or the PIN. Forgotten when the page closes, and after ten minutes without a tap. Those are
 * minutes of the person at the screen: a world running 600 times as fast would lock after a second.
 */
export const session = createSlice('bankSession', () => ({ until: {} as Record<string, number> }), {
  persist: false
});
export const isOpen = (key: string): boolean => (session.get().until[key] ?? 0) > Date.now();
export const keepOpen = (key: string): void =>
  session.set((s) => void (s.until[key] = Date.now() + 10 * MINUTE));
export const lock = (key: string): void => session.set((s) => void delete s.until[key]);
