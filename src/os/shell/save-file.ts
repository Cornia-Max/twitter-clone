import { useEffect, useReducer } from 'react';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { getPlayer, playerName } from '@/world/player';
import { settings } from '@/world/settings';

/* The world as a file on the player's real device: the one copy that outlives whatever happens to the browser. */

/** A file that is made in passing has to be ready in a moment; the weights of a model would take minutes. */
const LARGEST = 25e6;

const ASK_AGAIN = 3 * DAY;
export const fileMade = (): void =>
  settings.set((s) => void Object.assign(s, { fileSavedAt: Date.now(), fileAskAt: Date.now() + ASK_AGAIN }));

/** `quick`: leaves the largest files out. */
export async function saveFile({ quick = false } = {}): Promise<{ name: string; size: number }> {
  const { backupName, exportWorld, saveToDevice } = await import('@/modules/settings/engine/backup');
  const blob = await exportWorld(getPlayer() ? playerName() : null, undefined, {
    ...(quick && { largest: LARGEST })
  });
  const name = backupName();
  saveToDevice(blob, name);
  fileMade();
  return { name, size: blob.size };
}

/** Before an update, twice a day at most. */
export const fileIsDue = (): boolean =>
  settings.get().fileBeforeUpdate && Date.now() - settings.get().fileSavedAt > 12 * HOUR;

/** Somebody who has just begun has nothing to lose yet. */
const NOT_YET = 10 * MINUTE;
export const askForFileLater = (): void => settings.set((s) => void (s.fileAskAt = Date.now() + ASK_AGAIN));

/** It is time for the phone to ask for a file. The first question comes a while after the start. */
export function useFileWanted(): boolean {
  const askAt = settings.use((s) => s.fileAskAt);
  const [, look] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (!askAt) settings.set((s) => void (s.fileAskAt = Date.now() + NOT_YET));
    const timer = setInterval(look, MINUTE);
    return () => clearInterval(timer);
  }, [askAt]);
  return askAt > 0 && Date.now() >= askAt;
}
