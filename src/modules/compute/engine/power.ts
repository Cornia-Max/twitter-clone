import { skuById } from './catalog';
import { isUp } from './machines';
import { history } from './state';
import type { Machine, MachineStatus } from '@/contracts/compute';
import type { SkuSpec } from './catalog';
import type { LoadPoint } from './state';
import type { Id, Ms } from '@/contracts/common';

/** The last entry at or before an instant, in a list ordered by time. */
export function entryAt<T extends { at: Ms }>(list: T[] | undefined, at: Ms): T | undefined {
  if (!list?.length || list[0].at > at) return undefined;
  let low = 0;
  let high = list.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (list[mid].at <= at) low = mid;
    else high = mid - 1;
  }
  return list[low];
}

export const statusAt = (id: Id, at: Ms): MachineStatus | undefined =>
  entryAt(history.get().status[id], at)?.status;
export const loadAt = (id: Id, at: Ms): LoadPoint =>
  entryAt(history.get().load[id], at) ?? { at, util: 0, vramGb: 0 };

/** Milliseconds within a range in which the machine was up. */
export function uptimeMs(id: Id, from: Ms, to: Ms): Ms {
  const changes = history.get().status[id] ?? [];
  let up = 0;
  changes.forEach((change, i) => {
    if (!isUp(change.status)) return;
    const start = Math.max(from, change.at);
    const end = Math.min(to, changes[i + 1]?.at ?? to);
    if (end > start) up += end - start;
  });
  return up;
}

/** Board power at a utilisation, watts. Even light work leaves the low-power state, hence the root. */
export const gpuWatts = (sku: SkuSpec, util: number): number =>
  util <= 0.004 ? sku.idleWatts : sku.idleWatts + (sku.tdpWatts * 0.97 - sku.idleWatts) * util ** 0.8;

/** Average electrical power of a whole server under a constant load. */
export function serverWatts(
  machine: Pick<Machine, 'skuId' | 'gpuCount' | 'deadGpus'> & { watts?: number },
  util: number
): number {
  const sku = skuById(machine.skuId);
  const gpus = machine.gpuCount - (machine.deadGpus?.length ?? 0);
  // Processors, fans and network cards: about a third of their rating idle, four fifths under load.
  const rated = machine.watts
    ? machine.watts - machine.gpuCount * (sku?.tdpWatts ?? 0)
    : 140 + machine.gpuCount * 110;
  return rated * (0.35 + 0.45 * util) + (sku ? gpus * gpuWatts(sku, util) : 0);
}
