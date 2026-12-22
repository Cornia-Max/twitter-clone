import { core } from '../state';
import { providerOf } from './providers';
import type { CloudProvider, Machine, Reservation } from '@/contracts/compute';

const reservedCount = (provider: CloudProvider, skuId: string): number =>
  Object.values(core.get().reservations)
    .filter((r: Reservation) => r.status === 'active' && r.provider === provider && r.skuId === skuId)
    .reduce((sum, r) => sum + r.gpuCount, 0);

/** Machines that take GPUs right now, oldest first: that is the order in which reserved GPUs are handed out. */
const users = (provider: CloudProvider, skuId: string): Machine[] =>
  Object.values(core.get().machines)
    .filter(
      (m) =>
        providerOf(m) === provider &&
        m.skuId === skuId &&
        !m.clusterId &&
        m.tier !== 'spot' &&
        m.status !== 'stopped' &&
        m.status !== 'terminated'
    )
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));

/** Share of a machine's GPUs that a reservation already pays for. */
export function coveredShare(machine: Machine): number {
  const provider = providerOf(machine);
  if (!provider || machine.tier === 'spot') return 0;
  let left = reservedCount(provider, machine.skuId);
  if (!left) return 0;
  for (const user of users(provider, machine.skuId)) {
    if (user.id === machine.id) return Math.min(1, left / machine.gpuCount);
    left -= user.gpuCount;
    if (left <= 0) return 0;
  }
  return 0;
}

/** Reserved GPUs nobody uses at the moment. */
export const reservedFree = (provider: CloudProvider, skuId: string): number =>
  Math.max(
    0,
    reservedCount(provider, skuId) - users(provider, skuId).reduce((sum, m) => sum + m.gpuCount, 0)
  );
