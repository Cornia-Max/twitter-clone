import { findProgram, PROGRAM_NAMES } from './registry';
import { termuxRepo } from './termux/repo';

let asked = false;
/** Fetches every program while there is a network, so that a terminal keeps its commands when it drops. */
export function fetchAhead(): void {
  if (asked || typeof window === 'undefined') return;
  asked = true;
  setTimeout(async () => {
    try {
      await Promise.all([import('./help'), import('../complete')]);
      for (const name of PROGRAM_NAMES) await findProgram(name)?.();
      await termuxRepo();
    } catch {
      asked = false;
    }
  }, 2500);
}
