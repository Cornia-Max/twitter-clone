import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { clamp } from '@/kernel/rng';
import { tryService } from '@/kernel/services';
import { raiseHazard, strike } from '../hazards/engine';
import { isUp, machineById, ownedNodes, patchMachine } from '../machines';
import { dc } from '../state';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { patchSite, siteById } from './sites';
import { work, patchWork, payFor } from './work-orders';
import type { WorkOrder } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'site.prevent': { siteId: Id };
    'site.window': { siteId: Id; orderId: Id; hazardId: Id; machineIds: Id[]; hours: number };
  }
}

export function scheduleMaintenance(input: {
  siteId: Id;
  startsAt: Ms;
  hours: number;
  machineIds?: Id[];
}): WorkOrder {
  sync();
  const site = siteById(input.siteId);
  if (!site) throw new Error('Unknown site');
  const startsAt = Math.max(input.startsAt, simNow() + MINUTE);
  const hours = clamp(input.hours, 0.5, 72);
  const machineIds = input.machineIds ?? ownedNodes(site.id).map((n) => n.id);
  const order: WorkOrder = {
    id: newId('wo'),
    siteId: site.id,
    kind: 'maintenance',
    title: 'Preventive maintenance',
    createdAt: simNow(),
    status: 'scheduled',
    startsAt,
    endsAt: startsAt + hours * HOUR,
    costCents: 0
  };
  dc.set((s) => void (s.work[order.id] = order));
  const hazard = raiseHazard({
    kind: 'maintenance',
    title: `Maintenance window at ${site.name}`,
    detail: 'Firmware updates, filter change, thermal inspection and connector checks.',
    regionId: site.regionId,
    datacenterId: site.id,
    machineIds,
    severity: 'minor',
    startsAt,
    endsAt: startsAt + hours * HOUR,
    source: 'simulated'
  });
  for (const id of machineIds)
    patchMachine(
      id,
      (m) =>
        void (m.maintenance = { startsAt, endsAt: startsAt + hours * HOUR, note: 'Preventive maintenance' })
    );
  tryService('calendar')?.add({
    title: `Maintenance: ${site.name}`,
    startsAt,
    endsAt: startsAt + hours * HOUR,
    link: `datacenter:/site/${site.id}`,
    source: 'invite'
  });
  plan(
    'site.window',
    { siteId: site.id, orderId: order.id, hazardId: hazard.id, machineIds, hours },
    startsAt,
    `window:${order.id}`
  );
  return order;
}
onPlan('site.window', ({ orderId, hazardId, machineIds, hours }, at) => {
  if (work(orderId)?.status !== 'scheduled') return;
  patchWork(orderId, { status: 'in_progress' });
  for (const id of machineIds) patchMachine(id, (m) => void (m.maintenance = undefined));
  strike(
    hazardId,
    machineIds.filter((id) => isUp(machineById(id)?.status ?? 'stopped')),
    {
      cause: 'structure',
      status: 'offline',
      delayMs: 0,
      durationMs: hours * HOUR,
      reason: 'Preventive maintenance',
      damaged: false
    }
  );
  plan('work.finish', { orderId }, at + hours * HOUR, `finish:${orderId}`);
});

const QUARTER = 91 * DAY;
const PREVENTIVE_CENTS_PER_NODE = 14_500;

export function setPreventive(siteId: Id, on: boolean): void {
  sync();
  const site = siteById(siteId);
  if (!site || site.status === 'closed') return;
  if (on) {
    const nextAt = simNow() + 14 * DAY;
    patchSite(siteId, (s) => void (s.preventive = { nextAt, hours: 2 }));
    plan('site.prevent', { siteId }, nextAt, `prevent:${siteId}`);
  } else {
    patchSite(siteId, (s) => void (s.preventive = null));
    unplan(`prevent:${siteId}`);
  }
}
onPlan('site.prevent', ({ siteId }, at) => {
  const site = siteById(siteId);
  if (!site?.preventive) return;
  const nodes = ownedNodes(siteId);
  if (nodes.length) {
    const paid = payFor(
      nodes.length * PREVENTIVE_CENTS_PER_NODE,
      site,
      undefined,
      'Quarterly preventive maintenance'
    );
    // Four in the morning, local time of the site, a week from now.
    if (paid.ok)
      scheduleMaintenance({ siteId, startsAt: (Math.floor(at / DAY) + 7) * DAY + 11 * HOUR, hours: 2 });
  }
  patchSite(siteId, (s) => {
    if (s.preventive) s.preventive.nextAt = at + QUARTER;
  });
  plan('site.prevent', { siteId }, at + QUARTER, `prevent:${siteId}`);
});
