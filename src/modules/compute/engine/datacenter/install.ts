import { everyKey } from '../keys';
import { DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { hash } from '@/kernel/rng';
import { vfs } from '@/kernel/vfs';
import { mustSku, skuById } from '../catalog';
import { alert, day, when } from '../mail';
import { addMachine, ownedNodes, setStatus } from '../machines';
import { core, dc } from '../state';
import { onPlan, plan, simNow, sync, unplan } from '../sim';
import { crewsFor } from './crews';
import { modelById } from './hardware';
import { findSlot, reinsure, siteById } from './sites';
import { addStock, takeStock } from './supply';
import { work, patchWork, nodeById, cancelWork, payFor } from './work-orders';
import { repaired } from './health';
import { watchNodes } from './failures';
import type { Crew, OwnedNode, Site, StockItem, WorkOrder } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';
import type { Id, Ms } from '@/contracts/common';
import type { Plans } from '../sim';
import type { Placed } from './sites';
import type { InstallSpec, Result } from './work-orders';

const NAMES = [
  'atlas',
  'borealis',
  'cygnus',
  'draco',
  'eridanus',
  'fornax',
  'gemini',
  'hydra',
  'indus',
  'lyra',
  'mensa',
  'norma',
  'orion',
  'perseus',
  'rigel',
  'sirius',
  'taurus',
  'vega'
];
const nextName = (): string => {
  // Servers on their way into a rack have a name already.
  const coming = Object.values(dc.get().work).flatMap(({ kind, status, title }) =>
    kind === 'install' && (status === 'scheduled' || status === 'in_progress')
      ? (title.split(' ')[1] ?? [])
      : []
  );
  const taken = new Set([...ownedNodes().map((n) => n.name), ...coming]);
  for (let round = 1; ; round++)
    for (const name of NAMES) if (!taken.has(`${name}-${round}`)) return `${name}-${round}`;
};

/** Rack units and rated power of a server the way it is going to be put together. */
function demand({ modelId, skuId, gpuCount }: Pick<InstallSpec, 'modelId' | 'skuId' | 'gpuCount'>): {
  units: number;
  watts: number;
} {
  const { units = 0, watts = 0, gpuCount: builtIn = 0 } = modelById(modelId) ?? {};
  return { units, watts: builtIn ? watts : watts + gpuCount * mustSku(skuId).tdpWatts };
}

/** What stands in the racks, and what is on its way there. */
function placedAt(site: Site): Placed[] {
  const placed: Placed[] = [...ownedNodes(site.id)];
  for (const { kind, payload } of core.get().plans) {
    if (kind !== 'work.finish') continue;
    const { orderId, install: spec } = payload as Plans['work.finish'];
    if (!spec || work(orderId)?.siteId !== site.id) continue;
    const { units, watts } = demand(spec);
    const slot = findSlot(site, units, watts, placed);
    if ('rack' in slot) placed.push({ ...slot, units, watts });
  }
  return placed;
}

/** Equipment of a server that is not in a rack: loose cards stay apart from their barebone. */
function backToStock(
  parts: Pick<InstallSpec, 'modelId' | 'skuId' | 'gpuCount' | 'costCents' | 'used' | 'warrantyUntil'>,
  location: StockItem['location'],
  working = parts.gpuCount
): void {
  const { modelId, skuId, gpuCount, costCents, used, warrantyUntil } = parts;
  const model = modelById(modelId);
  const common = { location, used, warrantyUntil };
  if (model?.gpuCount) {
    addStock({
      ...common,
      kind: 'server',
      title: model.name,
      skuId,
      modelId,
      quantity: 1,
      unitCostCents: costCents
    });
    return;
  }
  const frameCents = Math.min(costCents, model?.priceCents ?? 0);
  addStock({
    ...common,
    kind: 'chassis',
    title: model?.name ?? 'Barebone',
    modelId,
    quantity: 1,
    unitCostCents: frameCents
  });
  if (working > 0)
    addStock({
      ...common,
      kind: 'gpu',
      title: mustSku(skuId).name,
      skuId,
      quantity: working,
      unitCostCents: Math.round((costCents - frameCents) / gpuCount)
    });
}

export function install(input: {
  siteId: Id;
  stockId: Id;
  chassisId?: Id;
  gpuCount?: number;
  name?: string;
  crew: Crew;
  source?: PaySource;
}): { ok: true; order: WorkOrder } | { ok: false; message: string } {
  sync();
  const site = siteById(input.siteId);
  const item = dc.get().stock[input.stockId];
  if (!site || !item) return { ok: false, message: 'This equipment is no longer in stock.' };
  if (site.status !== 'active')
    return {
      ok: false,
      message:
        site.status === 'building'
          ? `The site is ready on ${day(site.readyAt)}.`
          : 'The site is not in service.'
    };
  if (item.kind !== 'server' && item.kind !== 'gpu')
    return { ok: false, message: 'Pick a server or graphics cards to install.' };

  let modelId = item.modelId ?? '';
  let gpuCount = modelById(modelId)?.gpuCount ?? 1;
  const chassis = input.chassisId ? dc.get().stock[input.chassisId] : undefined;
  if (item.kind === 'gpu') {
    const frame = chassis?.modelId ? modelById(chassis.modelId) : undefined;
    if (!frame?.slots || !chassis)
      return { ok: false, message: 'Loose graphics cards need a barebone to go into.' };
    gpuCount = Math.floor(input.gpuCount ?? Math.min(item.quantity, frame.slots));
    if (gpuCount < 1 || gpuCount > item.quantity)
      return { ok: false, message: `You have ${item.quantity} of these cards.` };
    if (gpuCount > frame.slots) return { ok: false, message: `${frame.name} has ${frame.slots} GPU slots.` };
    modelId = frame.id;
  }
  const model = modelById(modelId);
  const sku = skuById(item.skuId ?? model?.skuId ?? '');
  if (!model || !sku) return { ok: false, message: 'This equipment cannot be installed.' };
  if (model.datacenterOnly && site.kind === 'home')
    return {
      ok: false,
      message: `${model.name} needs 208 V three-phase power and a data center rack. It cannot run at home.`
    };

  const { units, watts } = demand({ modelId, skuId: sku.id, gpuCount });
  const slot = findSlot(site, units, watts, placedAt(site));
  if ('message' in slot) return { ok: false, message: slot.message };

  const crew = crewsFor(site.id).find((c) => c.crew === input.crew);
  if (!crew?.available) return { ok: false, message: crew?.note ?? 'Nobody is available.' };
  const hours =
    (item.kind === 'gpu' ? 2 + gpuCount * 0.35 : model.units >= 4 && model.datacenterOnly ? 4 : 0.8) *
    crew.pace;
  // Boxes standing somewhere else have to be shipped first.
  const moving = item.location !== site.id && !(item.location === 'home' && site.kind === 'home');
  const freight = moving ? 18_000 + (model.datacenterOnly ? 60_000 : 0) : 0;
  const costCents = Math.round(crew.hourlyCents * Math.max(1, hours)) + freight;
  const paid = payFor(costCents, site, input.source, `Installation of ${item.title}`);
  if (!paid.ok) return paid;

  const taken = takeStock(item.id, item.kind === 'gpu' ? gpuCount : 1);
  if (!taken) return { ok: false, message: 'This equipment is no longer in stock.' };
  const frame = chassis && item.kind === 'gpu' ? takeStock(chassis.id, 1) : null;

  const at = simNow();
  const startsAt = at + crew.startsInMs + (moving ? 2 * DAY : 0);
  const name = input.name?.trim() || nextName();
  const order: WorkOrder = {
    id: newId('wo'),
    siteId: site.id,
    kind: 'install',
    title: `Install ${name} (${gpuCount}x ${sku.name})`,
    createdAt: at,
    status: 'scheduled',
    crew: input.crew,
    technician: crew.technician,
    startsAt,
    endsAt: startsAt + hours * HOUR,
    costCents
  };
  dc.set((s) => void (s.work[order.id] = order));
  plan('work.start', { orderId: order.id }, startsAt, `start:${order.id}`);
  plan(
    'work.finish',
    {
      orderId: order.id,
      install: {
        modelId,
        skuId: sku.id,
        gpuCount,
        name,
        used: item.used,
        costCents: taken.unitCostCents * taken.quantity + (frame?.unitCostCents ?? 0),
        warrantyUntil: Math.min(item.warrantyUntil ?? at, frame?.warrantyUntil ?? Infinity)
      }
    },
    order.endsAt as Ms,
    `finish:${order.id}`
  );
  return { ok: true, order };
}

function rackNode(site: Site, spec: InstallSpec): OwnedNode | { message: string } {
  const model = modelById(spec.modelId);
  if (!model) return { message: 'Unknown system.' };
  const { units, watts } = demand(spec);
  const slot = findSlot(site, units, watts);
  if ('message' in slot) return slot;
  const id = newId('node');
  const at = simNow();
  const h = hash(id);
  const host = `10.${40 + (hash(site.id) % 60)}.${slot.rack}.${10 + slot.unit}`;
  const node: OwnedNode = {
    id,
    name: spec.name,
    kind: 'owned',
    provider: site.name,
    skuId: spec.skuId,
    gpuCount: spec.gpuCount,
    vcpus: model.vcpus,
    ramGb: model.ramGb,
    diskGb: Math.round(model.storageTb * 1000),
    containerDiskGb: 400,
    regionId: site.regionId,
    datacenterId: site.id,
    volume: `dcnode_${id}`,
    image: 'Ubuntu 24.04 LTS',
    status: 'running',
    hourlyCents: 0,
    createdAt: at,
    startedAt: at,
    ssh: { user: 'root', host, port: 22 },
    load: [],
    tier: 'owned',
    authorizedKeys: everyKey(),
    ports: [{ port: 22, protocol: 'tcp', url: `${host}:22`, label: 'SSH' }],
    modelId: spec.modelId,
    serial: `${model.vendor.slice(0, 1).toUpperCase()}${h.toString(36).toUpperCase().padStart(9, '0').slice(0, 9)}`,
    rack: slot.rack,
    unit: slot.unit,
    units,
    watts,
    psuRedundant: model.psuRedundant,
    used: spec.used,
    costCents: spec.costCents,
    installedAt: at,
    warrantyUntil: spec.warrantyUntil,
    energyKwh: 0,
    rental: null
  };
  addMachine(node, { epoch: 0, imageGb: 0, facility: site.id, reliability: 0.999 });
  void vfs.mkdir(node.volume, '/').catch(() => undefined);
  return node;
}

onPlan('work.start', ({ orderId }) => {
  if (work(orderId)?.status === 'scheduled' || work(orderId)?.status === 'waiting_part')
    patchWork(orderId, { status: 'in_progress' });
});

onPlan('work.finish', ({ orderId, install: spec }) => {
  const order = work(orderId);
  const site = order && siteById(order.siteId);
  if (!order || !site || order.status === 'canceled' || order.status === 'done') return;
  if (order.kind === 'install' && spec) {
    const node = site.status === 'closed' ? { message: 'The site is closed.' } : rackNode(site, spec);
    if ('message' in node) {
      patchWork(orderId, { status: 'canceled' });
      backToStock(spec, site.status === 'closed' ? 'home' : site.id);
      alert({
        from: 'datacenter',
        title: 'Installation not possible',
        body: node.message,
        path: `/site/${site.id}`
      });
      return;
    }
    patchWork(orderId, { status: 'done', machineId: node.id });
    reinsure(site.id);
    watchNodes();
    alert({
      from: 'datacenter',
      title: `${node.name} is online`,
      body: `${node.gpuCount}x ${mustSku(node.skuId).name} passed burn-in at ${site.name}.`,
      path: `/machine/${node.id}`
    });
    return;
  }
  patchWork(orderId, { status: 'done' });
  if (order.machineId && order.component) repaired(order);
});

export function uninstall(machineId: Id): Result {
  sync();
  const node = nodeById(machineId);
  if (!node) return { ok: false, message: 'Server not found.' };
  if (node.rental?.contract)
    return {
      ok: false,
      message: `A renter is using this server until ${when(node.rental.contract.endsAt)}. Unlist it and wait for the contract to end.`
    };
  if (siteById(node.datacenterId)?.status === 'suspended')
    return { ok: false, message: 'The operator does not release equipment while invoices are unpaid.' };
  for (const key of [`rent:${machineId}`, `recover:${machineId}`]) unplan(key);
  setStatus(machineId, 'terminated', 'Taken out of service');
  backToStock({ ...node, used: true }, node.datacenterId, node.gpuCount - (node.deadGpus?.length ?? 0));
  for (const order of Object.values(dc.get().work))
    if (order.machineId === machineId && !['done', 'canceled'].includes(order.status)) cancelWork(order.id);
  void vfs.removeVolume(node.volume).catch(() => undefined);
  reinsure(node.datacenterId);
  return { ok: true };
}
