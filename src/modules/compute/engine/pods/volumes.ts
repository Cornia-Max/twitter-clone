import { newToken } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { liveMachines } from '../machines';
import { balanceNow, rateChanged } from '../market/billing';
import { regionById } from '../regions';
import { simNow, sync } from '../sim';
import { core } from '../state';
import type { NetworkVolume } from '@/contracts/compute';
import type { Id } from '@/contracts/common';
import type { Result } from './end';

export function createVolume(input: {
  name: string;
  sizeGb: number;
  regionId: string;
}): { ok: true; volume: NetworkVolume } | { ok: false; message: string } {
  sync();
  const sizeGb = Math.round(input.sizeGb);
  if (!input.name.trim()) return { ok: false, message: 'Name is required.' };
  if (!(sizeGb >= 10 && sizeGb <= 4000))
    return { ok: false, message: 'Size must be between 10 GB and 4000 GB.' };
  if (regionById(input.regionId)?.kind !== 'runpod') return { ok: false, message: 'Choose a data center.' };
  if (balanceNow('runpod') <= 0) return { ok: false, message: 'Add credits to create a network volume.' };
  const id = newToken('', 10).toLowerCase();
  const volume: NetworkVolume = {
    id,
    name: input.name.trim(),
    sizeGb,
    regionId: input.regionId,
    volume: `netvol_${id}`,
    createdAt: simNow()
  };
  core.set((s) => void (s.volumes[id] = volume));
  void vfs.mkdir(volume.volume, '/workspace').catch(() => undefined);
  rateChanged();
  return { ok: true, volume };
}

export function deleteVolume(id: Id): void {
  const volume = core.get().volumes[id];
  core.set((s) => void delete s.volumes[id]);
  if (volume) void vfs.removeVolume(volume.volume).catch(() => undefined);
}

export function removeVolume(id: Id): Result {
  sync();
  const user = liveMachines().find((m) => m.networkVolumeId === id);
  if (user) return { ok: false, message: `The volume is attached to ${user.name}. Terminate the Pod first.` };
  deleteVolume(id);
  return { ok: true };
}
