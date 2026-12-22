import type { RuntimeService } from '@/contracts/runtime';
import type { Unsubscribe } from '@/contracts/common';

export const openShell: RuntimeService['openShell'] = () => {
  throw new Error('No shell available');
};

/** Listeners. Called once at boot. */
export function startShell(): Unsubscribe[] {
  return [];
}
