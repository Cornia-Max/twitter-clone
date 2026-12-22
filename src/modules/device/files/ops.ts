import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { freePath } from '@/ui/phone-files';
import { mimeOf } from '@/ui/mime';
import type { VStat } from '@/kernel/vfs';

export interface FileRef {
  volume: string;
  path: string;
}

export type Category = 'images' | 'videos' | 'audio' | 'documents' | 'archives' | 'code' | 'other';

const DOCUMENT =
  /^application\/(pdf|msword|vnd\.openxmlformats|x-ipynb)|^text\/(plain|markdown|csv|tab-separated)/;
const CODE =
  /^text\/(html|css|javascript|typescript|x-python|x-shellscript|xml|yaml)|^application\/(json|x-ndjson|wasm)/;

export function categoryOf(path: string): Category {
  const mime = mimeOf(path);
  if (mime.startsWith('image/')) return 'images';
  if (mime.startsWith('video/')) return 'videos';
  if (mime.startsWith('audio/')) return 'audio';
  if (/zip|gzip|x-tar/.test(mime)) return 'archives';
  if (DOCUMENT.test(mime)) return 'documents';
  if (CODE.test(mime)) return 'code';
  return 'other';
}

/** Text the phone can show and an editor can open. */
export const isText = (path: string): boolean => {
  const mime = mimeOf(path);
  return (
    mime.startsWith('text/') ||
    /json|ndjson|ipynb/.test(mime) ||
    (mime === 'application/octet-stream' &&
      /(^|\/)(\.?[\w-]+|Dockerfile|Makefile|LICENSE)$|\.(ini|cfg|conf|env|lock|rs|go|java|kt|c|h|cpp|rb|php|sql|vue|svelte)$/i.test(
        path
      ))
  );
};

/** What is wrong with a new name, in Android's words; null when it can be used. */
export function nameProblem(name: string, taken: string[], current?: string): string | null {
  const clean = name.trim();
  if (!clean) return 'Enter a name';
  if (clean === '.' || clean === '..' || /[/\\:*?"<>|\u0000-\u001f]/.test(clean))
    return 'This name contains characters that are not allowed';
  if (new TextEncoder().encode(clean).length > 255) return 'This name is too long';
  if (clean !== current && taken.some((other) => other.toLowerCase() === clean.toLowerCase()))
    return 'This name is already in use';
  return null;
}

/** Deployed snapshots are what visitors get; nobody edits them in place. */
export const isReadOnly = (volume: string): boolean => volume.startsWith('dep_');

const inside = (dir: string, path: string): boolean =>
  dir === '/' || path === dir || path.startsWith(`${dir}/`);

export class FileProblem extends Error {}

export async function transfer(
  items: FileRef[],
  to: { volume: string; dir: string },
  how: 'copy' | 'move'
): Promise<FileRef[]> {
  if (isReadOnly(to.volume)) throw new FileProblem('This folder is read-only');
  const done: FileRef[] = [];
  for (const { volume, path } of items) {
    if (volume === to.volume && inside(path, to.dir))
      throw new FileProblem(`Can’t ${how} a folder into itself`);
    if (how === 'move' && isReadOnly(volume)) throw new FileProblem('This folder is read-only');
    if (how === 'move' && volume === to.volume && dirname(path) === normalizePath(to.dir)) {
      done.push({ volume, path });
      continue;
    }
    const target = await freePath(to.volume, `${to.dir}/${basename(path)}`);
    if (how === 'move' && volume === to.volume) await vfs.move(volume, path, target);
    else {
      await vfs.copy(volume, path, to.volume, target);
      if (how === 'move') await vfs.rm(volume, path);
    }
    done.push({ volume: to.volume, path: target });
  }
  return done;
}

export async function rename({ volume, path }: FileRef, name: string): Promise<string> {
  const siblings = (await vfs.list(volume, dirname(path))).map((entry) => entry.name);
  const problem = nameProblem(name, siblings, basename(path));
  if (problem) throw new FileProblem(problem);
  const target = normalizePath(`${dirname(path)}/${name.trim()}`);
  if (target !== path) await vfs.move(volume, path, target);
  return target;
}

export async function newFolder(volume: string, dir: string, name: string): Promise<string> {
  const problem = nameProblem(
    name,
    (await vfs.list(volume, dir)).map((entry) => entry.name)
  );
  if (problem) throw new FileProblem(problem);
  const path = normalizePath(`${dir}/${name.trim()}`);
  await vfs.mkdir(volume, path);
  return path;
}

/** Size and number of files of a folder, or of the file itself. */
export async function measure({ volume, path }: FileRef): Promise<{ size: number; files: number }> {
  const self = await vfs.stat(volume, path);
  if (!self) return { size: 0, files: 0 };
  if (self.type === 'file') return { size: self.size, files: 1 };
  const files = (await vfs.tree(volume, path)).filter((entry) => entry.type === 'file');
  return { size: files.reduce((sum, file) => sum + file.size, 0), files: files.length };
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((value, i) => value === b[i]);

/** Groups of identical files, the oldest first in each. Only files of equal size are read. */
export async function duplicates(volume: string, files: VStat[]): Promise<VStat[][]> {
  const bySize = Map.groupBy(
    files.filter((file) => file.size > 0),
    (file) => file.size
  );
  const groups: VStat[][] = [];
  for (const same of bySize.values()) {
    if (same.length < 2) continue;
    const kinds: { data: Uint8Array; files: VStat[] }[] = [];
    for (const file of same) {
      const data = await vfs.read(volume, file.path);
      const kind = kinds.find((k) => sameBytes(k.data, data));
      if (kind) kind.files.push(file);
      else kinds.push({ data, files: [file] });
    }
    groups.push(...kinds.map((kind) => kind.files).filter((list) => list.length > 1));
  }
  return groups.map((group) => group.sort((a, b) => a.mtime - b.mtime));
}

/** One file as itself, several or folders as a zip. Hands it to the browser's own download. */
export async function exportToDevice(items: FileRef[]): Promise<{ name: string; bytes: number }> {
  const stats = await Promise.all(items.map(({ volume, path }) => vfs.stat(volume, path)));
  let name: string;
  let data: Uint8Array;
  if (items.length === 1 && stats[0]?.type === 'file') {
    name = basename(items[0].path);
    data = await vfs.read(items[0].volume, items[0].path);
  } else {
    const { zipSync } = await import('fflate');
    const entries: Record<string, Uint8Array> = {};
    for (const [i, { volume, path }] of items.entries()) {
      const base = basename(path) || volume;
      if (stats[i]?.type === 'file') entries[base] = await vfs.read(volume, path);
      else
        for (const file of await vfs.tree(volume, path))
          if (file.type === 'file')
            entries[`${base}/${file.path.slice(path === '/' ? 1 : path.length + 1)}`] = await vfs.read(
              volume,
              file.path
            );
    }
    name = `${items.length === 1 ? basename(items[0].path) || 'files' : 'files'}.zip`;
    data = zipSync(entries, { level: 6 });
  }
  const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: mimeOf(name) }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return { name, bytes: data.length };
}

export async function zipFiles(items: FileRef[], to: FileRef): Promise<string> {
  const { zipSync } = await import('fflate');
  const entries: Record<string, Uint8Array> = {};
  for (const { volume, path } of items) {
    const stat = await vfs.stat(volume, path);
    if (stat?.type === 'file') entries[basename(path)] = await vfs.read(volume, path);
    else
      for (const file of await vfs.tree(volume, path))
        if (file.type === 'file')
          entries[`${basename(path)}/${file.path.slice(path.length + 1)}`] = await vfs.read(
            volume,
            file.path
          );
  }
  const target = await freePath(to.volume, to.path);
  await vfs.write(to.volume, target, zipSync(entries, { level: 6 }));
  return target;
}

export type SortBy = 'name' | 'nameDown' | 'newest' | 'oldest' | 'largest' | 'smallest';
export const SORTS: [SortBy, string][] = [
  ['newest', 'Newest date first'],
  ['oldest', 'Oldest date first'],
  ['largest', 'Largest first'],
  ['smallest', 'Smallest first'],
  ['name', 'Name A to Z'],
  ['nameDown', 'Name Z to A']
];
const byName = (a: VStat, b: VStat): number =>
  a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const ORDER: Record<SortBy, (a: VStat, b: VStat) => number> = {
  name: byName,
  nameDown: (a, b) => byName(b, a),
  newest: (a, b) => b.mtime - a.mtime,
  oldest: (a, b) => a.mtime - b.mtime,
  largest: (a, b) => b.size - a.size,
  smallest: (a, b) => a.size - b.size
};
/** Folders stay on top. */
export const sortEntries = (entries: VStat[], by: SortBy): VStat[] =>
  [...entries].sort((a, b) => (a.type === b.type ? ORDER[by](a, b) : a.type === 'dir' ? -1 : 1));
