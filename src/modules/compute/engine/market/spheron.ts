import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { mustSku, skuById } from '../catalog';
import { SPHERON_AS_OF, SPHERON_OS, SPHERON_ROWS } from './spheron-list';
import type { CloudOffer, SoldOutGpu } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export interface SpheronListing {
  key: string;
  skuId: string;
  operator: string;
  gpuCount: number;
  spot: boolean;
  usd: number;
  vcpus: number;
  ramGb: number;
  storageGb: number;
  cluster: string;
  regionId: string;
  os: string[];
  canStop: boolean;
  minimumMinutes: number;
  /** Missing in the snapshot and in lists saved by earlier versions; see `facts`. */
  offerId?: string;
  gpuType?: string;
  gpuName?: string;
  popularity?: number;
  interconnect?: string;
  bareMetal?: boolean;
  startupScripts?: boolean;
  liveSpotPrice?: boolean;
  noStopReason?: string;
}

/** Spheron's GPU types that are in the catalogue. */
const GPU_TYPES: Record<string, string> = {
  A4000_PCIE: 'rtx-a4000',
  A5000_PCIE: 'rtx-a5000',
  A6000_PCIE: 'rtx-a6000',
  A6000_PCIE_HIGH_PERF: 'rtx-a6000',
  RTX6000ADA_PCIE: 'rtx-6000-ada',
  RTXPRO6000_PCIE: 'rtx-pro-6000',
  RTX3090_PCIE: 'rtx-3090',
  RTX4090_PCIE: 'rtx-4090',
  RTX5090_PCIE: 'rtx-5090',
  L4_PCIE: 'l4',
  L40S_PCIE: 'l40s',
  A40_PCIE: 'a40',
  A100_40G_SXM4: 'a100-sxm-40',
  A100_80G_PCIE: 'a100-pcie-80',
  A100_80G_SXM4: 'a100-sxm-80',
  H100_PCIE: 'h100-pcie',
  H100_NVL: 'h100-nvl',
  H100_SXM5: 'h100-sxm',
  H200_SXM5: 'h200-sxm',
  B200_SXM6: 'b200-sxm',
  B300_SXM6: 'b300-sxm',
  MI300X_OAM: 'mi300x'
};

const OPERATORS: Record<string, string> = {
  'spheron-ai': 'Spheron AI',
  'spheron-es': 'Spheron ES',
  'spheron-ms': 'Spheron MS',
  'spheron-am': 'Spheron AM',
  'data-crunch': 'Verda',
  'massed-compute': 'Massed Compute'
};

/** Whole servers are listed as a type of their own. */
const skuOf = (gpuType: string): string | undefined => GPU_TYPES[gpuType.replace(/_BAREMETAL$/, '')];

const NAMES: Record<string, string> = {
  A4000_PCIE: 'A4000 PCIe',
  A5000_PCIE: 'A5000 PCIe',
  A6000_PCIE: 'A6000 PCIe',
  A6000_PCIE_HIGH_PERF: 'A6000 PCIe High Perf',
  RTX6000ADA_PCIE: 'RTX6000ADA PCIe',
  RTXPRO6000_PCIE: 'RTXPRO6000 PCIe',
  RTX3090_PCIE: 'RTX3090 PCIe',
  RTX4090_PCIE: 'RTX4090 PCIe',
  RTX5090_PCIE: 'RTX5090 PCIe',
  L4_PCIE: 'L4 PCIe',
  L40S_PCIE: 'L40S PCIe',
  A40_PCIE: 'A40 PCIe',
  A100_40G_SXM4: 'A100 40G SXM4',
  A100_80G_PCIE: 'A100 80G PCIe',
  A100_80G_SXM4: 'A100 80G SXM4',
  H100_PCIE: 'H100 PCIe',
  H100_NVL: 'H100 NVL',
  H100_SXM5: 'H100 SXM5',
  H200_SXM5: 'H200 SXM5',
  B200_SXM6: 'B200 SXM6',
  B300_SXM6: 'B300 SXM6',
  MI300X_OAM: 'MI300X OAM'
};

export const operatorName = (operator: string): string => OPERATORS[operator] ?? operator;

/** Which known region a cluster name belongs to. Order matters: cities before countries, countries before compass points. */
const PLACES: [pattern: RegExp, regionId: string][] = [
  [/finland|eu north/i, 'helsinki'],
  [/norway|oslo/i, 'EUR-NO-1'],
  [/mon1|montreal|canada-1|ca-east/i, 'montreal'],
  [/calgary/i, 'calgary'],
  [/chennai/i, 'chennai'],
  [/noida/i, 'AP-IN-2'],
  [/new-?york|newjersey|us north/i, 'new-jersey'],
  [/culpeper/i, 'culpeper'],
  [/dulles|ashburn/i, 'ashburn'],
  [/newcastle/i, 'US-PA-1'],
  [/atlanta|us-southeast/i, 'atlanta'],
  [/miami/i, 'miami'],
  [/chicago/i, 'chicago'],
  [/michigan/i, 'detroit'],
  [/omaha/i, 'US-NE-1'],
  [/dallas/i, 'dallas'],
  [/austin/i, 'austin'],
  [/houston|^us-1$/i, 'houston'],
  [/phoenix|us-southwest/i, 'phoenix'],
  [/los-?angeles/i, 'los-angeles'],
  [/san-?jose|us-west/i, 'santa-clara'],
  [/us-central/i, 'des-moines'],
  [/us central/i, 'US-KS-2'],
  [/us-east/i, 'ashburn'],
  [/paris|eu west|eu-west/i, 'paris'],
  [/eu south/i, 'lisbon'],
  [/warsaw/i, 'warsaw'],
  [/uk/i, 'london'],
  [/me west/i, 'tel-aviv'],
  [/af south/i, 'cape-town'],
  [/japan|jp-/i, 'tokyo'],
  [/amsterdam|netherlands/i, 'amsterdam'],
  [/frankfurt|germany/i, 'frankfurt'],
  [/stockholm|sweden/i, 'stockholm'],
  [/iceland/i, 'reykjavik'],
  [/singapore/i, 'singapore'],
  [/sydney|australia/i, 'sydney']
];
export const regionOfCluster = (cluster: string): string | undefined =>
  PLACES.find(([pattern]) => pattern.test(cluster))?.[1];

const SNAPSHOT: SpheronListing[] = SPHERON_ROWS.flatMap(
  ([skuId, operator, gpuCount, spot, usd, vcpus, ramGb, storageGb, cluster, os, canStop, minimumMinutes]) => {
    const regionId = regionOfCluster(cluster);
    return regionId
      ? [
          {
            key: hash(`${operator}:${skuId}:${gpuCount}:${spot}:${cluster}`).toString(36),
            skuId,
            operator,
            gpuCount,
            spot: !!spot,
            usd,
            vcpus,
            ramGb,
            storageGb,
            cluster,
            regionId,
            os: SPHERON_OS[os],
            canStop: !!canStop,
            minimumMinutes
          }
        ]
      : [];
  }
);

/** The last list Spheron's public API gave, so being offline shows real prices and their date. */
const cache = createSlice('compute_spheron', () => ({
  at: SPHERON_AS_OF,
  triedAt: 0 as Ms,
  live: false,
  list: SNAPSHOT,
  soldOut: [] as SoldOutGpu[]
}));

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const amount = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export function readOffers(body: string): SpheronListing[] {
  let groups: Record<string, unknown>[];
  try {
    const parsed = JSON.parse(body) as { data?: unknown };
    groups = Array.isArray(parsed.data) ? (parsed.data as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
  const best = new Map<string, SpheronListing>();
  for (const group of groups) {
    const gpuType = text(group.gpuType);
    const skuId = skuOf(gpuType);
    if (!skuId || !Array.isArray(group.offers)) continue;
    for (const o of group.offers as Record<string, unknown>[]) {
      const gpuCount = amount(o.gpuCount);
      const usd = amount(o.price);
      const cluster = text((o.clusters as unknown[] | undefined)?.[0])
        .split(':')
        .pop()
        ?.slice(0, 40);
      const regionId = cluster && regionOfCluster(cluster);
      const os = Array.isArray(o.os_options) ? o.os_options.map(text).filter(Boolean).slice(0, 24) : [];
      if (!cluster || !regionId || !os.length || !o.available || o.maintenance) continue;
      if (![1, 2, 4, 8].includes(gpuCount) || !(usd > 0 && usd < 2000)) continue;
      const operator = text(o.provider).slice(0, 40);
      const spot = o.instanceType === 'SPOT';
      const extras = (o.extras ?? {}) as Record<string, unknown>;
      const bareMetal = extras.deployment_type === 'baremetal' || /_BAREMETAL$/.test(gpuType);
      const key = hash(
        `${operator}:${skuId}:${gpuCount}:${spot ? 1 : 0}:${cluster}${bareMetal ? ':bare' : ''}`
      ).toString(36);
      if ((best.get(key)?.usd ?? Infinity) <= usd) continue;
      best.set(key, {
        key,
        offerId: text(o.offerId).slice(0, 120),
        gpuType,
        gpuName: text(group.displayName).slice(0, 40),
        popularity: amount(group.popularity) || undefined,
        interconnect: text(o.interconnectType).slice(0, 20).replace('PCIE', 'PCIe'),
        bareMetal,
        startupScripts: o.supportsCloudInit === true,
        liveSpotPrice: spot && extras.live_spot_price === true,
        noStopReason: text(o.pauseUnsupportedReason).slice(0, 300) || undefined,
        skuId,
        operator,
        gpuCount,
        spot,
        usd,
        vcpus: Math.max(1, Math.round(amount(o.vcpus))),
        ramGb: Math.max(1, Math.round(amount(o.memory))),
        storageGb: Math.max(20, Math.round(amount(o.storage))),
        cluster,
        regionId,
        os,
        canStop: !o.pauseUnsupportedReason,
        minimumMinutes: amount(o.minimumRuntimeMinutes) || 20
      });
    }
  }
  return [...best.values()].slice(0, 600);
}

function readSoldOut(body: string): SoldOutGpu[] {
  const { soldOut } = JSON.parse(body) as { soldOut?: unknown };
  if (!Array.isArray(soldOut)) return [];
  return (soldOut as Record<string, unknown>[])
    .map((gpu) => ({
      gpuType: text(gpu.gpuType).slice(0, 60),
      gpuName: text(gpu.displayName).slice(0, 40),
      vramGb: amount(gpu.gpuMemory),
      gpuCounts: Array.isArray(gpu.gpuCounts) ? gpu.gpuCounts.map(amount).filter(Boolean).slice(0, 8) : []
    }))
    .filter((gpu) => skuOf(gpu.gpuType) && gpu.gpuName)
    .slice(0, 60);
}

const URL = 'https://app.spheron.ai/api/gpu-offers?page=1&limit=100&computeType=vm&includeSoldOut=true';
let loading: Promise<void> | undefined;

export async function refreshSpheron(): Promise<void> {
  const now = clock.now();
  const { at, live, triedAt } = cache.get();
  if ((live && now - at < 10 * MINUTE) || now - triedAt < MINUTE) return loading;
  cache.set((s) => void (s.triedAt = now));
  loading = mirror
    .raw(URL)
    .then((answer) => {
      const list = answer?.status === 200 ? readOffers(answer.body) : [];
      if (answer && list.length)
        cache.set((s) => ({ ...s, at: clock.now(), live: true, list, soldOut: readSoldOut(answer.body) }));
    })
    .catch(() => undefined);
  return loading;
}

export const spheronMarket = (): { at: Ms; live: boolean; soldOut: SoldOutGpu[] } => {
  const { at, live, soldOut } = cache.get();
  return { at, live: live && clock.now() - at < 2 * HOUR, soldOut };
};

const typeOf = (skuId: string): string =>
  Object.entries(GPU_TYPES).find(([, sku]) => sku === skuId)?.[0] ?? skuId;

/** What the list says about a machine beyond its size, or what holds for every machine of that operator. */
function facts(item: SpheronListing) {
  const gpuType = item.gpuType || typeOf(item.skuId);
  const operator = operatorName(item.operator);
  return {
    offerId: item.offerId || `${gpuType}-${item.operator}-${item.gpuCount}-${item.key}`,
    gpuType,
    gpuName: item.gpuName || NAMES[gpuType] || mustSku(item.skuId).name,
    popularity: item.popularity,
    interconnect:
      item.interconnect ?? (/_(PCIE|SXM\d|NVL|OAM)/.exec(gpuType)?.[1] ?? '').replace('PCIE', 'PCIe'),
    bareMetal: !!item.bareMetal,
    startupScripts:
      item.startupScripts ??
      (item.operator !== 'massed-compute' &&
        !(item.operator === 'spheron-ai' && /^[a-z]/.test(item.cluster))),
    liveSpotPrice: item.liveSpotPrice ?? (item.spot && item.operator === 'spheron-es'),
    noStopReason: item.canStop
      ? undefined
      : item.noStopReason ||
        `${operator} does not support stopping an instance. It keeps billing at the full hourly rate until you destroy it.`
  };
}

/** Moves with demand while nobody has the real list at hand: a slow drift, a small jitter, and now and then a rush. */
function demandAt(key: string, at: Ms): number {
  const level = (step: Ms, size: number): number => {
    const slot = Math.floor(at / step);
    const value = (n: number): number => rng(`spot:${key}:${step}:${n}`).float(-size, size);
    return value(slot) + (value(slot + 1) - value(slot)) * (at / step - slot);
  };
  const rush = rng(`rush:${key}:${Math.floor(at / (4 * HOUR))}`);
  return 1 + level(6 * HOUR, 0.1) + level(15 * MINUTE, 0.02) + (rush.chance(0.1) ? rush.float(0.2, 0.7) : 0);
}

/** The price per hour of a live spot machine: what the real list says while it is fresh. */
export function liveSpotCents(offerId: string, rentedAtCents: number, at: Ms): number {
  const key = offerId.split(':').pop() ?? '';
  const { at: listedAt, live, list } = cache.get();
  const listed = list.find((entry) => entry.key === key);
  const base = listed ? listed.usd * 100 : rentedAtCents;
  const fresh = live && listed && at - listedAt < 2 * HOUR && at >= listedAt - MINUTE;
  return Math.round(base * (fresh ? 1 : demandAt(key, at)) * 100) / 100;
}

function toOffer(item: SpheronListing): CloudOffer {
  const { at, live } = cache.get();
  const now = clock.now();
  const current = live && now - at < 2 * HOUR;
  // What was on the last list may be gone by now; it changes by the hour, not by the click.
  const available = current || hash(`${item.key}:${Math.floor(now / HOUR)}`) % 5 > 0 ? 1 : 0;
  return {
    id: `spheron:${item.skuId}:${item.spot ? 'spot' : 'secure'}:${item.gpuCount}:${item.regionId}:${item.key}`,
    provider: 'spheron',
    skuId: item.skuId,
    gpuCount: item.gpuCount,
    regionId: item.regionId,
    tier: item.spot ? 'spot' : 'secure',
    hourlyCents: Math.round(item.usd * 10_000) / 100,
    vcpus: item.vcpus,
    ramGb: item.ramGb,
    available,
    reliability: 0.998,
    live: current,
    priceAsOf: current ? undefined : at,
    maxGpuCount: Math.min(8, mustSku(item.skuId).maxPerHost),
    vm: {
      operator: item.operator,
      operatorName: operatorName(item.operator),
      cluster: item.cluster,
      storageGb: item.storageGb,
      osOptions: item.os,
      canStop: item.canStop,
      canRestart:
        item.operator !== 'data-crunch' &&
        item.operator !== 'spheron-es' &&
        !(item.operator === 'spheron-ms' && item.bareMetal) &&
        !/noida|chennai/i.test(item.cluster),
      minimumMinutes: item.minimumMinutes,
      ...facts(item)
    }
  };
}

export const spheronOffers = (): CloudOffer[] =>
  cache
    .get()
    .list.filter((item) => skuById(item.skuId))
    .map(toOffer);
export const spheronOffer = (key: string): CloudOffer | null => {
  const item = cache.get().list.find((entry) => entry.key === key);
  return item ? toOffer(item) : null;
};

/** 'Ubuntu Server 22.04 LTS R570 CUDA 12.8' → 'ubuntu-22.04-cuda-12.8', in the style of image names. */
export function imageOfOs(os: string): string {
  const distro = /alma/i.test(os) ? 'almalinux' : /debian/i.test(os) ? 'debian' : 'ubuntu';
  const version = /(\d\d\.\d\d)/.exec(os)?.[1] ?? /(?:linux|debian)\s*(\d+)/i.exec(os)?.[1] ?? '24.04';
  const cuda = /cuda\s?(\d\d(?:\.\d)?)/i.exec(os)?.[1];
  return `${distro}-${version}${cuda ? `-cuda-${cuda}` : ''}${/docker/i.test(os) ? '-docker' : ''}`;
}

/** The login differs by operator, as Spheron's own documentation warns. */
export function loginOf(operator: string, os: string): string {
  if (operator === 'data-crunch') return 'root';
  if (operator === 'spheron-ms') return 'shadeform';
  if (operator === 'massed-compute') return 'Ubuntu';
  return /alma/i.test(os) ? 'almalinux' : /debian/i.test(os) ? 'debian' : 'ubuntu';
}

/** Disk and address of a stopped machine, USD per hour. */
export const stoppedUsd = (storageGb: number): number => (storageGb * 0.0517) / 730 + 0.005;
