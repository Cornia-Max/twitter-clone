import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { cardsOf, formatEnv, parseEnv, portsProblem } from './runpod/catalogue';
import { podBody } from './runpod/pod-body';
import { spendByResource, spendSeries, toCsv } from './shared/spend';
import { percentText, uptimeDays } from './shared/uptime';
import {
  availability,
  billColumns,
  concerns,
  dollars,
  economicsOf,
  frameOf,
  freeHostname,
  project,
  racksOf
} from './dcim/logic';
import { NO_FILTER, searchOffers, stayText } from './vast/market';
import type { CloudOffer, Hazard, HostMachine, OwnedNode, SiteBill, UsageRecord } from '@/contracts/compute';

const NOON = new Date(2026, 11, 15, 12).getTime();

const offer = (patch: Partial<CloudOffer>): CloudOffer => ({
  id: 'o',
  provider: 'runpod',
  skuId: 'rtx-4090',
  gpuCount: 1,
  regionId: 'dallas',
  tier: 'secure',
  hourlyCents: 69,
  vcpus: 8,
  ramGb: 32,
  available: 1,
  reliability: 0.99,
  live: true,
  stock: 'High',
  ...patch
});

describe('Runpod deploy page', () => {
  const all = { cloud: 'secure' as const, minVramGb: 0, vendor: '', query: '', hideSoldOut: false };

  it('makes one card per GPU with the price of a single one', () => {
    const cards = cardsOf(
      [
        offer({ gpuCount: 2, hourlyCents: 138 }),
        offer({}),
        offer({ tier: 'spot', hourlyCents: 40 }),
        offer({ tier: 'community', hourlyCents: 34 })
      ],
      all
    );
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ fromCents: 69, spotCents: 40, maxGpuCount: 2, stock: 'High' });
  });

  it('filters by memory, name and stock', () => {
    const offers = [offer({}), offer({ skuId: 'h100-sxm', hourlyCents: 299, stock: 'None' })];
    expect(cardsOf(offers, { ...all, minVramGb: 48 }).map((c) => c.skuId)).toEqual(['h100-sxm']);
    expect(cardsOf(offers, { ...all, query: ' 4090 ' }).map((c) => c.skuId)).toEqual(['rtx-4090']);
    expect(cardsOf(offers, { ...all, hideSoldOut: true }).map((c) => c.skuId)).toEqual(['rtx-4090']);
  });

  it('sorts by memory first, and the other way round on request', () => {
    const offers = [offer({}), offer({ skuId: 'mi300x' }), offer({ skuId: 'h100-sxm', hourlyCents: 299 })];
    const ids = (ascending: boolean): string[] => cardsOf(offers, { ...all, ascending }).map((c) => c.skuId);
    expect(ids(false)).toEqual(['mi300x', 'h100-sxm', 'rtx-4090']);
    expect(ids(true)).toEqual(['rtx-4090', 'h100-sxm', 'mi300x']);
  });

  it('reads environment files and names the line it cannot read', () => {
    expect(parseEnv('# c\nexport A=1\nB="x y"\n\n').env).toEqual({ A: '1', B: 'x y' });
    expect(parseEnv('A=1\n9X=2').bad).toBe('9X=2');
    expect(parseEnv(formatEnv({ A: 'b=c' })).env).toEqual({ A: 'b=c' });
  });

  it('checks ports', () => {
    expect(portsProblem('8888/http, 22/tcp')).toBeNull();
    expect(portsProblem('70000/http')).toContain('70000/http');
    expect(portsProblem('22')).toContain('22');
  });

  it('applies the SSH and Jupyter switches', () => {
    const body = {
      image: 'a/b:c',
      containerDiskGb: 20,
      volumeGb: 20,
      ports: '8888/http',
      env: '',
      startCommand: ''
    };
    const both = podBody(body, { ssh: true, jupyter: true });
    expect(both).toMatchObject({ ok: true, ports: '8888/http,22/tcp' });
    expect(both.ok && both.env.JUPYTER_PASSWORD).toHaveLength(20);
    expect(podBody(body, { ssh: false, jupyter: false })).toEqual({ ok: true, ports: '', env: {} });
    expect(podBody({ ...body, image: ' ' }, { ssh: true, jupyter: true }).ok).toBe(false);
  });
});

describe('spend', () => {
  const record = (patch: Partial<UsageRecord>): UsageRecord => ({
    at: NOON,
    resourceId: 'm1',
    resourceName: 'pod',
    kind: 'gpu',
    seconds: 3600,
    cents: 69,
    ...patch
  });

  it('fills empty buckets and leaves out kinds that cost nothing', () => {
    const series = spendSeries(
      [record({}), record({ at: NOON + 2 * HOUR, cents: 31 }), record({ kind: 'storage', cents: 0 })],
      { from: NOON, to: NOON + 3 * HOUR, bucket: 'hour' }
    );
    expect(series).toHaveLength(1);
    expect(series[0].points.map((p) => p.y)).toEqual([69, 0, 31]);
  });

  it('adds up per resource and kind', () => {
    const rows = spendByResource([record({}), record({}), record({ kind: 'storage', cents: 200 })]);
    expect(rows.map((r) => [r.kind, r.cents])).toEqual([
      ['storage', 200],
      ['gpu', 138]
    ]);
  });

  it('writes CSV that a spreadsheet does not execute', () => {
    expect(toCsv([['=1+1', 'a,b', -5]])).toBe('\'=1+1,"a,b",-5');
  });
});

describe('uptime', () => {
  it('counts overlapping outages once and ignores time before the start', () => {
    const { days, percent } = uptimeDays(
      [
        { from: NOON - 4 * HOUR, to: NOON - 2 * HOUR, impact: 'down' },
        { from: NOON - 3 * HOUR, to: NOON - 2 * HOUR, impact: 'down' },
        { from: NOON - HOUR, impact: 'degraded' }
      ],
      { since: NOON - 20 * HOUR, now: NOON, days: 3 }
    );
    expect(days.map((d) => d.state)).toEqual(['none', 'up', 'down']);
    expect(percent).toBeCloseTo(90);
  });
  it('never rounds an outage away', () => expect(percentText(99.9999)).toBe('99.99%'));
});

describe('Vast.ai search', () => {
  const BOX: HostMachine = {
    id: '150952',
    hostId: '647743',
    datacenter: false,
    place: 'California, US',
    board: 'BS55M2C1SA',
    pcie: { generation: 4, lanes: 16, gbs: 24.1 },
    cpu: 'Xeon® Gold 6330',
    cpuGhz: 3.1,
    cpuThreads: 112,
    ramGb: 504,
    disk: { name: 'INTEL SSDPF2KX038T1S', mbs: 4789, freeGb: 100 },
    ports: 62,
    driver: '595.104.02',
    cuda: '13.2',
    ubuntu: '22.04',
    staticIp: true
  };
  const vast = (id: string, patch: Partial<CloudOffer> = {}): CloudOffer =>
    offer({
      id,
      provider: 'vast',
      tier: 'community',
      host: {
        id,
        verified: true,
        inetDownMbps: 800,
        inetUpMbps: 500,
        listedUntil: NOON + 10 * DAY,
        machine: BOX
      },
      ...patch
    });

  it('applies the filters', () => {
    const offers = [
      vast('a'),
      vast('b', { gpuCount: 4, hourlyCents: 100 }),
      vast('c', { reliability: 0.7 }),
      vast('d', { tier: 'spot' })
    ];
    const ids = (patch: Partial<typeof NO_FILTER>): string[] =>
      searchOffers(offers, { ...NO_FILTER, sort: 'price', ...patch }, NOON).map((o) => o.id);
    expect(ids({})).toEqual(['a', 'b']);
    expect(ids({ gpus: 4 })).toEqual(['b']);
    expect(ids({ gpus: 9 })).toEqual([]);
    expect(ids({ minReliability: 0.6 })).toEqual(['a', 'c', 'b']);
    expect(ids({ minStayMs: 11 * DAY })).toEqual([]);
    expect(ids({ tier: 'spot' })).toEqual(['d']);
    expect(ids({ minCuda: '13.3' })).toEqual([]);
    expect(ids({ secureOnly: true })).toEqual([]);
    expect(searchOffers(offers, NO_FILTER, NOON, 101)).toEqual([]);
  });
  it('prints how long a host stays', () =>
    expect([5 * HOUR, DAY, 7 * DAY, 59 * DAY, 60 * DAY].map(stayText)).toEqual([
      '5 hours',
      '1 day',
      '7 days',
      '1 mon, 29d',
      '2 mon.'
    ]));
});

describe('DCIM', () => {
  const node = (patch: Partial<OwnedNode>): OwnedNode =>
    ({
      id: 'n',
      rack: 1,
      unit: 1,
      units: 8,
      watts: 9000,
      gpuCount: 8,
      costCents: 48_000_00,
      installedAt: NOON - DAY,
      rental: null,
      ...patch
    }) as OwnedNode;

  it('finds the free space of a rack', () => {
    const [first, second] = racksOf({ kind: 'colo', racks: 2 }, [
      node({}),
      node({ id: 'm', unit: 21, units: 4, watts: 4000 })
    ]);
    expect(first).toMatchObject({ usedUnits: 12, ratedWatts: 13_000, largestGap: 18, height: 42 });
    expect(first.nodes.map((n) => n.id)).toEqual(['m', 'n']);
    expect(second).toMatchObject({ usedUnits: 0, largestGap: 42 });
    expect(racksOf({ kind: 'home', racks: 1 }, [])[0].height).toBe(24);
  });

  it('frames the sites and stays on the map', () => {
    const [x, y, width, height] = frameOf([project(39, -77), project(33, -97)], 2);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(width / height).toBeCloseTo(2);
    for (const p of [project(39, -77), project(33, -97)]) {
      expect(p.x > x && p.x < x + width).toBe(true);
      expect(p.y > y && p.y < y + height).toBe(true);
    }
    expect(frameOf([], 2)).toEqual([0, 0, 1000, 500]);
  });

  it('does not blame a site for the trouble in another one', () => {
    const site = { id: 's1', regionId: 'ashburn' };
    const hazard = { regionId: 'ashburn' } as Hazard;
    expect(concerns(hazard, site)).toBe(true);
    expect(concerns({ ...hazard, datacenterId: 's2' }, site)).toBe(false);
  });

  it('adds up what a site costs and earns', () => {
    const rented = node({
      deadGpus: [3],
      rental: {
        pricePerGpuCents: 200,
        listedAt: 0,
        contract: { id: 'c', startedAt: 0, endsAt: 1, pricePerGpuCents: 200 },
        earnedCents: 0,
        reliability: 1
      }
    });
    const e = economicsOf(
      { monthlyCents: 100_000, kwhCents: 10, insurance: null, status: 'active' },
      [rented],
      10,
      0.25
    );
    expect(e.energyCents).toBe(73_000);
    expect(e.hardwareCents).toBe(100_000);
    expect(e.totalCents).toBe(273_000);
    expect(e.incomeHourlyCents).toBe(1050);
    expect(e.perGpuHourCents).toBeCloseTo(273_000 / (7 * 730));
  });

  it('weights availability by the time servers existed', () => {
    const half = (_: string, from: number, to: number): number => (to - from) / 2;
    const result = availability([node({})], half, NOON, 3);
    expect(result.days.map((d) => d.share)).toEqual([null, 0.5, 0.5]);
    expect(result.share).toBe(0.5);
    expect(availability([], half, NOON, 3).share).toBeNull();
  });

  it('groups invoice lines', () => {
    const bill = {
      at: NOON,
      lines: [
        { label: 'Electricity, 10 kWh', amountCents: 5 },
        { label: 'Colocation, 8 kW committed', amountCents: 7 }
      ]
    } as SiteBill;
    expect(billColumns([bill]).kinds).toEqual([
      { name: 'Electricity', cents: [5] },
      { name: 'Space and contracts', cents: [7] }
    ]);
  });

  it('proposes a hostname nobody has', () =>
    expect(freeHostname(['node-01', 'Install node-02 (8x H100 SXM)'])).toBe('node-03'));
  it('drops the cents of large amounts', () =>
    expect([dollars(99_950), dollars(1_293_750), dollars(-2_471_600)]).toEqual([
      '$999.50',
      '$12,938',
      '-$24,716'
    ]));
});
