import { clock, MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';

/** Who has shown a finger or the PIN. Forgotten when the page closes, and after ten minutes without a tap. */
export const session = createSlice('bankSession', () => ({ until: {} as Record<string, number> }), {
  persist: false
});
export const isOpen = (key: string): boolean => (session.get().until[key] ?? 0) > clock.now();
export const keepOpen = (key: string): void =>
  session.set((s) => void (s.until[key] = clock.now() + 10 * MINUTE));
export const lock = (key: string): void => session.set((s) => void delete s.until[key]);
