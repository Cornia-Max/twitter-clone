import { core } from '../state';
import { providerOf } from './providers';
import type { CloudProvider, Machine, Reservation } from '@/contracts/compute';

/** What is held, cheapest first: that is the order in which it is used up. */
const pools = (provider: CloudProvider, skuId: string): { gpus: number; hourlyCents: number }[] =>
  Object.values(core.get().reservations)
    .filter((r: Reservation) => r.status === 'active' && r.provider === provider && r.skuId === skuId)
    .map((r) => ({ gpus: r.gpuCount, hourlyCents: r.hourlyCents ?? 0 }))
    .sort((a, b) => a.hourlyCents - b.hourlyCents);

const reservedCount = (provider: CloudProvider, skuId: string): number =>
  pools(provider, skuId).reduce((sum, { gpus }) => sum + gpus, 0);

/** Takes GPUs out of what is held after `skip` others were handed out. */
function draw(provider: CloudProvider, skuId: string, skip: number, wanted: number): Coverage {
  let [before, gpus, cents] = [skip, 0, 0];
  for (const pool of pools(provider, skuId)) {
    const free = Math.max(0, pool.gpus - before);
    before = Math.max(0, before - pool.gpus);
    const taken = Math.min(free, wanted - gpus);
    gpus += taken;
    cents += taken * pool.hourlyCents;
    if (gpus === wanted) break;
  }
  return { gpus, cents };
}

/** How many GPUs are held for something, and what they cost per hour together. */
interface Coverage {
  gpus: number;
  cents: number;
}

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

/** What a running machine costs per hour for its GPUs, with everything that is held for the player. */
export function gpuCents(machine: Machine): number {
  const provider = providerOf(machine);
  if (!provider || machine.tier === 'spot' || machine.clusterId) return machine.hourlyCents;
  const all = users(provider, machine.skuId);
  const place = all.findIndex(({ id }) => id === machine.id);
  if (place < 0) return machine.hourlyCents;
  const skip = all.slice(0, place).reduce((sum, m) => sum + m.gpuCount, 0);
  return blend(draw(provider, machine.skuId, skip, machine.gpuCount), machine);
}

const blend = ({ gpus, cents }: Coverage, of: { gpuCount: number; hourlyCents: number }): number =>
  Math.min(of.hourlyCents, cents + (of.hourlyCents * (of.gpuCount - gpus)) / of.gpuCount);

/** The same for one that is not running yet. */
export function gpuCentsIfStarted(
  provider: CloudProvider,
  of: { skuId: string; gpuCount: number; hourlyCents: number; tier?: Machine['tier'] }
): number {
  if (of.tier === 'spot') return of.hourlyCents;
  const used = users(provider, of.skuId).reduce((sum, m) => sum + m.gpuCount, 0);
  return blend(draw(provider, of.skuId, used, of.gpuCount), of);
}

/** Reserved GPUs nobody uses at the moment. */
export const reservedFree = (provider: CloudProvider, skuId: string): number =>
  Math.max(
    0,
    reservedCount(provider, skuId) - users(provider, skuId).reduce((sum, m) => sum + m.gpuCount, 0)
  );
