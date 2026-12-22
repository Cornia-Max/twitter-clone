import { clock, DAY, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { mirror } from '@/mirror';
import { mustSku } from '../catalog';
import { FIXED_REGIONS } from '../regions';
import { PRICES_AS_OF, VAST_MARKET } from './prices';
import type { CloudOffer, HostMachine } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';
import type { Rng } from '@/kernel/rng';

/** Sizes on offer; odd ones are left out. */
const COUNTS = [1, 2, 4, 8];

interface VastHost {
  id: string;
  skuId: string;
  gpuCount: number;
  regionId: string;
  usdPerGpu: number;
  bidPerGpu: number;
  vcpus: number;
  ramGb: number;
  reliability: number;
  verified: boolean;
  down: number;
  up: number;
  until: Ms;
  machine: HostMachine;
}
const liveHosts = new Map<string, { at: Ms; hosts: VastHost[] }>();

const VAST_NAMES: Record<string, string> = {
  'rtx-3090': 'RTX 3090',
  'rtx-4090': 'RTX 4090',
  'rtx-5090': 'RTX 5090',
  'rtx-a6000': 'RTX A6000',
  'rtx-a5000': 'RTX A5000',
  'rtx-a4000': 'RTX A4000',
  'rtx-6000-ada': 'RTX 6000Ada',
  'rtx-pro-6000': 'RTX PRO 6000 S',
  l40s: 'L40S',
  l4: 'L4',
  a40: 'A40',
  'a100-sxm-80': 'A100 SXM4',
  'a100-pcie-80': 'A100 PCIE',
  'h100-sxm': 'H100 SXM',
  'h100-pcie': 'H100 PCIE',
  'h200-sxm': 'H200',
  'b200-sxm': 'B200',
  'v100-sxm2': 'Tesla V100',
  t4: 'Tesla T4'
};

/** Which known region stands for a host's "geolocation" ('Texas, US', 'Spain, ES'); hosts elsewhere are left out. */
function regionOf(geolocation: string, seed: string): string | undefined {
  const [place, code] = geolocation.split(',').map((part) => part.trim());
  const inCountry = FIXED_REGIONS.filter(
    (r) => r.countryCode === (code || place) && r.kind !== 'hyperscale' && r.kind !== 'partner'
  );
  if (code === 'US') {
    const state = US_STATES[place];
    return (
      inCountry.find((r) => state && r.city.endsWith(`, ${state}`))?.id ??
      (state ? undefined : rng(seed).pick(inCountry).id)
    );
  }
  return inCountry[0]?.id;
}
const US_STATES: Record<string, string> = {
  California: 'CA',
  Texas: 'TX',
  Virginia: 'VA',
  Georgia: 'GA',
  Illinois: 'IL',
  Washington: 'WA',
  Oregon: 'OR',
  Colorado: 'CO',
  Florida: 'FL',
  Nevada: 'NV',
  Arizona: 'AZ',
  Iowa: 'IA',
  Nebraska: 'NE',
  Kansas: 'KS',
  Missouri: 'MO',
  Maryland: 'MD',
  Pennsylvania: 'PA',
  'North Carolina': 'NC',
  'New Jersey': 'NJ'
};

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

const text = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, 60) : '');

/** The hardware as the host's own record states it. */
const machineOf = (o: Record<string, unknown>): HostMachine => ({
  id: String(num(o.machine_id)),
  hostId: String(num(o.host_id)),
  datacenter: num(o.hosting_type) === 1,
  place: text(o.geolocation),
  board: text(o.mobo_name),
  pcie: { generation: num(o.pci_gen), lanes: num(o.gpu_lanes), gbs: num(o.pcie_bw) },
  cpu: text(o.cpu_name),
  cpuGhz: num(o.cpu_ghz),
  cpuThreads: num(o.cpu_cores),
  ramGb: Math.round(num(o.cpu_ram) / 1024 / (num(o.gpu_frac) || 1)),
  disk: { name: text(o.disk_name), mbs: Math.round(num(o.disk_bw)), freeGb: num(o.disk_space) },
  ports: num(o.direct_port_count),
  tflops: num(o.total_flops) || undefined,
  dlperf: num(o.dlperf) || undefined,
  gpuBandwidth: num(o.gpu_mem_bw) || undefined,
  driver: text(o.driver_version),
  cuda: num(o.cuda_max_good).toFixed(1),
  ubuntu: text(o.os_version),
  staticIp: o.static_ip === true
});

/** The marketplace's own public listing, when the mirror can reach it. */
export async function fetchHosts(skuId: string): Promise<VastHost[]> {
  const now = clock.now();
  const cached = liveHosts.get(skuId);
  if (cached && now - cached.at < 10 * MINUTE) return cached.hosts;
  const name = VAST_NAMES[skuId];
  if (!name) return [];
  const query = JSON.stringify({ gpu_name: { eq: name }, rentable: { eq: true }, limit: 64 });
  const response = await mirror
    .raw(`https://console.vast.ai/api/v0/bundles/?q=${encodeURIComponent(query)}`)
    .catch(() => null);
  let hosts: VastHost[] = [];
  try {
    const parsed = JSON.parse(response?.body ?? '{}') as { offers?: Record<string, unknown>[] };
    hosts = (parsed.offers ?? []).flatMap((o): VastHost[] => {
      const gpus = num(o.num_gpus);
      const regionId = regionOf(String(o.geolocation ?? ''), String(o.host_id));
      const usd = num(o.dph_total) / gpus;
      if (!regionId || !COUNTS.includes(gpus) || !(usd > 0)) return [];
      return [
        {
          id: String(num(o.id)),
          skuId,
          gpuCount: gpus,
          regionId,
          usdPerGpu: usd,
          bidPerGpu: num(o.min_bid) / gpus || usd * 0.75,
          vcpus: Math.max(1, Math.round(num(o.cpu_cores_effective))),
          ramGb: Math.max(4, Math.round(num(o.cpu_ram) / 1024)),
          reliability: clamp(num(o.reliability), 0.3, 0.9999),
          verified: o.verification === 'verified',
          down: Math.round(num(o.inet_down)),
          up: Math.round(num(o.inet_up)),
          until: now + (num(o.duration) * 1000 || 30 * DAY),
          machine: machineOf(o)
        }
      ];
    });
  } catch {
    hosts = [];
  }
  liveHosts.set(skuId, { at: now, hosts });
  return hosts;
}

/** Machines seen in the listing on 22 December 2026: board, processor, threads, PCIe generation, disk and its speed. */
const TYPICAL: [string, string, number, number, number, string, number][] = [
  ['TURIND8UD-2T', 'AMD EPYC 9355 32-Core Processor', 4.4, 64, 5, 'Micron_7450_MTFDKCC3T2TFS', 5686],
  ['SB27B24796', 'AMD EPYC 9554 64-Core Processor', 3.7, 256, 5, 'M.2 NVMe 2-Bay RAID Kit', 1677],
  ['BS56M2C20SA', 'XEON® GOLD 6530', 4, 128, 5, 'SSSTC', 1403],
  ['BS55M2C1SA', 'Xeon® Gold 6330', 3.1, 112, 4, 'INTEL SSDPF2KX038T1S', 4789],
  ['X10DAI', 'Xeon® E5-2682 v4', 3, 64, 3, 'nvme', 2551]
];
function typicalMachine(r: Rng): HostMachine {
  const [board, cpu, cpuGhz, cpuThreads, generation, disk, mbs] = r.pick(TYPICAL);
  const release = r.pick([
    ['595.99.02', '13.2'],
    ['610.57.04', '13.3'],
    ['615.71.09', '13.4']
  ]);
  return {
    id: String(r.int(15_000, 156_900)),
    hostId: String(r.int(40_000, 707_000)),
    datacenter: r.chance(0.2),
    place: '',
    board,
    pcie: { generation, lanes: 16, gbs: [11.4, 24.1, 52.8][generation - 3] },
    cpu,
    cpuGhz,
    cpuThreads,
    ramGb: cpuThreads * 4,
    disk: { name: disk, mbs, freeGb: r.int(60, 1700) },
    ports: r.int(12, 256),
    driver: release[0],
    cuda: release[1],
    ubuntu: r.pick(['22.04', '24.04']),
    staticIp: r.chance(0.7)
  };
}

/** Offline stand-in: hosts drawn from the last known price distribution, stable for a day. */
function typicalHosts(skuId: string, at: Ms): VastHost[] {
  const market = VAST_MARKET[skuId];
  if (!market) return [];
  const sku = mustSku(skuId);
  const today = Math.floor(at / DAY);
  const places = FIXED_REGIONS.filter((r) => r.kind === 'metro');
  return Array.from({ length: 9 }, (_, i): VastHost => {
    const r = rng(`vast:${skuId}:${i}:${Math.floor((today + i) / 6)}`);
    const quality = r.next();
    const usd =
      quality < 0.5
        ? market.low + (market.median - market.low) * quality * 2
        : market.median + (market.high - market.median) * (quality - 0.5) * 2;
    const gpuCount = r.weighted([
      { item: 1, weight: 5 },
      { item: 2, weight: 3 },
      { item: 4, weight: 3 },
      { item: 8, weight: 2 }
    ]);
    return {
      id: String(r.int(18_000_000, 66_999_999)),
      skuId,
      gpuCount,
      regionId: r.pick(places).id,
      usdPerGpu: usd,
      bidPerGpu: Math.min(usd * 0.9, market.bid),
      vcpus: r.pick([8, 12, 16, 24, 32]) * Math.max(1, gpuCount / 2),
      ramGb: r.pick([32, 48, 64, 96]) * Math.max(1, gpuCount / 2) + (sku.vramGb > 40 ? 64 : 0),
      reliability: clamp(1 - r.pareto(0.0015, 0.9), 0.62, 0.9995),
      verified: r.chance(0.6),
      down: Math.round(r.pareto(180, 1)) % 9000,
      up: Math.round(r.pareto(90, 1)) % 8000,
      until: (today + r.int(3, 60)) * DAY,
      machine: typicalMachine(r)
    };
  });
}

/** The hosts of one model: the real listing when it is known, typical ones otherwise. */
export function vastHosts(skuId: string, at: Ms): { hosts: VastHost[]; live: boolean } {
  const real = liveHosts.get(skuId)?.hosts ?? [];
  return real.length ? { hosts: real, live: true } : { hosts: typicalHosts(skuId, at), live: false };
}

export function hostById(skuId: string, id: string, at: Ms): { host?: VastHost; live: boolean } {
  const real = liveHosts.get(skuId)?.hosts.find((h) => h.id === id);
  return { host: real ?? typicalHosts(skuId, at).find((h) => h.id === id), live: !!real };
}

export const vastOffer = (host: VastHost, tier: 'community' | 'spot', live: boolean): CloudOffer => ({
  id: `vast:${host.skuId}:${tier}:${host.gpuCount}:${host.regionId}:${host.id}`,
  provider: 'vast',
  skuId: host.skuId,
  gpuCount: host.gpuCount,
  regionId: host.regionId,
  tier,
  hourlyCents: Math.max(
    1,
    Math.round((tier === 'spot' ? host.bidPerGpu : host.usdPerGpu) * host.gpuCount * 100)
  ),
  vcpus: host.vcpus,
  ramGb: host.ramGb,
  available: 1,
  reliability: host.reliability,
  live,
  priceAsOf: live ? undefined : PRICES_AS_OF,
  stock: 'Low',
  maxGpuCount: host.gpuCount,
  host: {
    id: host.id,
    verified: host.verified,
    inetDownMbps: host.down,
    inetUpMbps: host.up,
    listedUntil: host.until,
    machine: host.machine
  }
});
