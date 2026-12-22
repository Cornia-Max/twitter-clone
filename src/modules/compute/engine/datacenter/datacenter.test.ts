import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { money } from '@/world/money';
import { compute, datacenter } from '..';
import { isUp, machineById, ownedNodes } from '../machines';
import { advance } from '../sim';
import { raiseHazard, strike } from '../hazards/engine';
import { watchSites } from './disasters';
import { core, dc } from '../state';
import { calm, freshWorld } from '../testing';
import { failNode, failureChance } from './failures';
import { modelById } from './hardware';
import { occupancy } from './rental';
import { addStock, receiveParcel } from './supply';
import type { OwnedNode, Site } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let source: PaySource;
let checking = '';
const pass = (ms: number): void => {
  clock.advance(ms);
  advance();
};
beforeEach(() => {
  ({ checking } = freshWorld());
  source = { accountId: checking };
});

const open = (planId: string): Site => {
  const opened = datacenter.open(planId, { source });
  if (!opened.ok) throw new Error(opened.message);
  return opened.site;
};
/** A 4x 4090 rig built at home from cards that came by parcel. */
function homeRig(): OwnedNode {
  const site = open('home:240v');
  pass(7 * DAY);
  buy(site.id, 'ws-4090x4');
  const [box] = datacenter.stock();
  const started = datacenter.install({ siteId: site.id, stockId: box.id, crew: 'self' });
  if (!started.ok) throw new Error(started.message);
  pass(DAY);
  return datacenter.nodes()[0];
}
function deliver(siteId: string, kind: 'server' | 'gpu' | 'chassis', id: string, quantity = 1): string {
  const model = kind === 'gpu' ? undefined : modelById(id);
  addStock({
    kind,
    title: id,
    skuId: kind === 'gpu' ? id : model?.skuId || undefined,
    modelId: model?.id,
    quantity,
    location: siteId,
    used: false,
    unitCostCents: model?.priceCents ?? 240_000,
    warrantyUntil: clock.now() + 365 * DAY
  });
  return datacenter.stock().find((item) => item.title === id)?.id as string;
}
function rack(siteId: string, modelId: string, count: number): OwnedNode[] {
  const stockId = deliver(siteId, 'server', modelId, count);
  for (let i = 0; i < count; i++) {
    const started = datacenter.install({ siteId, stockId, crew: 'contractor', source });
    if (!started.ok) throw new Error(started.message);
  }
  pass(2 * DAY);
  calm();
  return datacenter.nodes(siteId);
}
function raise(kind: 'hurricane' | 'grid_failure'): string {
  return raiseHazard({
    kind,
    title: kind,
    detail: 'x',
    machineIds: [],
    severity: 'extreme',
    startsAt: clock.now(),
    source: 'simulated'
  }).id;
}
function hit(hazardId: string, ids: string[], durationMs: number, damaged = false): void {
  strike(hazardId, ids, {
    cause: 'power',
    status: 'offline',
    delayMs: 0,
    durationMs,
    reason: 'Utility power failure',
    damaged
  });
}
function buy(siteId: string, modelId: string, quantity = 1): void {
  const quote = datacenter.requestQuote({ siteId, items: [{ modelId, quantity }] });
  expect(datacenter.order(quote.id, source).ok).toBe(false);
  pass(4 * DAY);
  const ordered = datacenter.order(quote.id, source);
  if (!ordered.ok) throw new Error(ordered.message);
  pass(quote.leadDays * DAY + 14 * DAY);
  expect(datacenter.orders()[0].status).toBe('delivered');
}

describe('sites', () => {
  it('exist everywhere with rising price and lead time', () => {
    const plans = datacenter.plans('dallas');
    expect(plans.map((p) => p.kind)).toEqual(['colo', 'colo', 'colo', 'lease', 'build']);
    for (let i = 1; i < plans.length; i++) {
      expect(plans[i].upfrontCents).toBeGreaterThan(plans[i - 1].upfrontCents);
      expect(plans[i].leadDays).toBeGreaterThan(plans[i - 1].leadDays);
    }
  });

  it('are handed over after their lead time and billed monthly from then on', () => {
    const site = open('dallas:cabinet');
    expect(datacenter.site(site.id)?.status).toBe('building');
    pass(9 * DAY);
    expect(datacenter.site(site.id)?.status).toBe('building');
    pass(2 * DAY);
    expect(datacenter.site(site.id)?.status).toBe('active');
    pass(65 * DAY);
    const bills = datacenter.bills(site.id);
    expect(bills).toHaveLength(2);
    expect(bills[0]).toMatchObject({ status: 'paid', totalCents: site.monthlyCents });
  });

  it('cut the power on unpaid bills and restore it after payment', () => {
    const listeners = watchSites();
    const rig = homeRig();
    const site = datacenter.sites()[0];
    calm();
    money.set((s) => void (s.accounts[checking].balanceCents = 0));
    pass(50 * DAY);
    expect(datacenter.site(site.id)?.status).toBe('suspended');
    expect(machineById(rig.id)?.status).toBe('offline');
    const [bill] = datacenter.bills(site.id).filter((b) => b.status === 'failed');
    expect(bill.kwh).toBeGreaterThan(5);
    expect(datacenter.payBill(bill.id).ok).toBe(false);
    money.set((s) => void (s.accounts[checking].balanceCents = 500_000));
    for (const b of datacenter.bills(site.id).filter((x) => x.status === 'failed'))
      expect(datacenter.payBill(b.id).ok).toBe(true);
    expect(datacenter.site(site.id)?.status).toBe('active');
    expect(isUp(machineById(rig.id)?.status ?? 'offline')).toBe(true);
    listeners.forEach((stop) => stop());
  });

  it('bring every server back after payment, also when the grid failed while they were cut off', () => {
    const listeners = watchSites();
    const rig = homeRig();
    const site = datacenter.sites()[0];
    calm();
    money.set((s) => void (s.accounts[checking].balanceCents = 0));
    pass(50 * DAY);
    expect(datacenter.site(site.id)?.status).toBe('suspended');
    hit(raise('grid_failure'), [rig.id], HOUR);
    pass(2 * HOUR);
    money.set((s) => void (s.accounts[checking].balanceCents = 5_000_000));
    for (const b of datacenter.bills(site.id).filter((x) => x.status === 'failed'))
      expect(datacenter.payBill(b.id).ok).toBe(true);
    expect(isUp(machineById(rig.id)?.status ?? 'offline')).toBe(true);
    listeners.forEach((stop) => stop());
  });

  it('are billed on the day of the handover, or the last day of a shorter month', () => {
    vi.useFakeTimers({ now: new Date(2027, 0, 21, 12), toFake: ['Date'] });
    clock.resetOffset();
    ({ checking } = freshWorld());
    source = { accountId: checking };
    const site = open('dallas:cabinet');
    const readyAt = new Date(site.readyAt);
    expect(readyAt.getDate()).toBe(31);
    pass(100 * DAY);
    const days = datacenter.bills(site.id).map((b) => new Date(b.at).toDateString());
    expect(days.reverse()).toEqual(['Sun Feb 28 2027', 'Wed Mar 31 2027', 'Fri Apr 30 2027']);
    vi.useRealTimers();
    clock.resetOffset();
  });

  it('each get their own insurance claim paid when one disaster hits two of them', () => {
    const sites = [open('dallas:cabinet'), open('dallas:cabinet')];
    pass(11 * DAY);
    const nodes = sites.flatMap((site) => {
      const racked = rack(site.id, 'ws-4090x4', 2);
      datacenter.setInsurance(site.id, true);
      return racked;
    });
    const ids = nodes.map((n) => n.id);
    // Which servers survive is up to the hazard: take one that spares none.
    let storm = raise('hurricane');
    while (!ids.every((id) => rng(`${storm}:destroyed:${id}`).chance(0.7))) storm = raise('hurricane');
    hit(storm, ids, 3 * DAY, true);
    expect(ownedNodes()).toHaveLength(0);
    expect(core.get().plans.filter((p) => p.kind === 'insurance.pay')).toHaveLength(2);
  });
});

describe('servers', () => {
  it('are quoted, paid in two halves, shipped, installed and online', () => {
    const site = open('dallas:suite');
    pass(85 * DAY);
    const before = money.get().accounts[checking].balanceCents;
    buy(site.id, 'smci-h100');
    const model = modelById('smci-h100');
    expect(before - money.get().accounts[checking].balanceCents).toBeGreaterThan(model?.priceCents ?? 0);
    const box = datacenter.stock()[0];
    expect(datacenter.install({ siteId: site.id, stockId: box.id, crew: 'team' }).ok).toBe(false);
    expect(datacenter.install({ siteId: site.id, stockId: box.id, crew: 'contractor', source }).ok).toBe(
      true
    );
    pass(2 * DAY);
    const [node] = datacenter.nodes(site.id);
    expect(node).toMatchObject({ gpuCount: 8, skuId: 'h100-sxm', rack: 1, unit: 1, kind: 'owned' });
    expect(compute.capacity(node.id).gpuCount).toBe(8);
    const climate = datacenter.climate(site.id);
    expect(climate?.itKw).toBeGreaterThan(1.5);
    expect(climate?.facilityKw).toBeGreaterThan(climate?.itKw ?? 0);
  });

  it('do not fit where power is missing', () => {
    const site = open('home:outlet');
    receiveParcel({
      orderId: 'o1',
      at: clock.now(),
      items: [
        {
          title: 'Skytech Gaming PC Desktop RTX 4090',
          quantity: 5,
          priceCents: 340_000,
          category: 'computers',
          gpuSkuId: 'rtx-4090'
        }
      ]
    });
    const [pc] = datacenter.stock();
    expect(pc).toMatchObject({ kind: 'server', quantity: 5 });
    expect(datacenter.install({ siteId: site.id, stockId: pc.id, crew: 'self' }).ok).toBe(true);
    pass(DAY);
    expect(datacenter.install({ siteId: site.id, stockId: pc.id, crew: 'self' }).ok).toBe(true);
    pass(DAY);
    const third = datacenter.install({ siteId: site.id, stockId: pc.id, crew: 'self' });
    expect(third).toMatchObject({ ok: false });
    expect(third.ok ? '' : third.message).toMatch(/Not enough power/);
  });

  it('are only accepted when everything that is on its way fits as well', () => {
    const site = open('home:240v');
    pass(7 * DAY);
    const kw = datacenter.site(site.id)?.powerKw ?? 0;
    const model = modelById('ws-4090x4');
    const fits = Math.floor((kw * 1000) / (model?.watts ?? 1));
    const stockId = deliver(site.id, 'server', 'ws-4090x4', fits);
    for (let i = 0; i < fits; i++)
      expect(datacenter.install({ siteId: site.id, stockId, crew: 'self' }).ok).toBe(true);
    const cards = deliver(site.id, 'gpu', 'rtx-4090');
    const chassisId = deliver(site.id, 'chassis', 'frame-4');
    const last = datacenter.install({
      siteId: site.id,
      stockId: cards,
      chassisId,
      gpuCount: 1,
      crew: 'self'
    });
    expect(last).toMatchObject({ ok: false, message: expect.stringMatching(/power/) });
    expect(datacenter.stock().map((i) => i.id)).toContain(chassisId);
  });

  it('go back into stock with their chassis when they cannot be installed after all', () => {
    const site = open('home:240v');
    pass(7 * DAY);
    const cards = deliver(site.id, 'gpu', 'rtx-4090', 2);
    const chassisId = deliver(site.id, 'chassis', 'frame-4');
    const started = datacenter.install({
      siteId: site.id,
      stockId: cards,
      chassisId,
      gpuCount: 2,
      crew: 'self'
    });
    expect(started.ok).toBe(true);
    dc.set((s) => void (s.sites[site.id].powerKw = 0.1));
    pass(2 * DAY);
    expect(datacenter.nodes(site.id)).toHaveLength(0);
    expect(datacenter.stock()).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'gpu', quantity: 2, unitCostCents: 240_000 }),
        expect.objectContaining({ kind: 'chassis', modelId: 'frame-4', quantity: 1, unitCostCents: 390_000 })
      ])
    );
  });

  it('fail at the published rates', () => {
    const node = { gpuCount: 8, used: false, installedAt: 0 };
    const conditions = { at: 200 * DAY, util: 0.65, inletC: 24, preventive: false };
    const perYear = 1 - (1 - failureChance('gpu', node, conditions)) ** 365;
    expect(perYear).toBeGreaterThan(0.3);
    expect(perYear).toBeLessThan(0.42);
    expect(failureChance('gpu', node, { ...conditions, inletC: 34 })).toBeCloseTo(
      failureChance('gpu', node, conditions) * 2,
      3
    );
    expect(failureChance('gpu', { ...node, used: true }, conditions)).toBeGreaterThan(
      failureChance('gpu', node, conditions)
    );
    expect(failureChance('psu', node, { ...conditions, preventive: true })).toBeLessThan(
      failureChance('psu', node, conditions)
    );
  });

  it('go on without a dead GPU until somebody replaces it', () => {
    const rig = homeRig();
    calm();
    failNode(rig.id, 'gpu', 2);
    expect(machineById(rig.id)?.status).toBe('offline');
    pass(HOUR);
    expect(machineById(rig.id)).toMatchObject({ status: 'degraded', deadGpus: [2] });
    expect(compute.capacity(rig.id).gpuCount).toBe(3);
    const [order] = datacenter.workOrders({ machineId: rig.id, open: true });
    expect(order.evidence).toMatch(/Xid/);
    expect(datacenter.dispatch(order.id, 'contractor', source).ok).toBe(true);
    pass(20 * DAY);
    expect(datacenter.workOrders({ machineId: rig.id, open: true })).toHaveLength(0);
    expect(machineById(rig.id)?.deadGpus).toEqual([]);
    expect(machineById(rig.id)?.status).toBe('running');
  });

  it('come back out of the rack as used equipment that can be sold', () => {
    const rig = homeRig();
    expect(datacenter.uninstall(rig.id).ok).toBe(true);
    expect(ownedNodes()).toHaveLength(0);
    const [box] = datacenter.stock();
    expect(box).toMatchObject({ used: true, modelId: 'ws-4090x4' });
    const price = datacenter.resaleCents(box.id);
    expect(price).toBeGreaterThan(100_000);
    expect(price).toBeLessThan(box.unitCostCents);
    const before = money.get().accounts[checking].balanceCents;
    expect(datacenter.sell(box.id, 1, checking).ok).toBe(true);
    pass(8 * DAY);
    expect(money.get().accounts[checking].balanceCents).toBeGreaterThan(before + price - 60_000);
  });
});

describe('renting out', () => {
  it('fills by price', () => {
    expect(occupancy(0.8, 0.99)).toBeGreaterThan(0.7);
    expect(occupancy(1, 0.99)).toBeGreaterThan(occupancy(1.3, 0.99));
    expect(occupancy(2, 0.99)).toBeLessThan(0.06);
    expect(occupancy(1, 0.85)).toBeLessThan(occupancy(1, 0.99) / 2);
  });

  it('earns while rented, blocks the memory, and pays out weekly', () => {
    const rig = homeRig();
    calm();
    const { medianCents } = datacenter.rentalMarket('rtx-4090');
    expect(datacenter.listForRent(rig.id, Math.round(medianCents * 0.8), checking).ok).toBe(true);
    pass(60 * DAY);
    const node = machineById(rig.id) as OwnedNode;
    const ceiling = medianCents * 0.8 * 0.75 * 4 * 24 * 60;
    expect(node.rental?.earnedCents).toBeGreaterThan(ceiling * 0.4);
    expect(node.rental?.earnedCents).toBeLessThan(ceiling);
    const paid = datacenter.payouts().reduce((sum, p) => sum + p.amountCents, 0);
    expect(datacenter.payouts().length).toBeGreaterThanOrEqual(7);
    expect(paid).toBeLessThanOrEqual((node.rental?.earnedCents ?? 0) + 1);
    if (node.rental?.contract)
      expect(compute.attach(rig.id, { workId: 'mine', label: 'x', gpuUtil: 1, vramGb: 80 }).ok).toBe(false);
  });

  it('honours a running contract after unlisting, and ends with it', () => {
    const rig = homeRig();
    calm();
    const { medianCents } = datacenter.rentalMarket('rtx-4090');
    expect(datacenter.listForRent(rig.id, Math.round(medianCents * 0.6), checking).ok).toBe(true);
    const contract = (): NonNullable<OwnedNode['rental']>['contract'] | undefined =>
      (machineById(rig.id) as OwnedNode).rental?.contract;
    for (let i = 0; i < 500 && !contract(); i++) pass(HOUR);
    const { endsAt } = contract() as { endsAt: number };
    datacenter.unlist(rig.id);
    expect(contract()).toBeTruthy();
    pass(endsAt - clock.now() + HOUR);
    expect(machineById(rig.id)).toMatchObject({ rental: null, load: [] });
    pass(20 * DAY);
    expect(machineById(rig.id)).toMatchObject({ rental: null });
    expect(datacenter.uninstall(rig.id).ok).toBe(true);
  });
});
