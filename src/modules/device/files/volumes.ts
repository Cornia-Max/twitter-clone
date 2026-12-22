import { useEffect, useState } from 'react';
import { MINUTE, SECOND } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { vfs } from '@/kernel/vfs';
import type { IconName } from '../shared/kit';

export type VolumeKind = 'phone' | 'drive' | 'machine' | 'disk' | 'site' | 'hub' | 'github';

export interface VolumeInfo {
  id: string;
  kind: VolumeKind;
  name: string;
  detail: string;
  icon: IconName;
  /** Why it cannot be opened right now. */
  offline?: string;
}

const shorten = (volume: string): string => volume.replace(/^[a-z]+_/, '').replace(/__/g, '/');

/** Every disk the player can reach, with the names their owners gave them. */
export async function reachableVolumes(): Promise<VolumeInfo[]> {
  const out: VolumeInfo[] = [
    { id: 'phone', kind: 'phone', name: 'Internal storage', detail: 'This phone', icon: 'smartphone' }
  ];
  const known = new Set(await vfs.volumes());
  out.push({ id: 'drive', kind: 'drive', name: 'Google Drive', detail: 'My Drive', icon: 'add_to_drive' });
  const compute = tryService('compute');
  const seen = new Set(out.map(({ id }) => id));
  for (const machine of compute?.machines() ?? []) {
    if (seen.has(machine.volume) || !known.has(machine.volume)) continue;
    seen.add(machine.volume);
    out.push({
      id: machine.volume,
      kind: 'machine',
      name: machine.name,
      detail: `${machine.ssh.user}@${machine.ssh.host}`,
      icon: 'dns',
      ...(machine.status !== 'running' && {
        offline: `${machine.name} is ${machine.status.replace(/_/g, ' ')}. Its disk can be reached while it is running.`
      })
    });
  }
  for (const project of tryService('web')?.projects() ?? []) {
    if (seen.has(project.volume) || !known.has(project.volume)) continue;
    seen.add(project.volume);
    out.push({
      id: project.volume,
      kind: 'site',
      name: project.name,
      detail: 'Website source',
      icon: 'language'
    });
  }
  for (const repo of tryService('hub')?.repos({ mine: true }) ?? []) {
    if (!repo.volume || seen.has(repo.volume)) continue;
    seen.add(repo.volume);
    out.push({
      id: repo.volume,
      kind: 'hub',
      name: repo.id,
      detail: `Hugging Face ${repo.type}`,
      icon: repo.type === 'dataset' ? 'dataset' : 'deployed_code'
    });
  }
  for (const id of known) {
    if (seen.has(id)) continue;
    if (id.startsWith('gh_'))
      out.push({ id, kind: 'github', name: shorten(id), detail: 'GitHub repository', icon: 'code' });
    else if (id.startsWith('site_'))
      out.push({ id, kind: 'site', name: shorten(id), detail: 'Website source', icon: 'language' });
  }
  return out;
}

export function useVolumes(): VolumeInfo[] | undefined {
  const [volumes, setVolumes] = useState<VolumeInfo[]>();
  useEffect(() => {
    let alive = true;
    const load = (): void => void reachableVolumes().then((list) => alive && setVolumes(list));
    load();
    const timer = setInterval(load, MINUTE / 2);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return volumes;
}

/** Every file of the phone, live. Undefined until it is known. */
export function useTree(volume: string, dir = '/'): Awaited<ReturnType<typeof vfs.tree>> | undefined {
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof vfs.tree>>>();
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = (): void => {
      timer = undefined;
      void vfs.tree(volume, dir).then((list) => alive && setEntries(list));
    };
    load();
    // Many files at once (a zip, an import) are one change.
    const stop = vfs.watch(volume, () => (timer ??= setTimeout(load, SECOND / 8)));
    return () => {
      alive = false;
      clearTimeout(timer);
      stop();
    };
  }, [volume, dir]);
  return entries;
}

/** What the browser gives the phone to store in, and how much of it is taken. */
export async function phoneStorage(): Promise<{ used: number; total: number } | null> {
  const estimate = await navigator.storage?.estimate?.();
  return estimate?.quota ? { used: estimate.usage ?? 0, total: estimate.quota } : null;
}
