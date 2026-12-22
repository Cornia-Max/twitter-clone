import { basename, dirname, normalizePath, vfs } from '@/kernel/vfs';
import { accepts, mimeOf } from './mime';
import { vfsUrl } from './media-url';

export interface PickedFile {
  volume: string;
  path: string;
  name: string;
  mime: string;
  sizeBytes: number;
  /** `vfs:<volume>:<path>`, for <Media> and useMediaUrl. */
  url: string;
  /** Path below the chosen folder or zip ('src/app.js'); the plain name for single files. */
  relativePath: string;
}

export const PHONE = 'phone';
const MB = 1_000_000;
export const LIMITS = { file: 400 * MB, unzipped: 600 * MB, files: 5000 };

/** Never part of a site: installed packages, version control, OS droppings. */
const JUNK = /(^|\/)(node_modules|\.git|__MACOSX|\.next|\.DS_Store|Thumbs\.db)(\/|$)/;

export function describeFile(
  volume: string,
  file: { path: string; size: number },
  root = dirname(file.path)
): PickedFile {
  return {
    volume,
    path: file.path,
    name: basename(file.path),
    mime: mimeOf(file.path),
    sizeBytes: file.size,
    url: vfsUrl(volume, file.path),
    relativePath: file.path.slice(root === '/' ? 1 : root.length + 1)
  };
}

/** 'photo.png' → 'photo (1).png' when it is taken, like Android's download manager. */
export async function freePath(volume: string, wanted: string): Promise<string> {
  const path = normalizePath(wanted);
  const name = basename(path);
  const dot = name.lastIndexOf('.');
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
  let candidate = path;
  for (let n = 1; await vfs.exists(volume, candidate); n++)
    candidate = normalizePath(`${dirname(path)}/${stem} (${n})${extension}`);
  return candidate;
}

/** Drops '..', absolute prefixes and Windows separators: archives are untrusted. */
export const safeRelative = (path: string): string => normalizePath(`/${path.replace(/\\/g, '/')}`).slice(1);

/** The folder everything is wrapped in, if there is exactly one ('my-site/index.html', 'my-site/app.js' → 'my-site'). */
export function commonRoot(paths: string[]): string {
  const first = paths[0]?.split('/')[0];
  return first && paths.every((path) => path.startsWith(`${first}/`)) ? first : '';
}

export interface SourceFile {
  file: File;
  /** Set for folders: 'my-site/src/app.js'. */
  relativePath: string;
}

export interface ImportResult {
  files: PickedFile[];
  skipped: { name: string; reason: string }[];
}

/** Copies files from the player's real device into the phone's Download folder. */
export async function importToPhone(
  input: SourceFile[],
  options: { accept?: string; onProgress?: (done: number, total: number) => void } = {}
): Promise<ImportResult> {
  const files: PickedFile[] = [];
  const skipped: ImportResult['skipped'] = [];
  const roots = new Map<string, string>();
  const wanted = input.filter(({ relativePath }) => !JUNK.test(relativePath));
  for (const [i, { file, relativePath }] of wanted.entries()) {
    options.onProgress?.(i, wanted.length);
    const path = safeRelative(relativePath || file.name);
    if (!accepts(options.accept, file.name, file.type || undefined)) {
      skipped.push({ name: file.name, reason: 'file type not supported here' });
      continue;
    }
    if (file.size > LIMITS.file) {
      skipped.push({ name: file.name, reason: `larger than ${LIMITS.file / MB} MB` });
      continue;
    }
    if (files.length >= LIMITS.files) {
      skipped.push({ name: file.name, reason: `more than ${LIMITS.files} files` });
      continue;
    }
    const slash = path.indexOf('/');
    let target: string;
    let root = '/Download';
    if (slash > 0) {
      const folder = path.slice(0, slash);
      root = roots.get(folder) ?? (await freePath(PHONE, `/Download/${folder}`));
      roots.set(folder, root);
      target = `${root}/${path.slice(slash + 1)}`;
    } else target = await freePath(PHONE, `/Download/${path}`);
    try {
      const data = new Uint8Array(await file.arrayBuffer());
      await vfs.write(PHONE, target, data);
      files.push(describeFile(PHONE, { path: normalizePath(target), size: data.length }, root));
    } catch (error) {
      const full = error instanceof DOMException && error.name === 'QuotaExceededError';
      skipped.push({ name: file.name, reason: full ? 'not enough storage left' : 'could not be read' });
    }
  }
  options.onProgress?.(wanted.length, wanted.length);
  return { files, skipped };
}

/** Everything in a drop, folders included. Must be called synchronously from the drop event. */
export async function filesFromDrop(data: DataTransfer): Promise<SourceFile[]> {
  const entries = [...data.items].flatMap((item) => item.webkitGetAsEntry?.() ?? []);
  if (!entries.length) return [...data.files].map((file) => ({ file, relativePath: file.name }));
  const out: SourceFile[] = [];
  const walk = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    const path = `${prefix}${entry.name}`;
    if (JUNK.test(path) || out.length > LIMITS.files) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject)
      );
      out.push({ file, relativePath: path });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // readEntries answers in batches of 100 until it is empty.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject)
      );
      if (!batch.length) return;
      for (const child of batch) await walk(child, `${path}/`);
    }
  };
  for (const entry of entries) await walk(entry, '');
  return out;
}

/** Unpacks a zip next to itself into a folder of the same name and returns its files. */
export async function unzipInPlace(volume: string, path: string): Promise<PickedFile[]> {
  const { unzip } = await import('fflate');
  const data = await vfs.read(volume, path);
  let total = 0;
  let count = 0;
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(
      data,
      {
        filter: (file) => {
          if (file.name.endsWith('/') || JUNK.test(file.name)) return false;
          total += file.originalSize;
          count++;
          return total <= LIMITS.unzipped && count <= LIMITS.files;
        }
      },
      (error, result) => (error ? reject(error) : resolve(result))
    )
  );
  if (total > LIMITS.unzipped || count > LIMITS.files) throw new Error('This archive is too large.');
  const names = Object.keys(entries);
  if (!names.length) throw new Error('This archive is empty.');
  const wrapper = commonRoot(names.map(safeRelative));
  const root = await freePath(volume, path.replace(/\.zip$/i, ''));
  const files: PickedFile[] = [];
  for (const name of names) {
    const relative = safeRelative(name).slice(wrapper ? wrapper.length + 1 : 0);
    if (!relative) continue;
    const target = normalizePath(`${root}/${relative}`);
    await vfs.write(volume, target, entries[name]);
    files.push(describeFile(volume, { path: target, size: entries[name].length }, root));
  }
  return files;
}

/** All files of a folder with paths relative to it, without the junk. */
export async function filesBelow(volume: string, dir: string): Promise<PickedFile[]> {
  return (await vfs.tree(volume, dir))
    .filter((entry) => entry.type === 'file' && !JUNK.test(entry.path))
    .map((entry) => describeFile(volume, entry, dir));
}
