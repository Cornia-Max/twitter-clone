import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { bus } from '@/kernel/bus';
import { rng } from '@/kernel/rng';
import { compute, cloud } from '..';
import { isUp, machineById } from '../machines';
import { slaShare } from '../market/sla';
import { allRegions, regionById } from '../regions';
import { advance } from '../sim';
import { calm, freshWorld, rentPod } from '../testing';
import { KINDS, dailyRate, hazardsOn } from './climatology';
import { raiseHazard, strike } from './engine';
import { COMMUNITY, impactOf, SECURE } from './impact';
import type { RegionSpec } from '../regions';
import type { Hazard } from '@/contracts/compute';

vi.mock('@/mirror', () => ({
  mirror: { raw: async () => null, gpuPrices: async () => [], hazards: async () => [] }
}));

const START = Math.floor(Date.UTC(2027, 0, 1) / DAY);

describe('base rates', () => {
  it('give the same events for the same world, region and day', () => {
    const miami = regionById('miami') as RegionSpec;
    const year = (seed: string) =>
      Array.from({ length: 365 }, (_, i) => hazardsOn(seed, miami, START + i)).flat();
    expect(year('a')).toEqual(year('a'));
    expect(year('a')).not.toEqual(year('b'));
  });

  it('hold over many simulated years', () => {
    const region = regionById('dallas') as RegionSpec;
    const years = 60;
    const counts = Object.fromEntries(KINDS.map((k) => [k, 0]));
    for (let d = 0; d < years * 365; d++)
      for (const h of hazardsOn('rates', region, START + d)) counts[h.kind]++;
    for (const kind of KINDS) {
      let expected = 0;
      for (let d = 0; d < 365; d++) expected += dailyRate(region, kind, (START + d) * DAY);
      expected *= years;
      expect(Math.abs(counts[kind] - expected), kind).toBeLessThan(4 * Math.sqrt(expected) + 4);
    }
  });

  it('keep hurricanes at the coast and in season', () => {
    const over = (region: RegionSpec, days: number, every = 1): Pick<Hazard, 'kind' | 'startsAt'>[] =>
      Array.from({ length: days / every }, (_, i) => hazardsOn('season', region, START + i * every))
        .flat()
        .filter((h) => h.kind === 'hurricane');
    const [coast, inland] = [true, false].map((exposed) =>
      allRegions().filter((region) => !!region.risk.hurricane === exposed)
    );
    const hurricanes = coast.slice(0, 4).flatMap((region) => over(region, 6 * 365));
    expect(hurricanes.length).toBeGreaterThan(0);
    for (const region of inland) {
      expect(dailyRate(region, 'hurricane', (START + 250) * DAY)).toBe(0);
      expect(over(region, 365, 7)).toEqual([]);
    }
    const inSeason = hurricanes.filter((h) =>
      [5, 6, 7, 8, 9, 10].includes(new Date(h.startsAt).getUTCMonth())
    );
    expect(inSeason.length / hurricanes.length).toBeGreaterThan(0.85);
  });
});

describe('impact', () => {
  const hazard = (severity: Hazard['severity']): Hazard => ({
    id: 'h',
    kind: 'grid_failure',
    title: '',
    detail: '',
    machineIds: [],
    severity,
    startsAt: 0,
    endsAt: 4 * HOUR,
    source: 'simulated'
  });
  const rate = (severity: Hazard['severity'], facility: typeof SECURE): number =>
    Array.from({ length: 2000 }, (_, i) => impactOf(hazard(severity), facility, rng(`i${i}`))).filter(Boolean)
      .length / 2000;

  it('grows with severity and shrinks with redundancy', () => {
    expect(rate('extreme', SECURE)).toBeGreaterThan(rate('minor', SECURE));
    expect(rate('severe', COMMUNITY)).toBeGreaterThan(rate('severe', SECURE) * 2);
  });

  it('compensates by the uptime that was missed', () => {
    expect(slaShare(10 * MINUTE)).toBe(0);
    expect(slaShare(HOUR)).toBe(0.1);
    expect(slaShare(20 * HOUR)).toBe(0.25);
    expect(slaShare(2 * DAY)).toBe(1);
  });
});

describe('a strike', () => {
  let checking = '';
  beforeEach(() => void ({ checking } = freshWorld()));

  it('takes the pod down, stops GPU billing, and brings it back without its processes', async () => {
    const pod = await rentPod(checking, 100_00);
    calm();
    clock.advance(20 * MINUTE);
    advance();
    compute.attach(pod.id, { workId: 'run', label: 'train.py', gpuUtil: 1, vramGb: 10 });
    const events: string[] = [];
    const off = bus.on('machine.status', ({ machine }) => void events.push(machine.status));
    const h = raiseHazard({
      kind: 'grid_failure',
      title: 'Power outage',
      detail: 'x',
      regionId: pod.regionId,
      machineIds: [],
      severity: 'severe',
      startsAt: clock.now(),
      endsAt: clock.now() + 2 * HOUR,
      source: 'simulated'
    });
    strike(h.id, [pod.id], {
      cause: 'power',
      status: 'offline',
      delayMs: 0,
      durationMs: 2 * HOUR,
      reason: 'Power lost',
      damaged: false
    });
    expect(machineById(pod.id)).toMatchObject({ status: 'offline', statusReason: 'Power lost', load: [] });
    expect(cloud.burnRateCents()).toBeLessThan(1);
    expect(compute.hazards({ machineId: pod.id, active: true })).toHaveLength(1);
    expect(compute.attach(pod.id, { workId: 'x', label: '', gpuUtil: 1, vramGb: 1 }).ok).toBe(false);
    clock.advance(3 * HOUR);
    advance();
    off();
    expect(events).toEqual(['offline', 'running']);
    expect(compute.uptimeMs(pod.id, clock.now() - 3 * HOUR, clock.now())).toBeCloseTo(HOUR, -3);
    expect(compute.hazards({ machineId: pod.id, active: true })).toHaveLength(0);
  });

  it('leaves the world equal whether a month passes at once or in steps', async () => {
    const run = async (steps: number): Promise<string[]> => {
      const world = freshWorld('same-seed');
      const pod = await rentPod(world.checking, 5000_00);
      const t0 = clock.now();
      const changes: string[] = [];
      const off = bus.on(
        'hazard.started',
        (h) => void changes.push(`${h.kind}@${Math.round((h.startsAt - t0) / MINUTE)}`)
      );
      for (let i = 0; i < steps; i++) {
        clock.advance((40 * DAY) / steps);
        advance();
      }
      off();
      expect(
        isUp(machineById(pod.id)?.status ?? 'stopped') || machineById(pod.id)?.status === 'offline'
      ).toBe(true);
      return changes.filter((c) => !c.startsWith('hardware') && !c.startsWith('maintenance'));
    };
    const day = Date.UTC(2027, 6, 1);
    vi.useFakeTimers({ now: day, toFake: ['Date'] });
    clock.resetOffset();
    const once = await run(1);
    clock.resetOffset();
    const often = await run(160);
    vi.useRealTimers();
    clock.resetOffset();
    // The pod's region depends on live scarcity at the same instant, so both runs draw the same region.
    expect(often).toEqual(once);
  });
});
