import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { compute, datacenter } from '..';
import { advance } from '../sim';
import { dc } from '../state';
import { calm, freshWorld } from '../testing';
import { modelById } from './hardware';
import { feeder, plantOf } from './plant-fixture';
import { halls, plants } from './plant';
import { addStock } from './supply';
import type { Plant, Site } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

let source: PaySource;
const pass = (ms: number): void => {
  clock.advance(ms);
  advance();
};
// The air outside is warmer in the afternoon and one start of the engines in sixty fails: always the same afternoon.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 5, 18, 20) });
  const { checking } = freshWorld();
  source = { accountId: checking };
  plants.reset();
});
afterAll(() => void vi.useRealTimers());

function hall(change: Partial<Plant> = {}, site: Partial<Site> = {}): Site {
  const at = clock.now();
  halls.adopt({
    id: 'hall',
    name: 'Test hall',
    kind: 'build',
    regionId: datacenter.plans().find((p) => p.kind === 'build')?.regionId ?? '',
    planId: 'property:1',
    status: 'building',
    createdAt: at,
    readyAt: at + 1000,
    powerKw: 750,
    racks: 20,
    rackKw: 40,
    pue: 1.3,
    redundancy: 'N+1',
    upsMinutes: 5,
    generatorHours: 0,
    fibreCarriers: 1,
    uplinkGbps: 10,
    monthlyCents: 0,
    kwhCents: 0,
    termEndsAt: at,
    payWith: source,
    plant: plantOf(change),
    ...site
  });
  pass(2000);
  halls.open('hall');
  return datacenter.site('hall') as Site;
}
function servers(count: number, util: number): string[] {
  const model = modelById('smci-h100');
  addStock({
    kind: 'server',
    title: 'smci-h100',
    skuId: model?.skuId,
    modelId: 'smci-h100',
    quantity: count,
    location: 'hall',
    used: false,
    unitCostCents: 1,
    warrantyUntil: clock.now() + 365 * DAY
  });
  const stockId = datacenter.stock()[0].id;
  for (let i = 0; i < count; i++) {
    const started = datacenter.install({ siteId: 'hall', stockId, crew: 'contractor', source });
    if (!started.ok) throw new Error(started.message);
  }
  for (let i = 0; i < 40 && datacenter.nodes('hall').length < count; i++) pass(6 * HOUR);
  calm();
  const ids = datacenter.nodes('hall').map((n) => n.id);
  for (const id of ids) compute.attach(id, { workId: `w:${id}`, label: 'train', gpuUtil: util, vramGb: 400 });
  pass(1000);
  return ids;
}

describe('a hall of its own', () => {
  it('takes servers like any other site and measures the whole chain', () => {
    hall();
    const ids = servers(4, 0.95);
    expect(ids).toHaveLength(4);
    const chain = halls.chain('hall');
    expect(chain?.itKw).toBeGreaterThan(25);
    expect(chain?.itKw).toBeCloseTo(datacenter.climate('hall')?.itKw ?? 0, 1);
    expect(chain?.speed).toBe(1);
  });

  it('goes dark alone when the utility disconnects its meter, also with a second line', () => {
    hall({ secondFeeder: true });
    const [id] = servers(4, 0.95);
    halls.cutOff('hall', { by: 'Test Power', hours: 24 });
    expect(halls.outageOf('feeder-1')).toBeUndefined();
    pass(2 * HOUR);
    expect(halls.chain('hall')?.source).toBe('none');
    expect(halls.chain('hall')?.itKw).toBe(0);
    expect(compute.machine(id)?.status).toBe('offline');
    pass(23 * HOUR);
    expect(halls.chain('hall')?.source).toBe('grid');
    expect(compute.machine(id)?.status).not.toBe('offline');
  });

  it('slows the cards down when the cooling is short, and brings them back', () => {
    hall({ cooling: { kind: 'air', units: 1, unitKw: 18, designC: 40 } });
    const [id] = servers(4, 0.95);
    const node = compute.machine(id);
    expect(node?.status).toBe('degraded');
    const speed = halls.chain('hall')?.speed ?? 1;
    expect(speed).toBeGreaterThan(0.5);
    expect(speed).toBeLessThan(0.95);
    halls.adjust('hall', (site) => void (site.plant && (site.plant.cooling.units = 3)));
    expect(compute.machine(id)?.status).toBe('running');
  });

  it('switches off when nothing carries the heat away', () => {
    hall({ cooling: { kind: 'air', units: 1, unitKw: 5, designC: 40 } });
    const [id] = servers(3, 0.95);
    expect(compute.machine(id)?.status).toBe('offline');
    expect(halls.events('hall').some((e) => e.kind === 'shutdown')).toBe(true);
  });

  it('trips an overloaded rack after the time of the curve, also while nobody watches', () => {
    hall({}, { rackKw: 8 });
    const ids = servers(2, 1);
    const racks = new Set(datacenter.nodes('hall').map((n) => n.rack));
    // Nameplates allow one a rack at 8 kW x 1.3; then the breakers turn out smaller.
    expect(racks.size).toBe(2);
    halls.adjust('hall', (site) => void (site.rackKw = 6));
    const chain = halls.chain('hall');
    expect(chain?.tripsAt).toBeGreaterThan(clock.now());
    pass(3 * HOUR);
    expect(compute.machine(ids[0])?.statusReason).toContain('Breaker of rack');
    expect(halls.reset('hall', 1).ok).toBe(true);
    halls.adjust('hall', (site) => void (site.rackKw = 40));
    pass(MINUTE);
    expect(compute.machine(ids[0])?.status).toBe('running');
  });

  it('takes the street down with it when the line is overloaded', () => {
    const seen: string[] = [];
    const off = bus.on('feeder.state', ({ state }) => void seen.push(state));
    hall({ feeder: feeder({ limitKw: 45, othersKw: 30 }) });
    const [id] = servers(4, 1);
    for (let i = 0; i < 30 && !seen.includes('failed'); i++) pass(HOUR);
    expect(seen).toContain('sagging');
    expect(seen).toContain('failed');
    expect(halls.outageOf('feeder-1')).toBeDefined();
    pass(10 * MINUTE);
    expect(compute.machine(id)?.status).toBe('offline');
    pass(6 * HOUR);
    off();
    expect(seen).toContain('back');
  });

  it('runs on generators, and only as long as the diesel lasts', () => {
    // 300 kW of generators, 200 litres: at 0.27 l/kWh a load around 40 kW lasts roughly 18 hours.
    hall({ generators: { units: 1, unitKw: 300, litres: 200, refuel: false } });
    const [id] = servers(4, 1);
    halls.fail(feeder(), { cause: 'a test', hours: 60 });
    expect(halls.chain('hall')?.source).toBe('generators');
    pass(6 * HOUR);
    expect(compute.machine(id)?.status).not.toBe('offline');
    pass(30 * HOUR);
    expect(compute.machine(id)?.statusReason).toBe('No power in the hall');
  });

  it('keeps metering through an absence and bills the highest demand', () => {
    hall({ cooling: { kind: 'air', units: 1, unitKw: 30, designC: 18 } });
    servers(4, 0.95);
    const start = clock.now();
    pass(3 * DAY);
    const once = plants.get().meter.hall;
    expect(once.mostKw).toBeGreaterThan(30);
    expect(clock.now() - start).toBeGreaterThanOrEqual(3 * DAY);
    const bill = halls.meter('hall');
    expect(bill?.lines.some((l) => l.label.includes('demand'))).toBe(true);
    expect(dc.get().meter.hall).toBeGreaterThan(0);
  });
});
