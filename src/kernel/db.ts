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

const STATE = 'mirrorworld';
const FILES = 'mirrorworld-fs';
/** State: one entry per slice, plus `DISKS_KEY`. */
export const stateStore = lastingStore(STATE, 'slices');
/** The player's files (vfs). */
export const fileStore = lastingStore(FILES, 'files');

/** For databases that cannot be opened any more. */
export const deleteDatabases = async (): Promise<void> =>
  void (await Promise.all(
    [STATE, FILES].map(
      (name) =>
        new Promise<void>((resolve, reject) => {
          const gone = indexedDB.deleteDatabase(name);
          gone.onsuccess = () => resolve();
          gone.onerror = () =>
            reject(gone.error ?? new Error('The browser cannot delete the broken database.'));
          gone.onblocked = () =>
            reject(new Error('Close every other tab this world is open in, and try again.'));
        })
    )
  ));

/** Which set of disks belongs to the saved state. It is kept with the state so that both change in one transaction. */
export const DISKS_KEY = '#disks';
