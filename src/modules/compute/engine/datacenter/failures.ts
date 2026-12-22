import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash, rng } from '@/kernel/rng';
import { teamSkill } from '@/world/company';
import { raiseHazard, wipeVolume } from '../hazards/engine';
import { alert } from '../mail';
import { interrupt, isUp, ownedNodes, patchMachine, setStatus } from '../machines';
import { loadAt } from '../power';
import { busId } from '../smi';
import { core, dc } from '../state';
import { onPlan, plan, simNow } from '../sim';
import { siteClimate } from './climate';
import { COMPONENTS } from './hardware';
import { siteById } from './sites';
import { nodeById, openWork } from './work-orders';
import { power, blocksPower, derateOf, dispatch } from './health';
import type { Component, OwnedNode, Site, WorkOrder } from '@/contracts/compute';
import type { Id, Ms } from '@/contracts/common';

declare module '../sim' {
  interface Plans {
    'node.day': Record<string, never>;
    'node.fail': { id: Id; component: Component; gpuIndex?: number };
  }
}

/**
 * Chance per day that a component gives up. Heat doubles the rate every ten degrees, load and age count, brand-new
 * parts have their own weak weeks, and maintained machines last longer.
 */
export function failureChance(
  component: Component,
  node: Pick<OwnedNode, 'gpuCount' | 'used' | 'installedAt'>,
  conditions: { at: Ms; util: number; inletC: number; preventive: boolean }
): number {
  const { perYear, perGpu } = COMPONENTS[component];
  const age = (conditions.at - node.installedAt) / DAY;
  const infant = !node.used && age < 45 ? 2.2 : 1;
  const wear = node.used ? 2.1 : 1 + age / 1400;
  const heat = 2 ** ((conditions.inletC - 24) / 10);
  const load =
    component === 'gpu' || component === 'psu' || component === 'fan' ? 0.45 + 0.85 * conditions.util : 1;
  const care = conditions.preventive && component !== 'firmware' ? 0.65 : 1;
  return (
    1 - Math.exp((-perYear * (perGpu ? node.gpuCount : 1) * infant * wear * heat * load * care) / 365.25)
  );
}

/** Starts the daily draw of component failures once there is something that can fail. */
export function watchNodes(): void {
  if (!ownedNodes().length) return;
  plan('node.day', {}, (Math.floor(simNow() / DAY) + 1) * DAY, 'node.day');
}
onPlan('node.day', (_, at) => {
  const today = Math.floor(at / DAY);
  for (const node of ownedNodes()) {
    if (!isUp(node.status)) continue;
    const site = siteById(node.datacenterId);
    const conditions = {
      at,
      util: loadAt(node.id, at).util,
      inletC: siteClimate(node.datacenterId, at)?.inletC ?? 24,
      preventive: !!site?.preventive
    };
    for (const component of Object.keys(COMPONENTS) as Component[]) {
      const r = rng(`${core.get().seed}:${node.id}:${component}:${today}`);
      if (!r.chance(failureChance(component, node, conditions))) continue;
      plan(
        'node.fail',
        { id: node.id, component, gpuIndex: component === 'gpu' ? r.int(0, node.gpuCount - 1) : undefined },
        at + r.next() * DAY,
        `failing:${node.id}:${component}`
      );
    }
    checkHeat(node, conditions.inletC, at);
  }
  watchNodes();
});

/** Servers protect themselves: they throttle in hot air and switch off before they are damaged. */
function checkHeat(node: OwnedNode, inletC: number, at: Ms): void {
  if (inletC < 35) return;
  const off = inletC >= 43;
  interrupt(node.id, {
    status: off ? 'offline' : 'degraded',
    reason: off
      ? `Thermal shutdown: intake air at ${Math.round(inletC)} °C`
      : `Thermal throttling: intake air at ${Math.round(inletC)} °C`,
    until: at + (off ? 3 : 10) * HOUR,
    derate: 0.6
  });
  alert({
    from: 'datacenter',
    title: off ? `${node.name} shut down: too hot` : `${node.name} is throttling`,
    body: `The intake air is at ${Math.round(inletC)} °C. The cooling cannot keep up with ${(siteClimate(node.datacenterId, at)?.itKw ?? 0).toFixed(1)} kW.`,
    path: `/site/${node.datacenterId}`,
    group: `dc:${node.datacenterId}`
  });
}

function evidence(node: OwnedNode, component: Component, gpuIndex = 0): string {
  const pci = busId(node, gpuIndex).slice(4, 14).toLowerCase();
  const seed = hash(`${node.id}:${component}:${simNow()}`);
  switch (component) {
    case 'gpu':
      return seed % 3
        ? `NVRM: Xid (PCI:${pci}): 79, pid='<unknown>', name=<unknown>, GPU has fallen off the bus.`
        : `NVRM: Xid (PCI:${pci}): 48, pid='<unknown>', name=<unknown>, An uncorrectable double bit error (DBE) has been detected on GPU in the framebuffer at partition ${seed % 8}, subpartition ${seed % 2}.`;
    case 'firmware':
      return `NVRM: Xid (PCI:${pci}): 119, pid=${1000 + (seed % 9000)}, name=python, Timeout after 45s of waiting for RPC response from GPU${gpuIndex} GSP! Expected function 76 (GSP_RM_CONTROL)`;
    case 'psu':
      return `IPMI SEL: Power Supply #0x${(200 + (seed % 4)).toString(16)} | Failure detected | Asserted`;
    case 'nvme':
      return `nvme nvme${seed % 4}: controller is down; will reset: CSTS=0xffffffff, PCI_STATUS=0xffff`;
    case 'dimm':
      return `EDAC MC${seed % 2}: ${200 + (seed % 900)} CE memory read error on CPU_SrcID#${seed % 2}_MC#${seed % 4}_Chan#${seed % 2}_DIMM#0`;
    case 'fan':
      return `IPMI SEL: Fan #0x${(48 + (seed % 10)).toString(16)} | Lower Critical going low | Asserted | Reading 0 < Threshold 1400 RPM`;
    case 'nic':
      return `mlx5_core 0000:${pci.slice(5, 7)}:00.0: firmware fatal error, health compromised - reached miss count`;
    case 'motherboard':
      return 'IPMI SEL: System Event #0x01 | Undetermined system hardware failure | Asserted';
  }
}

export function failNode(id: Id, component: Component, gpuIndex?: number): void {
  const node = nodeById(id);
  if (!node || !isUp(node.status)) return;
  if (component !== 'gpu' && openWork(id).some((w) => w.component === component)) return;
  if (component === 'gpu' && (gpuIndex === undefined || node.deadGpus?.includes(gpuIndex))) return;
  const at = simNow();
  const site = siteById(node.datacenterId) as Site;
  const spec = COMPONENTS[component];
  const line = evidence(node, component, gpuIndex);
  const order: WorkOrder = {
    id: newId('wo'),
    siteId: site.id,
    machineId: id,
    kind: 'repair',
    title: component === 'gpu' ? `GPU ${gpuIndex} failed` : spec.title,
    component,
    gpuIndex,
    evidence: line,
    createdAt: at,
    status: 'open',
    costCents: 0
  };
  dc.set((s) => void (s.work[order.id] = order));
  if (component === 'gpu')
    patchMachine(id, (m) => void (m.deadGpus = [...(m.deadGpus ?? []), gpuIndex as number]));
  const current = nodeById(id) as OwnedNode;
  const down = blocksPower(order, current);
  const hazard = raiseHazard({
    kind: 'hardware_failure',
    title: `${node.name}: ${order.title}`,
    detail: line,
    regionId: node.regionId,
    machineIds: [id],
    datacenterId: site.id,
    severity: down ? 'severe' : 'moderate',
    startsAt: at,
    source: 'simulated'
  });
  dc.set((s) => void (s.cases[order.id] = hazard.id));
  if (component === 'nvme' && down) wipeVolume(node);
  // A dying GPU takes the driver, and every process using it, down with it before the server comes back without it.
  if (down) setStatus(id, 'offline', order.title, { resume: 'running' });
  else if (component === 'gpu') {
    setStatus(id, 'offline', `${order.title}; rebooting`, { resume: 'degraded' });
    plan('power.back', { id, epoch: core.get().meta[id].epoch }, at + 7 * MINUTE, `power:${id}`);
  } else setStatus(id, 'degraded', order.title, { derate: derateOf(component) });

  alert({
    from: 'datacenter',
    title: `${node.name}: ${order.title}`,
    body: down
      ? 'The server is offline.'
      : component === 'gpu'
        ? `It continues with ${current.gpuCount - (current.deadGpus?.length ?? 0)} of ${node.gpuCount} GPUs after a reboot.`
        : 'The server keeps running.',
    path: `/machine/${id}`,
    group: `dc:${site.id}`
  });
  // A good infrastructure team does not wait for orders.
  if (teamSkill('infra') > 0.3) {
    if (component === 'firmware') power(id, 'cycle');
    else dispatch(order.id, 'team');
  }
}
onPlan('node.fail', ({ id, component, gpuIndex }) => failNode(id, component, gpuIndex));
