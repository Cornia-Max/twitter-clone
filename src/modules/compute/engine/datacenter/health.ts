import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { closeHazard, updateHazard } from '../hazards/engine';
import { alert, when } from '../mail';
import { handleNodeRecovery, isUp, metaOf, patchMachine, setStatus } from '../machines';
import { core, dc } from '../state';
import { onPlan, plan, simNow, sync } from '../sim';
import { crewsFor } from './crews';
import { COMPONENTS, PARTS } from './hardware';
import { siteById, UNPAID } from './sites';
import { newGpuCents, takeStock } from './supply';
import { work, patchWork, nodeById, cancelWork, payFor, openWork } from './work-orders';
import type { Component, Crew, OwnedNode, WorkOrder } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { Result } from './work-orders';

declare module '../sim' {
  interface Plans {
    'power.back': { id: Id; epoch: number };
  }
}

export function power(machineId: Id, action: 'on' | 'off' | 'cycle', why = 'Powered off by you'): Result {
  sync();
  const node = nodeById(machineId);
  if (!node) return { ok: false, message: 'Server not found.' };
  if (node.gone) return { ok: false, message: 'The server does not answer.' };
  if (siteById(node.datacenterId)?.status === 'suspended')
    return { ok: false, message: 'Power to this cabinet is disconnected.' };
  if (action === 'off') {
    if (node.status === 'stopped') return { ok: true };
    if (!isUp(node.status)) {
      core.set((s) => void (s.meta[machineId].resume = 'stopped'));
      return { ok: true };
    }
    setStatus(machineId, 'stopped', why);
    return { ok: true };
  }
  const hang = openWork(machineId).find((w) => w.component === 'firmware');
  const blocking = openWork(machineId).find((w) => w.id !== hang?.id && blocksPower(w, node));
  if (metaOf(machineId)?.outageHazardId && !isUp(node.status) && !hang)
    return { ok: false, message: `No power on: ${node.statusReason ?? node.status}.` };
  if (blocking)
    return { ok: false, message: `The server does not power on: ${blocking.title.toLowerCase()}.` };
  if (action === 'on' && isUp(node.status)) return { ok: true };
  if (action === 'cycle' && node.status === 'stopped')
    return { ok: false, message: 'The server is powered off.' };
  setStatus(machineId, 'starting', 'Booting');
  plan(
    'power.back',
    { id: machineId, epoch: core.get().meta[machineId].epoch },
    simNow() + (3 + (hash(`${machineId}:${simNow()}`) % 5)) * MINUTE,
    `power:${machineId}`
  );
  if (hang) {
    cancelWork(hang.id);
    patchWork(hang.id, { status: 'done', endsAt: simNow() });
    closeCase(hang.id);
  }
  return { ok: true };
}
onPlan('power.back', ({ id, epoch }) => {
  if (metaOf(id)?.epoch !== epoch) return;
  settleHealth(id);
});

/** Puts a node into the state its open defects allow. */
export function settleHealth(id: Id): void {
  const node = nodeById(id);
  // Whatever wakes servers up again leaves alone what stands somewhere else by now.
  if (!node || node.gone) return;
  if (siteById(node.datacenterId)?.status === 'suspended') {
    if (node.statusReason !== UNPAID) setStatus(id, 'offline', UNPAID, { resume: 'running' });
    return;
  }
  const defects = openWork(id);
  const blocking = defects.find((w) => blocksPower(w, node));
  if (blocking) return setStatus(id, 'offline', blocking.title, { resume: 'running' });
  const minor = defects.find((w) => w.component);
  if (minor)
    return setStatus(id, 'degraded', minor.title, { derate: derateOf(minor.component as Component) });
  setStatus(id, 'running');
}

handleNodeRecovery(settleHealth);

/** Whether the server can run at all with this defect. */
export function blocksPower(order: WorkOrder, node: OwnedNode): boolean {
  if (order.component === 'psu') return !node.psuRedundant;
  if (order.component === 'nvme') return node.units < 4 || !node.psuRedundant;
  if (order.component === 'gpu') return (node.deadGpus?.length ?? 0) >= node.gpuCount;
  return order.component === 'motherboard' || order.component === 'nic' || order.component === 'firmware';
}
export const derateOf = (component: Component): number =>
  ({ fan: 0.72, dimm: 0.96, nvme: 0.92 })[component as string] ?? 1;

/* ------------------------------------------------------- repair --------------------------------------------------- */

function sourcePart(
  order: WorkOrder,
  node: OwnedNode
): { from: NonNullable<WorkOrder['partFrom']>; waitMs: Ms; costCents: Cents } {
  const spec = COMPONENTS[order.component as Component];
  if (!spec.part && !spec.partCents) return { from: 'none', waitMs: 0, costCents: 0 };
  const spare = Object.values(dc.get().stock).find(
    (item) =>
      item.kind === spec.part &&
      item.location === order.siteId &&
      (spec.part !== 'gpu' || item.skuId === node.skuId)
  );
  if (spare) return { from: 'spares', waitMs: 0, costCents: 0 };
  const r = rng(`${order.id}:part`);
  if (node.warrantyUntil > simNow())
    return {
      from: 'warranty',
      waitMs:
        (spec.part === 'gpu' || order.component === 'motherboard' ? r.float(4, 11) : r.float(0.8, 2.5)) * DAY,
      costCents: 0
    };
  const costCents =
    spec.part === 'gpu'
      ? newGpuCents(node.skuId)
      : (PARTS.find((p) => p.kind === spec.part)?.unitCents ?? spec.partCents ?? 0);
  return { from: 'purchase', waitMs: r.float(1.5, 5) * DAY, costCents };
}

export function dispatch(workOrderId: Id, crew: Crew, source?: PaySource): Result {
  sync();
  const order = work(workOrderId);
  const node = order?.machineId ? nodeById(order.machineId) : undefined;
  const site = order && siteById(order.siteId);
  if (!order || !site || !order.component) return { ok: false, message: 'Work order not found.' };
  if (!node) return { ok: false, message: 'The server is no longer in service.' };
  if (order.status !== 'open') return { ok: false, message: 'Somebody is already on it.' };
  const option = crewsFor(site.id).find((c) => c.crew === crew);
  if (!option?.available) return { ok: false, message: option?.note ?? 'Nobody is available.' };
  const part = sourcePart(order, node);
  const hours = COMPONENTS[order.component].repairHours * option.pace;
  const costCents = Math.round(option.hourlyCents * Math.max(1, hours)) + part.costCents;
  const paid = payFor(costCents, site, source, `${order.title}, ${node.name}`);
  if (!paid.ok) return paid;
  if (part.from === 'spares') {
    const spare = Object.values(dc.get().stock).find(
      (item) =>
        item.kind === COMPONENTS[order.component as Component].part &&
        item.location === site.id &&
        (item.kind !== 'gpu' || item.skuId === node.skuId)
    );
    if (spare) takeStock(spare.id, 1);
  }
  const at = simNow();
  const partAt = at + part.waitMs;
  const startsAt = Math.max(partAt, at + option.startsInMs);
  patchWork(order.id, {
    status: part.waitMs ? 'waiting_part' : 'scheduled',
    crew,
    technician: option.technician,
    partFrom: part.from,
    partAt: part.waitMs ? partAt : undefined,
    startsAt,
    endsAt: startsAt + hours * HOUR,
    costCents
  });
  plan('work.start', { orderId: order.id }, startsAt, `start:${order.id}`);
  plan('work.finish', { orderId: order.id }, startsAt + hours * HOUR, `finish:${order.id}`);
  const hazardId = dc.get().cases[order.id];
  if (hazardId) updateHazard(hazardId, 'identified', `${option.label} scheduled for ${when(startsAt)}.`);
  return { ok: true };
}

function closeCase(orderId: Id): void {
  const hazardId = dc.get().cases[orderId];
  if (hazardId) closeHazard(hazardId, 'Repaired.');
  dc.set((s) => void delete s.cases[orderId]);
}

export function repaired(order: WorkOrder): void {
  const node = nodeById(order.machineId as Id);
  closeCase(order.id);
  if (!node) return;
  if (order.component === 'gpu')
    patchMachine(node.id, (m) => void (m.deadGpus = m.deadGpus?.filter((i) => i !== order.gpuIndex)));
  if (node.status !== 'stopped' && node.status !== 'maintenance' && !metaOf(node.id)?.outageHazardId)
    settleHealth(node.id);
  alert({
    from: 'datacenter',
    title: `${node.name} repaired`,
    body: `${order.title}: ${order.partFrom === 'spares' ? 'replaced from spares' : order.partFrom === 'warranty' ? 'replaced under warranty' : 'fixed'}${order.technician ? ` by ${order.technician}` : ''}.`,
    path: `/machine/${node.id}`,
    group: `dc:${node.datacenterId}`
  });
}
