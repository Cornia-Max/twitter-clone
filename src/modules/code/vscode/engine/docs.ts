import { useEffect } from 'react';
import { clock } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { isBinary, textOf } from '../../git/store';
import { box, notice } from './ask';
import { trouble } from './folders';
import { code } from './state';
import type { Folder } from './types';

/** Files bigger than this are not opened as text without asking. */
export const HUGE = 5_000_000;

export interface OnDisk {
  text: string;
  size: number;
  binary: boolean;
  missing?: boolean;
}
/** What open files look like on their disk, kept up to date while anything shows them. */
export const disk = createSlice('vscode_disk', () => ({ files: {} as Record<string, OnDisk> }), {
  persist: false
});

export const keyFor = (volume: string, path: string): string => `${volume}:${path}`;

export async function readDisk(volume: string, path: string): Promise<OnDisk> {
  const stat = await vfs.stat(volume, path);
  let found: OnDisk = { text: '', size: 0, binary: false, missing: true };
  if (stat?.type === 'file') {
    const data = await vfs.read(volume, path);
    const binary = isBinary(data);
    found = { text: binary || data.length > HUGE ? '' : textOf(data), size: data.length, binary };
  }
  disk.set((s) => void (s.files[keyFor(volume, path)] = found));
  return found;
}

const users = new Map<string, number>();
/** Loads a file and follows changes that others make to it. */
export function useDisk(volume: string | undefined, path: string): OnDisk | undefined {
  const key = keyFor(volume ?? '', path);
  useEffect(() => {
    if (!volume) return;
    users.set(key, (users.get(key) ?? 0) + 1);
    void readDisk(volume, path);
    const off = vfs.watch(volume, (paths) => {
      if (paths.includes(path)) void readDisk(volume, path);
    });
    return () => {
      off();
      const left = (users.get(key) ?? 1) - 1;
      if (left) users.set(key, left);
      else {
        users.delete(key);
        disk.set((s) => void delete s.files[key]);
      }
    };
  }, [volume, path, key]);
  return disk.use((s) => ({ file: s.files[key] })).file;
}

export const isDirty = (volume: string, path: string): boolean => keyFor(volume, path) in code.get().drafts;

/** The text as the editor shows it: unsaved changes first. */
export async function currentText(volume: string, path: string): Promise<string> {
  return code.get().drafts[keyFor(volume, path)]?.text ?? (await vfs.readText(volume, path));
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
export function edit(folder: Folder, path: string, text: string): void {
  const key = keyFor(folder.volume, path);
  const known = disk.get().files[key];
  code.set((s) => {
    const draft = s.drafts[key];
    if (known && !known.missing && text === known.text) delete s.drafts[key];
    else if (draft) Object.assign(draft, { text, at: clock.now() });
    else s.drafts[key] = { text, base: known?.text ?? '', at: clock.now() };
  });
  clearTimeout(timers.get(key));
  if (code.get().settings.autoSave === 'afterDelay')
    timers.set(
      key,
      setTimeout(() => void save(folder, path), 1000)
    );
}

const tidy = (text: string): string => `${text.replace(/[ \t]+$/gm, '').replace(/\n+$/, '')}\n`;

export async function save(folder: Folder, path: string): Promise<boolean> {
  const key = keyFor(folder.volume, path);
  clearTimeout(timers.get(key));
  const draft = code.get().drafts[key];
  if (!draft) return true;
  const name = path.slice(path.lastIndexOf('/') + 1);
  const down = trouble(folder);
  if (down) {
    notice(`Failed to save ‘${name}’: ${down}`, { severity: 'error' });
    return false;
  }
  const now = (await vfs.exists(folder.volume, path)) ? await vfs.readText(folder.volume, path) : null;
  if (now !== null && now !== draft.base && now !== draft.text) {
    const button = await box(`Failed to save ‘${name}’: The content of the file is newer.`, {
      detail:
        'Something else wrote to the file while you were editing. Compare your version with the file, or overwrite it.',
      buttons: ['Overwrite', 'Take the File’s Version']
    });
    if (!button) return false;
    if (button !== 'Overwrite') {
      code.set((s) => void delete s.drafts[key]);
      await readDisk(folder.volume, path);
      return true;
    }
  }
  const text = code.get().settings.trimOnSave && draft.text.trim() ? tidy(draft.text) : draft.text;
  try {
    await vfs.write(folder.volume, path, text);
  } catch (error) {
    notice(`Failed to save ‘${name}’: ${error instanceof Error ? error.message : 'unknown error'}`, {
      severity: 'error'
    });
    return false;
  }
  await readDisk(folder.volume, path);
  // Typing went on while the disk was busy: what was typed since stays unsaved.
  code.set((s) => {
    const latest = s.drafts[key];
    if (!latest) return;
    if (latest.text === draft.text) delete s.drafts[key];
    else latest.base = text;
  });
  return true;
}

export const dirtyIn = (folder: Folder, drafts = code.get().drafts): string[] => {
  const start = `${folder.volume}:${folder.root === '/' ? '/' : `${folder.root}/`}`;
  return Object.keys(drafts)
    .filter((key) => key.startsWith(start))
    .map((key) => key.slice(folder.volume.length + 1));
};
export async function saveAll(folder: Folder): Promise<void> {
  for (const path of dirtyIn(folder)) await save(folder, path);
}
export const revert = (volume: string, path: string): void =>
  code.set((s) => void delete s.drafts[keyFor(volume, path)]);
