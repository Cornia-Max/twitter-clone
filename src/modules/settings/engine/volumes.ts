import { createStore, keys } from 'idb-keyval';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import type { VStat } from '@/kernel/vfs';
import type { UseStore } from 'idb-keyval';

let db: UseStore | undefined;

/** Names of every disk in the world. The filesystem keeps one index entry per volume, under 'i:<volume>'. */
export async function volumeNames(): Promise<string[]> {
  await vfs.flush();
  const all = await keys<string>((db ??= createStore('mirrorworld-fs', 'files')));
  return all.filter((key) => key.startsWith('i:')).map((key) => key.slice(2));
}

export type VolumeKind = 'phone' | 'drive' | 'machine' | 'site' | 'deployment' | 'hub' | 'github' | 'other';

export interface VolumeInfo {
  id: string;
  kind: VolumeKind;
  /** What the player calls it: the machine, project or repository. */
  name: string;
  detail: string;
  /** What deleting the files on it breaks. */
  loss: string;
  bytes: number;
  files: number;
}

const KINDS: Record<VolumeKind, { detail: string; loss: string }> = {
  phone: {
    detail: 'Downloads, photos and documents',
    loss: 'Photos, downloads and documents on this phone are deleted.'
  },
  drive: { detail: 'Documents and notebooks', loss: 'Everything in your Google Drive is deleted.' },
  machine: {
    detail: 'Disk of a server',
    loss: 'Code, datasets and checkpoints on this disk are deleted. Work running there will fail.'
  },
  site: { detail: 'Website source', loss: 'The source of this site is deleted. The live version stays up.' },
  deployment: {
    detail: 'Published version of a site',
    loss: 'If this version is live, visitors get an error until you deploy again.'
  },
  hub: { detail: 'Hugging Face repository', loss: 'The files of this repository are deleted.' },
  github: { detail: 'GitHub repository', loss: 'The files of this repository are deleted.' },
  other: { detail: 'App data', loss: 'The files of the app that made them are deleted.' }
};

export function kindOf(volume: string): VolumeKind {
  if (volume === 'phone' || volume === 'drive') return volume;
  if (/^site_/.test(volume)) return 'site';
  if (/^dep_/.test(volume)) return 'deployment';
  if (/^repo_/.test(volume)) return 'hub';
  if (/^gh_/.test(volume)) return 'github';
  if (/^(pod|vm|srv|machine|dcnode|netvol|mach|spheron)/.test(volume)) return 'machine';
  return 'other';
}

/** Names from the modules that own the disks; the bare id when they are not running. */
function nameOf(volume: string, kind: VolumeKind): string {
  if (kind === 'phone') return 'This phone';
  if (kind === 'drive') return 'Google Drive';
  try {
    const machine = tryService('compute')
      ?.machines()
      .find((m) => m.volume === volume);
    if (machine) return machine.name;
    for (const project of tryService('web')?.projects() ?? []) {
      if (project.volume === volume) return project.name;
      if (project.deployments.some((d) => d.volume === volume)) return project.name;
    }
  } catch {
    // A module that is still starting has no names yet.
  }
  return volume.replace(/^(site|dep|repo|gh|pod|dcnode|netvol)_/, '').replace(/__/g, '/');
}

export async function describeVolume(id: string): Promise<VolumeInfo> {
  const kind = kindOf(id);
  const files = (await vfs.tree(id)).filter((entry) => entry.type === 'file');
  return {
    id,
    kind,
    name: nameOf(id, kind),
    ...KINDS[kind],
    bytes: files.reduce((sum, file) => sum + file.size, 0),
    files: files.length
  };
}

/** Every disk with something on it, largest first. */
export async function listVolumes(): Promise<VolumeInfo[]> {
  const all = await Promise.all((await volumeNames()).map(describeVolume));
  return all.filter((v) => v.files > 0).sort((a, b) => b.bytes - a.bytes);
}

export const largestFiles = async (volume: string, count = 40): Promise<VStat[]> =>
  (await vfs.tree(volume))
    .filter((entry) => entry.type === 'file')
    .sort((a, b) => b.size - a.size)
    .slice(0, count);

/** Deletes the files but keeps the disk, so whoever has it mounted finds it empty instead of broken. */
export async function clearVolume(volume: string): Promise<void> {
  for (const entry of await vfs.list(volume)) await vfs.rm(volume, entry.path);
  await vfs.flush();
}

/** What this browser gives the world to work with. */
export async function browserStorage(): Promise<{ used: number; quota: number; persisted: boolean } | null> {
  if (!navigator.storage?.estimate) return null;
  const [{ usage = 0, quota = 0 }, persisted] = await Promise.all([
    navigator.storage.estimate(),
    navigator.storage.persisted?.() ?? false
  ]);
  return { used: usage, quota, persisted };
}
