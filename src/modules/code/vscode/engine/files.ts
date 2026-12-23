import { zipSync } from 'fflate';
import { clock } from '@/kernel/clock';
import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { filesFromDrop, importToPhone, pickFiles } from '@/ui/file-picker';
import { safeRelative } from '@/ui/phone-files';
import { box, notice } from './ask';
import { nameProblem, trouble } from './folders';
import { code } from './state';
import { openFile, relocate, setOpen } from './tabs';
import type { VStat } from '@/kernel/vfs';
import type { Folder } from './types';

const say = (error: unknown): void =>
  void notice(error instanceof Error ? error.message.replace(/^E[A-Z]+: /, '') : 'That did not work.', {
    severity: 'error'
  });
const reachable = (folder: Folder): boolean => {
  const down = trouble(folder);
  if (down) notice(down, { severity: 'error', source: 'Remote - SSH' });
  return !down;
};

export async function problemWith(
  volume: string,
  dir: string,
  name: string,
  old?: string
): Promise<string | null> {
  const problem = nameProblem(name);
  if (problem) return problem;
  const path = normalizePath(`${dir}/${name}`);
  return path !== old && (await vfs.exists(volume, path))
    ? `A file or folder ${basename(path)} already exists at this location. Please choose a different name.`
    : null;
}

/** 'src/app/main.ts' makes the folders on the way too. */
export async function create(folder: Folder, dir: string, name: string, type: 'file' | 'dir'): Promise<void> {
  if (!reachable(folder)) return;
  const path = normalizePath(`${dir}/${name.trim()}`);
  try {
    if (type === 'dir' || name.trim().endsWith('/')) await vfs.mkdir(folder.volume, path);
    else await vfs.write(folder.volume, path, '');
    for (let at = dirname(path); at.length > folder.root.length; at = dirname(at)) setOpen(at, true);
    if (type === 'file' && !name.trim().endsWith('/')) openFile(path);
  } catch (error) {
    say(error);
  }
}

export async function rename(folder: Folder, from: string, to: string): Promise<void> {
  if (from === to || !reachable(folder)) return;
  if (to.startsWith(`${from}/`))
    return void notice('A folder cannot be moved into itself.', { severity: 'error' });
  try {
    if (await vfs.exists(folder.volume, to)) {
      const button = await box(
        `A file or folder with the name ‘${basename(to)}’ already exists in the destination folder. Do you want to replace it?`,
        {
          detail: 'This action is irreversible!',
          buttons: ['Replace']
        }
      );
      if (!button) return;
      await vfs.rm(folder.volume, to);
    }
    await vfs.move(folder.volume, from, to);
    relocate(folder.volume, from, to);
  } catch (error) {
    say(error);
  }
}

export async function remove(folder: Folder, path: string): Promise<void> {
  if (!reachable(folder)) return;
  const stat = await vfs.stat(folder.volume, path);
  if (!stat) return;
  if (code.get().settings.confirmDelete) {
    const button = await box(
      `Are you sure you want to permanently delete ‘${stat.name}’${stat.type === 'dir' ? ' and its contents' : ''}?`,
      { detail: 'This action is irreversible!', buttons: ['Delete', 'Delete, Don’t Ask Again'] }
    );
    if (!button) return;
    if (button !== 'Delete') code.set((s) => void (s.settings.confirmDelete = false));
  }
  await vfs.rm(folder.volume, path).catch(say);
  relocate(folder.volume, path, null);
}

/** 'a.py' → 'a copy.py' → 'a copy 2.py' */
export function copyName(name: string, taken: (name: string) => boolean): string {
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  if (!taken(name)) return name;
  for (let n = 1; ; n++) {
    const next = `${stem} copy${n > 1 ? ` ${n}` : ''}${extension}`;
    if (!taken(next)) return next;
  }
}

export interface Clip {
  volume: string;
  path: string;
  cut: boolean;
}
export async function paste(folder: Folder, clip: Clip, dir: string): Promise<void> {
  if (!reachable(folder)) return;
  try {
    if (clip.cut && clip.volume === folder.volume)
      return await rename(folder, clip.path, normalizePath(`${dir}/${basename(clip.path)}`));
    if (dir === clip.path || dir.startsWith(`${clip.path}/`))
      return void notice('A folder cannot be copied into itself.', { severity: 'error' });
    const names = new Set((await vfs.list(folder.volume, dir)).map(({ name }) => name));
    const target = normalizePath(`${dir}/${copyName(basename(clip.path), (name) => names.has(name))}`);
    await vfs.copy(clip.volume, clip.path, folder.volume, target);
  } catch (error) {
    say(error);
  }
}

/** From the phone, or from the player's own device through it. */
export async function upload(folder: Folder, dir: string, directory = false): Promise<void> {
  if (!reachable(folder)) return;
  const picked = await pickFiles({
    multiple: true,
    directory,
    title: directory ? 'Upload a folder or a .zip' : 'Upload'
  });
  await place(
    folder,
    dir,
    picked.map(({ volume, path, relativePath }) => {
      // A folder arrives with its name.
      const root = directory ? basename(path.slice(0, -relativePath.length - 1)) : '';
      return { name: `${root}/${relativePath}`, read: () => vfs.read(volume, path) };
    })
  );
}
async function place(
  folder: Folder,
  dir: string,
  files: { name: string; read: () => Promise<Uint8Array> }[]
): Promise<void> {
  if (!files.length) return;
  const targets = files.map(({ name, read }) => ({ read, to: normalizePath(`${dir}/${name}`) }));
  const clash = [];
  for (const { to } of targets) if (await vfs.exists(folder.volume, to)) clash.push(basename(to));
  if (clash.length) {
    const button = await box(
      clash.length === 1
        ? `A file with the name ‘${clash[0]}’ already exists in the destination folder. Do you want to replace it?`
        : `${clash.length} files already exist in the destination folder. Do you want to replace them?`,
      { detail: 'This action is irreversible!', buttons: ['Replace'] }
    );
    if (!button) return;
  }
  try {
    for (const { read, to } of targets) await vfs.write(folder.volume, to, await read());
    if (targets.length === 1) openFile(targets[0].to);
    setOpen(dir, true);
  } catch (error) {
    say(error);
  }
}
/** Files and folders dragged in from outside the browser. */
export async function dropped(folder: Folder, dir: string, data: DataTransfer): Promise<void> {
  const sources = await filesFromDrop(data);
  if (!reachable(folder)) return;
  await place(
    folder,
    dir,
    sources.map(({ file, relativePath }) => ({
      name: safeRelative(relativePath),
      read: async () => new Uint8Array(await file.arrayBuffer())
    }))
  );
}

/** One file as it is, a folder as a .zip, into the phone's Download folder. */
export async function download(folder: Folder, path: string): Promise<void> {
  const stat = await vfs.stat(folder.volume, path);
  if (!stat) return;
  let name = stat.name || folder.name;
  let data: Uint8Array;
  if (stat.type === 'file') data = await vfs.read(folder.volume, path);
  else {
    const packed: Record<string, Uint8Array> = {};
    const start = path === '/' ? 1 : path.length + 1;
    for (const file of await vfs.tree(folder.volume, path))
      if (file.type === 'file' && !file.path.includes('/.git/'))
        packed[`${name}/${file.path.slice(start)}`] = await vfs.read(folder.volume, file.path);
    name = `${name}.zip`;
    data = zipSync(packed, { level: 6 });
  }
  await importToPhone([
    { file: new File([new Uint8Array(data)], name, { lastModified: clock.now() }), relativePath: name }
  ]);
  notice(`${name} was saved to Download.`);
}

export interface Row extends VStat {
  depth: number;
  open: boolean;
}
/** Left out of the explorer and of searches. */
export const hidden = (path: string): boolean => /(^|\/)(\.git|\.DS_Store)(\/|$)/.test(path);
/** Left out of searches and quick open only. */
export const heavy = (path: string): boolean =>
  hidden(path) ||
  /(^|\/)(node_modules|__pycache__|\.venv|venv|\.next|dist|\.ipynb_checkpoints)(\/|$)/.test(path);

/** The visible lines of the tree: folders first, then by name, what lies in closed folders left out. */
export function rowsOf(files: VStat[], root: string, open: string[]): Row[] {
  const children = new Map<string, VStat[]>();
  for (const file of files) {
    if (hidden(file.path)) continue;
    const dir = dirname(file.path);
    children.set(dir, [...(children.get(dir) ?? []), file]);
  }
  const unfolded = new Set(open);
  const out: Row[] = [];
  const walk = (dir: string, depth: number): void => {
    const list = (children.get(dir) ?? []).sort((a, b) =>
      a.type === b.type
        ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
        : a.type === 'dir'
          ? -1
          : 1
    );
    for (const file of list) {
      const isOpen = file.type === 'dir' && unfolded.has(file.path);
      out.push({ ...file, depth, open: isOpen });
      if (isOpen) walk(file.path, depth + 1);
    }
  };
  walk(root, 0);
  return out;
}
