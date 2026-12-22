import type { RuntimeService } from '@/contracts/runtime';
import type { Unsubscribe } from '@/contracts/common';

export const openPython: RuntimeService['openPython'] = () => {
  throw new Error('Python is not available');
};

/** Listeners and warm-up. Called once at boot. */
export function startPython(): Unsubscribe[] {
  return [];
}
