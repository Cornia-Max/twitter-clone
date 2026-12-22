import { MINUTE, SECOND } from './clock';
import { deleteDatabases } from './db';
import { createSlice, slices } from './slice';
import { isSpared, keepFiles, keepSpare, readFiles, readSpare, spareInfo } from './spare';
import { vfs } from './vfs';
import type { SpareInfo, SpareState } from './spare';
import type { Ms, Unsubscribe } from '@/contracts/common';

/* Keeps the copy beside the database up to date (./spare.ts) and asks the browser to leave the database alone. All times
   in here are real ones: this is about the browser, not about the world. */

export const keeping = createSlice(
  'keeping',
  () => ({
    /** The last copies, `null` when there is none. */
    now: null as SpareInfo | null,
    before: null as SpareInfo | null,
    /** The browser has promised not to delete the world to make room. Null: not known yet. */
    safe: null as boolean | null,
    /** This world was brought back from its copy when the page was loaded; the moment the copy was made. */
    rescuedFrom: 0 as Ms,
    /** The last attempt did not work: no room, or a browser that cannot do it. */
    failed: false
  }),
  { persist: false }
);

const EVERY: Ms = 3 * MINUTE;
const FILES_EVERY: Ms = 8 * MINUTE;
/** Not right after the start: a version that breaks the world would break the copy as well. */
const FIRST: Ms = 25 * SECOND;
/** Whoever switches back and forth between apps does not need a copy each time. */
const LEAVING: Ms = 20 * SECOND;
const BYTES = 12e6;
/** Large files, and what a machine came with, only as far as there is room after everything else. */
const rank = (volume: string, size: number): number =>
  (size > 200_000 ? 2 : 0) + (volume.startsWith('sys_') ? 1 : 0);

let build = '';
const done = { changes: -1, at: 0 as Ms, files: -1, filesAt: 0 as Ms };
let working: Promise<void> | undefined;

const look = (): void =>
  keeping.set((s) => void Object.assign(s, { now: spareInfo('now'), before: spareInfo('before') }));

async function copyFiles(): Promise<void> {
  const changes = vfs.changes();
  const list: { volume: string; path: string; size: number; mtime: Ms }[] = [];
  for (const volume of await vfs.volumes())
    for (const { path, size, mtime, type } of await vfs.tree(volume))
      if (type === 'file' && isSpared(path, size)) list.push({ volume, path, size, mtime });
  list.sort((a, b) => rank(a.volume, a.size) - rank(b.volume, b.size) || b.mtime - a.mtime);
  const files = [];
  let bytes = 0;
  for (const { volume, path, size } of list) {
    if (bytes + size > BYTES) continue;
    // A running program may have deleted it since.
    const data = await vfs.raw(volume, path).catch(() => null);
    if (data === null) continue;
    bytes += size;
    files.push({ volume, path, data });
  }
  if (!slices.mayWrite()) return;
  await keepFiles(files, slices.mayWrite);
  Object.assign(done, { files: changes, filesAt: Date.now() });
}

async function copyState(): Promise<void> {
  if (await slices.heal())
    console.error('[keep] the browser had dropped the database: everything is written again');
  const disks = await vfs.inUse();
  const changes = slices.changes();
  const kept = await keepSpare('now', { parts: slices.snapshot(), disks }, build, slices.mayWrite);
  if (!slices.mayWrite()) return;
  keeping.set((s) => void (s.failed = !kept));
  Object.assign(done, { changes, at: Date.now() });
  look();
}

/** Brings the copy up to date. `files`: those too, however long ago the last time was. */
export function keepNow({ files = false } = {}): Promise<void> {
  working ??= (async () => {
    try {
      if (!slices.mayWrite()) return;
      if (slices.changes() !== done.changes) await copyState();
      if (vfs.changes() !== done.files && (files || Date.now() - done.filesAt >= FILES_EVERY))
        await copyFiles();
    } catch (error) {
      console.error('[keep] the copy of the world could not be made', error);
      keeping.set((s) => void (s.failed = true));
    } finally {
      working = undefined;
    }
  })();
  return working;
}

/** When the browser has deleted the files, those in the copy go back to where they were. Returns how many. */
export async function bringFilesBack(): Promise<number> {
  if (!slices.wasRescued() && (await vfs.volumes()).length) return 0;
  let back = 0;
  for (const { volume, path, data } of await readFiles()) {
    if (await vfs.exists(volume, path)) continue;
    await vfs.write(volume, path, data);
    back++;
  }
  return back;
}

const ANEW = 'mirrorworld:anew';
/** The database cannot be read any more: starts again without it, from the copy. */
export function startFromCopy(): void {
  slices.release();
  sessionStorage.setItem(ANEW, '1');
  location.reload();
}
/** The second half of it, in the new page: nothing can be deleted while this one has it open. */
export async function clearBroken(): Promise<void> {
  if (sessionStorage.getItem(ANEW) !== '1') return;
  sessionStorage.removeItem(ANEW);
  if (spareInfo('now')) await deleteDatabases();
}

/** Puts the world back the way it was before the last update. Reload the page afterwards. */
export async function undoUpdate(): Promise<void> {
  const copy = await readSpare('before');
  if (!copy) throw new Error('The copy from before the update cannot be read.');
  await slices.goBackTo(copy);
}

/**
 * Chrome decides without asking anybody, by how much a site is used: on the first day it says no, and yes to one that is
 * on the home screen or that is opened a lot. So it is asked again and again. Firefox would ask the player each time.
 */
export async function askToStay(): Promise<boolean> {
  const { storage } = navigator;
  if (!storage?.persisted) return false;
  const safe =
    (await storage.persisted()) ||
    (!/Firefox/.test(navigator.userAgent) && (await storage.persist?.()) === true);
  if (keeping.get().safe !== safe) keeping.set((s) => void (s.safe = safe));
  return safe;
}

/** The version a world was last lived in, as it stands on disk. */
const lastBuild = (found: SpareState | undefined): string => {
  const state = found?.parts.get('updates')?.state as { build?: string } | undefined;
  return state?.build ?? '';
};

/** `version`: of the site; empty in development. */
export function startKeeping(version: string): Unsubscribe {
  build = version;
  const rescued = slices.wasRescued() ? (spareInfo('now')?.at ?? 0) : 0;
  look();
  if (rescued) keeping.set((s) => void (s.rescuedFrom = rescued));
  const found = slices.takeFound();
  const old = lastBuild(found);
  const timers = [
    // The way the version before this one left it: this one may turn out to break something.
    ...(found && version && old && old !== version
      ? [
          setTimeout(
            () => void keepSpare('before', found, old, slices.mayWrite).then(look, () => undefined),
            2 * SECOND
          )
        ]
      : []),
    setTimeout(() => void askToStay().catch(() => undefined), 4 * SECOND),
    setTimeout(() => void keepNow({ files: true }), FIRST)
  ];
  const beat = setInterval(() => {
    if (!document.hidden && Date.now() - done.at >= EVERY && done.at) void keepNow();
  }, 30 * SECOND);
  const ask = setInterval(() => {
    if (!keeping.get().safe) void askToStay().catch(() => undefined);
  }, 20 * MINUTE);
  const onHide = (): void => {
    if (document.hidden && done.at && Date.now() - done.at >= LEAVING) void keepNow();
  };
  const onInstalled = (): void => void askToStay().catch(() => undefined);
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('appinstalled', onInstalled);
  return () => {
    timers.forEach(clearTimeout);
    clearInterval(beat);
    clearInterval(ask);
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('appinstalled', onInstalled);
  };
}
