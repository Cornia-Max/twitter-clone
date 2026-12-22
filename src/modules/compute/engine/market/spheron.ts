import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { hash } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { mustSku, skuById } from '../catalog';
import { SPHERON_AS_OF, SPHERON_OS, SPHERON_ROWS } from './spheron-list';
import type { CloudOffer } from '@/contracts/compute';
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
const regionOfCluster = (cluster: string): string | undefined =>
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
  list: SNAPSHOT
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
    const skuId = GPU_TYPES[text(group.gpuType)];
    if (!skuId || !Array.isArray(group.offers)) continue;
    for (const o of group.offers as Record<string, unknown>[]) {
      const gpuCount = amount(o.gpuCount);
      const usd = amount(o.price);
      const cluster = text((o.clusters as unknown[] | undefined)?.[0])
        .split(':')
        .pop()
        ?.slice(0, 40);
      const regionId = cluster && regionOfCluster(cluster);
      const os = Array.isArray(o.os_options) ? o.os_options.map(text).filter(Boolean).slice(0, 8) : [];
      if (!cluster || !regionId || !os.length || !o.available || o.maintenance) continue;
      if (![1, 2, 4, 8].includes(gpuCount) || !(usd > 0 && usd < 2000)) continue;
      const operator = text(o.provider).slice(0, 40);
      const spot = o.instanceType === 'SPOT';
      const key = hash(`${operator}:${skuId}:${gpuCount}:${spot ? 1 : 0}:${cluster}`).toString(36);
      if ((best.get(key)?.usd ?? Infinity) <= usd) continue;
      best.set(key, {
        key,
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

const URL = 'https://app.spheron.ai/api/gpu-offers?page=1&limit=100&computeType=vm';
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
      if (list.length) cache.set((s) => ({ ...s, at: clock.now(), live: true, list }));
    })
    .catch(() => undefined);
  return loading;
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
      operatorName: OPERATORS[item.operator] ?? item.operator,
      cluster: item.cluster,
      storageGb: item.storageGb,
      osOptions: item.os,
      canStop: item.canStop,
      canRestart: item.operator !== 'data-crunch' && item.operator !== 'spheron-es',
      minimumMinutes: item.minimumMinutes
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
