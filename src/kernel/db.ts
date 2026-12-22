import { createStore } from 'idb-keyval';
import type { UseStore } from 'idb-keyval';

/** Browsers sometimes drop a connection without telling; the next call then opens a new one. */
function lastingStore(database: string, table: string): UseStore {
  let open: UseStore | undefined;
  return async (mode, callback) => {
    open ??= createStore(database, table);
    try {
      return await open(mode, callback);
    } catch (error) {
      if (['InvalidStateError', 'UnknownError'].includes((error as Error | null)?.name ?? ''))
        open = undefined;
      throw error;
    }
  };
}

/** State: one entry per slice, plus `DISKS_KEY`. */
export const stateStore = lastingStore('mirrorworld', 'slices');
/** The player's files (vfs). */
export const fileStore = lastingStore('mirrorworld-fs', 'files');

/** Which set of disks belongs to the saved state. It is kept with the state so that both change in one transaction. */
export const DISKS_KEY = '#disks';
