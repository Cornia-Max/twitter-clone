import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { service } from '@/kernel/services';
import { mirror } from '@/mirror';
import type { CloudOffer, Machine, SoldOutGpu } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export type VmOffer = CloudOffer & { vm: NonNullable<CloudOffer['vm']> };
export interface GpuGroup {
  gpuType: string;
  name: string;
  skuId: string;
  vramGb: number;
  bareMetal: boolean;
  interconnect: string;
  popularity: number;
  /** Cheapest first. Only what can be deployed now. */
  offers: VmOffer[];
  /** Known but gone. */
  soldOut: VmOffer[];
}

export const isVm = (offer: CloudOffer): offer is VmOffer => !!offer.vm;

export async function loadOffers(): Promise<VmOffer[]> {
  return (await service('compute').offers({ provider: 'spheron', allRegions: true })).filter(isVm);
}

const kindOf = (offer: VmOffer): string =>
  offer.vm.bareMetal ? `${offer.vm.gpuType}:bare` : offer.vm.gpuType;

/** One card per GPU type, as in the catalogue. */
export function groupOffers(offers: VmOffer[]): GpuGroup[] {
  const groups = new Map<string, GpuGroup>();
  for (const offer of offers) {
    const key = kindOf(offer);
    const group = groups.get(key) ?? {
      gpuType: offer.vm.gpuType,
      name: offer.vm.gpuName,
      skuId: offer.skuId,
      vramGb: service('compute').sku(offer.skuId)?.vramGb ?? 0,
      bareMetal: offer.vm.bareMetal,
      interconnect: offer.vm.interconnect,
      popularity: offer.vm.popularity ?? 99,
      offers: [],
      soldOut: []
    };
    group[offer.available > 0 ? 'offers' : 'soldOut'].push(offer);
    groups.set(key, group);
  }
  for (const group of groups.values()) group.offers.sort((a, b) => a.hourlyCents - b.hourlyCents);
  return [...groups.values()].sort((a, b) => a.popularity - b.popularity);
}

/** GPUs that are listed but cannot be deployed: from the market's own list, and what vanished from a last-known one. */
export function soldOutGpus(groups: GpuGroup[], listed: SoldOutGpu[]): SoldOutGpu[] {
  const inStock = new Set(groups.filter((g) => g.offers.length).map((g) => g.gpuType));
  const gone = groups
    .filter((g) => !g.offers.length)
    .map((g) => ({
      gpuType: g.gpuType,
      gpuName: g.name,
      vramGb: g.vramGb,
      gpuCounts: [...new Set(g.soldOut.map((o) => o.gpuCount))].sort((a, b) => a - b)
    }));
  const all = new Map([...listed, ...gone].map((gpu) => [gpu.gpuType, gpu]));
  return [...all.values()].filter((gpu) => !inStock.has(gpu.gpuType));
}

/** 'CANADA-1' → 'Canada 1', 'dallas-usa-3' → 'Dallas 3', as the region chips write them. */
export function regionName(cluster: string): string {
  const known: Record<string, string> = { MON1: 'Montreal 1', OSL1: 'Oslo 1', 'US-1': 'US 1' };
  if (known[cluster]) return known[cluster];
  return cluster
    .replace(/-(usa|canada|poland|japan|france|norway|india|israel|singapore|australia|germany)(?=-|$)/i, '')
    .replace(/-/g, ' ')
    .replace(/newyork/i, 'new york')
    .replace(/losangeles/i, 'los angeles')
    .replace(/sanjose/i, 'san jose')
    .replace(/\S+/g, (word) =>
      /^(us|eu|uk|me|af|ca|jp)$/i.test(word)
        ? word.toUpperCase()
        : word[0].toUpperCase() + word.slice(1).toLowerCase()
    );
}

export interface PriceSeries {
  provider: string;
  gpuCount: number;
  region: string;
  spot: boolean;
  current: number;
  low: number;
  high: number;
  change: string;
  points: { at: Ms; usd: number }[];
}
const histories = new Map<string, { at: Ms; series: Promise<PriceSeries[] | null> }>();

export function readHistory(body: string): PriceSeries[] {
  const { data } = JSON.parse(body) as { data?: Record<string, unknown>[] };
  const number = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return (Array.isArray(data) ? data : []).map((row) => ({
    provider: String(row.provider ?? ''),
    gpuCount: number(row.gpuCount),
    region:
      String(row.region ?? '')
        .split(':')
        .pop() ?? '',
    spot: row.instanceType === 'SPOT',
    current: number(row.current),
    low: number(row.low),
    high: number(row.high),
    change: String(row.change ?? '').slice(0, 60),
    points: (Array.isArray(row.points) ? (row.points as Record<string, unknown>[]) : [])
      .map((p) => ({ at: Date.parse(String(p.time)), usd: number(p.price) }))
      .filter((p) => Number.isFinite(p.at) && p.usd > 0)
      .slice(-400)
  }));
}

/** Spheron's public record of listed prices over the last 30 days. Null when it cannot be reached. */
export function priceHistory(gpuType: string, days = 30): Promise<PriceSeries[] | null> {
  const key = `${gpuType}:${days}`;
  const known = histories.get(key);
  if (known && clock.now() - known.at < HOUR) return known.series;
  const url = `https://app.spheron.ai/api/gpu-offers/price-history?gpuType=${encodeURIComponent(gpuType)}&days=${days}`;
  const series = mirror
    .raw(url)
    .then((answer) => (answer?.status === 200 ? readHistory(answer.body) : null))
    .catch(() => null)
    .then((list) => {
      if (!list) histories.set(key, { at: clock.now() - HOUR + MINUTE, series });
      return list;
    });
  histories.set(key, { at: clock.now(), series });
  return series;
}

export const historyOf = (series: PriceSeries[], offer: VmOffer): PriceSeries | undefined =>
  series.find(
    (s) =>
      s.provider === offer.vm.operator &&
      s.gpuCount === offer.gpuCount &&
      s.spot === (offer.tier === 'spot') &&
      s.region === offer.vm.cluster
  );

const OPERATORS: Record<string, string> = {
  'spheron-ai': 'Spheron AI',
  'spheron-es': 'Spheron ES',
  'spheron-ms': 'Spheron MS',
  'spheron-am': 'Spheron AM',
  'data-crunch': 'Verda',
  'massed-compute': 'Massed Compute'
};
/** The provider's name as the console writes it. */
export const operatorOf = ({ vm }: Machine): string => OPERATORS[vm?.operator ?? ''] ?? vm?.operator ?? '';
