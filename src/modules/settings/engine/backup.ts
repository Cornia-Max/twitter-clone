import { strToU8, unzip, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { slices } from '@/kernel/slice';
import { vfs } from '@/kernel/vfs';
import { stopWorld } from '@/kernel/world';
import { usage } from '@/brain';
import { notify } from '@/world/comms';
import { settings } from '@/world/settings';
import { extensionOf } from '@/ui/mime';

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
  /** How many files were too large for it. */
  leftOut?: number;
}

/** Already compressed: storing them is faster and no larger. */
const PACKED = new Set(
  'png jpg jpeg gif webp avif mp4 webm mov mp3 m4a ogg opus zip gz tgz xz zst 7z rar woff woff2 pdf whl parquet'.split(
    ' '
  )
);

export type Progress = (done: number, total: number) => void;

/** The world goes on while it is packed: what a running script has deleted since it was listed is simply not there. */
async function readIfThere(volume: string, path: string): Promise<Uint8Array | null> {
  try {
    return await vfs.read(volume, path);
  } catch (error) {
    if ((await vfs.stat(volume, path))?.type === 'file') throw error;
    return null;
  }
}

/**
 * Everything except keys. Files are added one by one, so a large world does not have to fit in memory twice. `largest`:
 * leaves out files above so many bytes, for a copy that has to be quick.
 */
export async function exportWorld(
  player: string | null,
  onProgress?: Progress,
  { largest = Infinity } = {}
): Promise<Blob> {
  await vfs.flush();
  const state = slices.exportAll();
  const folders: Record<string, string[]> = {};
  const files: { volume: string; path: string }[] = [];
  let leftOut = 0;
  for (const volume of await vfs.volumes()) {
    const tree = await vfs.tree(volume);
    folders[volume] = tree.filter((entry) => entry.type === 'dir').map((entry) => entry.path);
    const all = tree.filter((entry) => entry.type === 'file');
    const fit = all.filter(({ size }) => size <= largest);
    leftOut += all.length - fit.length;
    files.push(...fit.map(({ path }) => ({ volume, path })));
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

  add('folders.json', strToU8(JSON.stringify(folders)));
  for (const [name, value] of Object.entries(state))
    add(`state/${encodeURIComponent(name)}.json`, strToU8(JSON.stringify(value)));
  let packed = 0;
  for (const [i, { volume, path }] of files.entries()) {
    onProgress?.(i, files.length);
    const data = await readIfThere(volume, path);
    if (data) {
      add(`files/${encodeURIComponent(volume)}${path}`, data);
      packed++;
    }
    // Let the screen breathe between files.
    if (i % 8 === 7) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const manifest: Manifest = {
    app: 'mirrorworld',
    format: FORMAT,
    exportedAt: new Date().toISOString(),
    player,
    files: packed,
    ...(leftOut && { leftOut })
  };
  add('manifest.json', strToU8(JSON.stringify(manifest, null, 2)));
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
const decodeName = (name: string): string => {
  try {
    return decodeURIComponent(name);
  } catch {
    throw new Error(`The backup is damaged: ${name} is not a valid name.`);
  }
};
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
      const id = decodeName(slice[1]);
      // Never part of a backup. Someone else's file must not be able to replace the player's key.
      if (!slices.isSecret(id)) state[id] = value;
      continue;
    }
    const stored = /^files\/([^/]+)(\/.+)$/.exec(name);
    if (stored && !name.endsWith('/')) files.push({ volume: decodeName(stored[1]), path: stored[2], data });
  }
  if (!state.player || !state.world) throw new Error('The backup is incomplete: the player is missing.');
  const folders = entries['folders.json'] ? (json('folders.json') as Backup['folders']) : {};
  return { manifest: manifest as unknown as Manifest, state, folders, files };
}

/** What belongs to the key in this browser and its real bill, not to the world: a backup must not change it. */
function keptWithKey(): Record<string, unknown> {
  const { model, autoCheapest, availableModels, dailyBudgetUsd, allowWebSearch } = settings.get();
  return { model, autoCheapest, availableModels, dailyBudgetUsd, allowWebSearch };
}

/**
 * Replaces this world with the one in the backup. Reload the page afterwards; the Claude key, its budget and what it has
 * spent stay. Everything is written beside the current world first. When that fails the current world is unchanged, a
 * notification in it says so, and this rejects with a sentence for the player. A failure at the very end leaves the world
 * stopped (`runtimeState`), and only a reload starts it again.
 */
export async function restoreWorld(backup: Backup, onProgress?: Progress): Promise<void> {
  try {
    const disks = await vfs.prepare(backup, (done) => onProgress?.(done, backup.files.length));
    await stopWorld();
    await slices.replaceAll(
      {
        ...backup.state,
        usage: usage.get(),
        settings: { ...(backup.state.settings as object | undefined), ...keptWithKey() }
      },
      disks
    );
    vfs.adopt(disks);
  } catch (error) {
    const { name, message } = (error ?? {}) as Partial<Error>;
    const why =
      name === 'QuotaExceededError'
        ? 'This browser does not have enough space for it.'
        : (message || 'The browser could not save it.').replace(/[^.!?]$/, '$&.');
    notify({
      appId: 'settings',
      title: 'The backup was not imported',
      body: `${why} Your world is unchanged.`,
      path: '/data'
    });
    await Promise.all([slices.flushAll(), vfs.sweep().catch(() => undefined)]);
    throw new Error(why, { cause: error });
  }
  await Promise.all([slices.flushAll(), vfs.sweep().catch(() => undefined)]);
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
