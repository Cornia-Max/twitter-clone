import { HOUR } from '@/kernel/clock';
import { core } from '../state';
import { POLICY, providerOf } from './providers';
import { coveredShare, reservedFree } from './coverage';
import type { CloudProvider, Machine } from '@/contracts/compute';

/** RunPod's published storage prices, USD per GB and month. */
export const STORAGE = {
  running: 0.1,
  volumeStopped: 0.2,
  network: 0.07,
  /** From the second terabyte on. */
  networkBulk: 0.05
};
/** The month the storage prices are divided by. */
const HOURS_PER_MONTH = 730;

export function storageHourlyCents(sizes: {
  volumeGb: number;
  containerGb: number;
  running: boolean;
}): number {
  const usd = sizes.running
    ? (sizes.volumeGb + sizes.containerGb) * STORAGE.running
    : sizes.volumeGb * STORAGE.volumeStopped;
  return (usd * 100) / HOURS_PER_MONTH;
}

export const networkVolumeHourlyCents = (sizeGb: number): number =>
  ((Math.min(sizeGb, 1000) * STORAGE.network + Math.max(0, sizeGb - 1000) * STORAGE.networkBulk) * 100) /
  HOURS_PER_MONTH;

export interface Rate {
  gpu: number;
  storage: number;
}

/** What a rented machine costs per hour in its current state. Downtime on the provider's side is not billed. */
export function rateOf(machine: Machine): Rate {
  const provider = providerOf(machine);
  if (!provider || machine.status === 'terminated') return { gpu: 0, storage: 0 };
  const stopped = machine.status === 'stopped';
  const down = machine.status === 'offline' || machine.status === 'maintenance';
  const meta = core.get().meta[machine.id];
  const gpu = stopped || down || meta?.unbilled ? 0 : machine.hourlyCents * (1 - coveredShare(machine));
  if (!POLICY[provider].storageExtra)
    return {
      gpu,
      storage: stopped || (meta?.unbilled && machine.startedAt) ? (machine.stoppedHourlyCents ?? 0) : 0
    };
  return {
    gpu,
    storage: storageHourlyCents({
      volumeGb: machine.networkVolumeId ? 0 : machine.diskGb,
      containerGb: machine.containerDiskGb ?? 0,
      running: !stopped
    })
  };
}

/** What it would cost from now on if it were started: used to check that the credits last a while. */
export const rateIfRunning = (machine: Machine): number =>
  reservedFree(machine.provider as CloudProvider, machine.skuId) >= machine.gpuCount
    ? 0
    : machine.hourlyCents;

export const centsFor = (hourly: number, ms: number): number => (hourly * ms) / HOUR;
