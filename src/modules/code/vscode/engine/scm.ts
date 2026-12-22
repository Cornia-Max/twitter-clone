import { useEffect } from 'react';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { readStatus } from './git';
import { inFolder } from './folders';
import type { GitState, Letter } from './git';
import type { Folder } from './types';

/** `null` for a folder that is no repository; absent until git has answered. */
export const scm = createSlice(
  'vscode_scm',
  () => ({ states: {} as Record<string, GitState | null>, busy: '' }),
  { persist: false }
);

const pending = new Map<string, Promise<void>>();
/** Asks git again. Calls that come while it works are answered by one more run after it. */
export async function refresh(folder: Folder): Promise<void> {
  const running = pending.get(folder.id);
  if (running) {
    if (again.has(folder.id)) return running;
    again.add(folder.id);
    await running;
    again.delete(folder.id);
  }
  const work = readStatus(folder)
    .then((state) => scm.set((s) => void (s.states[folder.id] = state)))
    .catch(() => scm.set((s) => void (s.states[folder.id] = null)))
    .finally(() => pending.delete(folder.id));
  pending.set(folder.id, work);
  return work;
}
const again = new Set<string>();

export const stateOf = (folder: Folder | null): GitState | null | undefined =>
  folder ? scm.get().states[folder.id] : null;
export const useScm = (folder: Folder | null): GitState | null | undefined =>
  scm.use((s) => ({ state: folder ? s.states[folder.id] : null })).state;

/** Keeps the state of the open folder fresh while the window is there. */
export function useScmWatch(folder: Folder | null): void {
  useEffect(() => {
    if (!folder) return;
    void refresh(folder);
    let timer: ReturnType<typeof setTimeout>;
    const start = folder.root === '/' ? '/' : `${folder.root}/`;
    const off = vfs.watch(folder.volume, (paths) => {
      if (!paths.some((path) => path.startsWith(start))) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(folder), 400);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [folder]);
}

/** Runs one action at a time with the progress line on. */
export async function act(
  folder: Folder,
  what: string,
  work: (state: GitState) => Promise<boolean>
): Promise<boolean> {
  const state = stateOf(folder);
  if (!state || scm.get().busy) return false;
  scm.set((s) => void (s.busy = what));
  try {
    return await work(state);
  } finally {
    scm.set((s) => void (s.busy = ''));
    await refresh(folder);
  }
}

export const LETTER_COLOUR: Record<Letter, string> = {
  M: 'var(--v-modified)',
  A: 'var(--v-added)',
  D: 'var(--v-removed)',
  U: 'var(--v-untracked)',
  R: 'var(--v-untracked)',
  '!': 'var(--v-conflict)'
};
/** What happened to each file and to the directories above it, for the explorer and the tabs. */
export function marksOf(folder: Folder, state: GitState | null | undefined): Map<string, Letter> {
  const marks = new Map<string, Letter>();
  if (!state) return marks;
  for (const { path, letter } of [...state.staged, ...state.changes, ...state.conflicts])
    marks.set(inFolder(folder, path), letter);
  for (const [path, letter] of [...marks])
    for (let at = path.lastIndexOf('/'); at > folder.root.length; at = path.lastIndexOf('/', at - 1)) {
      const dir = path.slice(0, at);
      if (!marks.has(dir) || letter === '!') marks.set(dir, letter === 'D' ? 'M' : letter);
    }
  return marks;
}
