import { HOUR } from '@/kernel/clock';
import { newToken } from '@/kernel/ids';
import { vfs } from '@/kernel/vfs';
import { liveMachines } from '../machines';
import { mails } from '../mail';
import { onPlan, plan, simNow, sync } from '../sim';
import { core } from '../state';
import { afterZero, balanceNow, rateChanged } from './billing';
import { POLICY } from './providers';
import { operatorName, regionOfCluster } from './spheron';
import type { VmVolume, VmVolumeRegion } from '@/contracts/compute';
import type { Id } from '@/contracts/common';
import type { Result } from '../pods/end';

declare module '../sim' {
  interface Plans {
    'vmVolumes.warn': Record<string, never>;
    'vmVolumes.purge': Record<string, never>;
  }
}

type Row = [operator: string, cluster: string, id: string, type: string, maxGb: number, usdPerGb: number];
/** Where Spheron sells volumes at a published hourly price per GB (its API reference, December 2026). */
const PLACES: Row[] = [
  ['data-crunch', 'Finland 1', 'FIN-01', 'NVMe_Shared', 10_000, 0.000196],
  ['data-crunch', 'Finland 2', 'FIN-02', 'NVMe_Shared', 10_000, 0.000196],
  ['data-crunch', 'Finland 3', 'FIN-03', 'NVMe_Shared', 10_000, 0.000196],
  ['spheron-ai', 'CANADA-1', 'Canada 1', 'Cloud-SSD', 40_960, 0.000109],
  ['spheron-ai', 'NORWAY-1', 'Norway 1', 'Cloud-SSD', 40_960, 0.000109],
  ['spheron-ai', 'MON1', 'Montreal 1', 'NVMe', 51_200, 0.000168],
  ['spheron-ai', 'OSL1', 'Oslo 1', 'NVMe', 51_200, 0.000168]
];
const REGIONS: VmVolumeRegion[] = PLACES.map(([operator, cluster, id, type, maxSizeGb, usdPerGb]) => ({
  operator,
  operatorName: operatorName(operator),
  cluster,
  name: operator === 'data-crunch' ? cluster : id,
  regionId: regionOfCluster(cluster) as string,
  type,
  minSizeGb: 1,
  maxSizeGb,
  hourlyCentsPerGb: usdPerGb * 100,
  shared: operator === 'data-crunch'
}));

export const vmVolumeRegions = (): VmVolumeRegion[] => REGIONS;
export const vmVolumes = (): VmVolume[] =>
  Object.values(core.get().vmVolumes).sort((a, b) => b.createdAt - a.createdAt);
const regionOf = (volume: Pick<VmVolume, 'operator' | 'cluster'>): VmVolumeRegion | undefined =>
  REGIONS.find((r) => r.operator === volume.operator && r.cluster === volume.cluster);

const sizeProblem = (sizeGb: number, region: VmVolumeRegion): string | null =>
  !Number.isInteger(sizeGb)
    ? 'Volume size must be a whole number of GB.'
    : sizeGb < region.minSizeGb || sizeGb > region.maxSizeGb
      ? `Volume size in ${region.name} must be between ${region.minSizeGb} GB and ${region.maxSizeGb.toLocaleString('en-US')} GB.`
      : null;

export function createVmVolume(input: {
  name: string;
  sizeGb: number;
  operator: string;
  cluster: string;
}): { ok: true; volume: VmVolume } | { ok: false; message: string } {
  sync();
  const name = input.name.trim();
  const region = regionOf(input);
  if (!region) return { ok: false, message: 'Volumes are not available in this region.' };
  if (!/^[a-z0-9][a-z0-9_-]{0,59}$/.test(name))
    return {
      ok: false,
      message: 'Use lowercase letters, numbers, hyphens and underscores, at most 60 characters.'
    };
  if (vmVolumes().some((v) => v.name === name))
    return { ok: false, message: 'You already have a volume with this name.' };
  const problem = sizeProblem(input.sizeGb, region);
  if (problem) return { ok: false, message: problem };
  const hourlyCents = input.sizeGb * region.hourlyCentsPerGb;
  if (balanceNow('spheron') < hourlyCents || balanceNow('spheron') <= 0)
    return { ok: false, message: 'Insufficient credits. Add credits to create this volume.' };
  const id = `vol_${newToken('', 24).toLowerCase()}`;
  const volume: VmVolume = {
    id,
    name,
    sizeGb: input.sizeGb,
    operator: region.operator,
    cluster: region.cluster,
    regionId: region.regionId,
    type: region.type,
    hourlyCents,
    volume: `vmvol_${id.slice(4)}`,
    createdAt: simNow()
  };
  core.set((s) => void (s.vmVolumes[id] = volume));
  void vfs.mkdir(volume.volume, '/').catch(() => undefined);
  rateChanged();
  return { ok: true, volume };
}

export function resizeVmVolume(id: Id, sizeGb: number): Result {
  sync();
  const volume = core.get().vmVolumes[id];
  const region = volume && regionOf(volume);
  if (!region) return { ok: false, message: 'Volume not found.' };
  if (volume.operator !== 'data-crunch')
    return { ok: false, message: `${region.operatorName} volumes cannot be resized after creation.` };
  const problem = sizeProblem(sizeGb, region);
  if (problem) return { ok: false, message: problem };
  if (sizeGb < volume.sizeGb) return { ok: false, message: 'Volumes can only be made larger.' };
  core.set((s) => {
    s.vmVolumes[id].sizeGb = sizeGb;
    s.vmVolumes[id].hourlyCents = sizeGb * region.hourlyCentsPerGb;
  });
  rateChanged();
  return { ok: true };
}

const usersOf = (id: Id): string[] =>
  liveMachines()
    .filter((m) => m.networkVolumeId === id)
    .map((m) => m.name);

/** Why the volume cannot go into a new instance there, or nothing. */
export function volumeProblem(id: Id, operator: string, cluster: string): string | null {
  const volume = core.get().vmVolumes[id];
  if (!volume) return 'The volume does not exist.';
  if (volume.operator !== operator || volume.cluster !== cluster)
    return `The volume is in ${regionOf(volume)?.name ?? volume.cluster}. A volume and its instance must be in the same region.`;
  const [user] = usersOf(id);
  return user && !regionOf(volume)?.shared
    ? `The volume is attached to ${user}. It can be attached to one instance at a time.`
    : null;
}

function drop(id: Id): void {
  const volume = core.get().vmVolumes[id];
  core.set((s) => void delete s.vmVolumes[id]);
  if (volume) void vfs.removeVolume(volume.volume).catch(() => undefined);
}

export function removeVmVolume(id: Id): Result {
  sync();
  const [user] = usersOf(id);
  if (user) return { ok: false, message: `The volume is attached to ${user}. Terminate the instance first.` };
  drop(id);
  return { ok: true };
}

/** At zero the instances go at once; volumes are kept for a day, and still billed. */
afterZero((provider, at) => {
  const names = vmVolumes().map((v) => v.name);
  if (provider !== 'spheron' || !names.length) return;
  const { grace } = POLICY.spheron;
  plan('vmVolumes.warn', {}, at + grace - 6 * HOUR, 'vmVolumes.warn');
  plan('vmVolumes.purge', {}, at + grace, 'vmVolumes.purge');
  mails.vmVolumesKept(names, at + grace);
});
const stillEmpty = (): boolean => core.get().providers.spheron.emptySince !== undefined;
onPlan('vmVolumes.warn', (_, at) => {
  const names = vmVolumes().map((v) => v.name);
  if (stillEmpty() && names.length) mails.vmVolumesKept(names, at + 6 * HOUR);
});
onPlan('vmVolumes.purge', () => {
  const doomed = vmVolumes();
  if (!stillEmpty() || !doomed.length) return;
  for (const { id } of doomed) drop(id);
  mails.vmVolumesDeleted(doomed.map((v) => v.name));
  rateChanged();
});
