import { strToU8, unzip, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { stopWorld } from '@/kernel/world';
import { extensionOf } from '@/ui/mime';
import { volumeNames } from './volumes';

/*
 * A world as a zip:
 *   manifest.json                  what this is, when and which version
 *   state/<slice>.json             every slice except secrets
 *   files/<volume>/<path>          the player's files
 *   folders.json                   directories, so empty ones survive
 */
const FORMAT = 1;

export interface Manifest {
  app: 'mirrorworld';
  format: number;
  exportedAt: string;
  player: string | null;
  files: number;
}

/** Already compressed: storing them is faster and no larger. */
const PACKED = new Set(
  'png jpg jpeg gif webp avif mp4 webm mov mp3 m4a ogg opus zip gz tgz xz zst 7z rar woff woff2 pdf whl parquet'.split(
    ' '
  )
);

export type Progress = (done: number, total: number) => void;

/** Everything except keys. Files are added one by one, so a large world does not have to fit in memory twice. */
export async function exportWorld(player: string | null, onProgress?: Progress): Promise<Blob> {
  await vfs.flush();
  const state = slices.exportAll();
  const folders: Record<string, string[]> = {};
  const files: { volume: string; path: string }[] = [];
  for (const volume of await volumeNames()) {
    const tree = await vfs.tree(volume);
    folders[volume] = tree.filter((entry) => entry.type === 'dir').map((entry) => entry.path);
    files.push(...tree.filter((entry) => entry.type === 'file').map(({ path }) => ({ volume, path })));
  }

  const parts: Uint8Array<ArrayBuffer>[] = [];
  let failed: Error | null = null;
  const zip = new Zip((error, chunk) => {
    if (error) failed = error;
    else parts.push(new Uint8Array(chunk));
  });
  const add = (name: string, data: Uint8Array): void => {
    const entry = PACKED.has(extensionOf(name))
      ? new ZipPassThrough(name)
      : new ZipDeflate(name, { level: 6 });
    zip.add(entry);
    entry.push(data, true);
    if (failed) throw failed;
  };

  const manifest: Manifest = {
    app: 'mirrorworld',
    format: FORMAT,
    exportedAt: new Date().toISOString(),
    player,
    files: files.length
  };
  add('manifest.json', strToU8(JSON.stringify(manifest, null, 2)));
  add('folders.json', strToU8(JSON.stringify(folders)));
  for (const [name, value] of Object.entries(state))
    add(`state/${encodeURIComponent(name)}.json`, strToU8(JSON.stringify(value)));
  for (const [i, { volume, path }] of files.entries()) {
    onProgress?.(i, files.length);
    add(`files/${encodeURIComponent(volume)}${path}`, await vfs.read(volume, path));
    // Let the screen breathe between files.
    if (i % 8 === 7) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  zip.end();
  onProgress?.(files.length, files.length);
  return new Blob(parts, { type: 'application/zip' });
}

export interface Backup {
  manifest: Manifest;
  state: Record<string, unknown>;
  folders: Record<string, string[]>;
  files: { volume: string; path: string; data: Uint8Array }[];
}

const decoder = new TextDecoder();
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads and checks a backup completely before anything in the world is touched. */
export async function readBackup(file: Blob): Promise<Backup> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) =>
    unzip(bytes, (error, data) =>
      error ? reject(new Error('This file is not a zip archive.')) : resolve(data)
    )
  );
  const json = (name: string): unknown => {
    try {
      return JSON.parse(decoder.decode(entries[name]));
    } catch {
      throw new Error(`The backup is damaged: ${name} cannot be read.`);
    }
  };
  if (!entries['manifest.json']) throw new Error('This zip is not a Mirrorworld backup.');
  const manifest = json('manifest.json');
  if (!isRecord(manifest) || manifest.app !== 'mirrorworld')
    throw new Error('This zip is not a Mirrorworld backup.');
  if (Number(manifest.format) > FORMAT)
    throw new Error('This backup was made by a newer version of Mirrorworld.');

  const state: Backup['state'] = {};
  const files: Backup['files'] = [];
  for (const [name, data] of Object.entries(entries)) {
    const slice = /^state\/([^/]+)\.json$/.exec(name);
    if (slice) {
      const value = json(name);
      if (!isRecord(value)) throw new Error(`The backup is damaged: ${name} is not valid.`);
      // Never part of a backup. Someone else's file must not be able to replace the player's key.
      if (slice[1] !== 'secrets') state[decodeURIComponent(slice[1])] = value;
      continue;
    }
    const stored = /^files\/([^/]+)(\/.+)$/.exec(name);
    if (stored && !name.endsWith('/'))
      files.push({ volume: decodeURIComponent(stored[1]), path: stored[2], data });
  }
  if (!state.player || !state.world) throw new Error('The backup is incomplete: the player is missing.');
  const folders = entries['folders.json'] ? (json('folders.json') as Backup['folders']) : {};
  return { manifest: manifest as unknown as Manifest, state, folders, files };
}

/** Replaces this world with the one in the backup. Reload the page afterwards; the Claude key stays. */
export async function restoreWorld(backup: Backup, onProgress?: Progress): Promise<void> {
  // Stopping writes what is pending without waiting; nothing old may land after the files are replaced.
  await vfs.flush();
  stopWorld();
  // State this backup knows nothing about starts over instead of leaking in from the old world.
  const blank = Object.fromEntries(Object.keys(slices.exportAll()).map((name) => [name, {}]));
  slices.importAll({ ...blank, ...backup.state });
  await vfs.eraseAll();
  for (const [volume, paths] of Object.entries(backup.folders))
    for (const path of paths) await vfs.mkdir(volume, path);
  for (const [i, { volume, path, data }] of backup.files.entries()) {
    onProgress?.(i, backup.files.length);
    await vfs.write(volume, path, data);
  }
  await Promise.all([slices.flushAll(), vfs.flush()]);
}

export const backupName = (at = new Date()): string =>
  `mirrorworld-${at.toLocaleDateString('en-CA')}-${String(at.getHours()).padStart(2, '0')}${String(at.getMinutes()).padStart(2, '0')}.zip`;

/** Saves a file to the player's real device. */
export function saveToDevice(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
