import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, hash, rng } from '@/kernel/rng';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { mustSku, skuById, skuByName } from '../catalog';
import { FIXED_REGIONS, regionById } from '../regions';
import { hazardState } from '../state';
import { PRICES_AS_OF, RUNPOD_CARDS, SPOT_SHARE, VAST_MARKET } from './prices';
import { refreshSpheron, spheronOffer, spheronOffers } from './spheron';
import type { CloudOffer, CloudProvider } from '@/contracts/compute';
import type { GpuPriceItem } from '@/contracts/mirror';
import type { Ms } from '@/contracts/common';
import type { RunpodCard, StockLevel } from './prices';

/** The latest real price list. Kept across reloads, so being offline shows the last real price and its date. */
export const priceCache = createSlice('compute_prices', () => ({
  at: 0 as Ms,
  triedAt: 0 as Ms,
  bySku: {} as Record<string, { secureUsd?: number; communityUsd?: number; spotUsd?: number }>
}));

const FRESH = 30 * MINUTE;
let loading: Promise<void> | undefined;

export function ingestPrices(items: GpuPriceItem[], at: Ms): void {
  const bySku: Record<string, { secureUsd?: number; communityUsd?: number; spotUsd?: number }> = {};
  for (const item of items) {
    const sku = skuByName(item.name);
    // Several listings can map to one card (workstation and server editions): the first exact name wins.
    if (!sku || (bySku[sku.id] && sku.name !== item.name && sku.deviceName !== item.name)) continue;
    const price = (usd?: number): number | undefined => (usd && usd > 0 && usd < 200 ? usd : undefined);
    bySku[sku.id] = {
      secureUsd: price(item.secureUsd),
      communityUsd: price(item.communityUsd),
      spotUsd: price(item.spotUsd)
    };
  }
  if (Object.keys(bySku).length) priceCache.set(() => ({ at, triedAt: at, bySku }));
}

export async function refreshPrices(): Promise<void> {
  const now = clock.now();
  const { at, triedAt } = priceCache.get();
  if (now - at < FRESH || now - triedAt < 2 * MINUTE) return loading;
  priceCache.set((s) => void (s.triedAt = now));
  loading = mirror
    .gpuPrices()
    .then((items) => ingestPrices(items, clock.now()))
    .catch(() => undefined);
  return loading;
}
export const pricesAreLive = (): boolean => clock.now() - priceCache.get().at < 2 * HOUR;

/* --------------------------------------------------- availability ------------------------------------------------- */

const BASE: Record<StockLevel, number> = { High: 0.78, Medium: 0.52, Low: 0.27, None: 0 };

/** Smooth 0..1 noise that everyone sees the same way. */
export function smoothNoise(seed: string, at: Ms, period: Ms): number {
  const x = at / period;
  const i = Math.floor(x);
  const f = x - i;
  const value = (n: number): number => hash(`${seed}:${n}`) / 4294967296;
  const t = f * f * (3 - 2 * f);
  return value(i) * (1 - t) + value(i + 1) * t;
}

/** 0 sold out .. 1 plenty. Tightest while Europe and America both work, loosest on weekends. */
function supply(card: RunpodCard, regionId: string, tier: CloudOffer['tier'], at: Ms): number {
  const date = new Date(at);
  const hour = date.getUTCHours() + date.getUTCMinutes() / 60;
  const busy = Math.exp(-(((hour - 17) / 5) ** 2)) * ([0, 6].includes(date.getUTCDay()) ? 0.4 : 1);
  const rank = card.regions.indexOf(regionId);
  const noise = smoothNoise(`stock:${card.skuId}:${regionId}:${tier}`, at, 3 * HOUR) - 0.5;
  const drift = smoothNoise(`drift:${card.skuId}`, at, 9 * DAY) - 0.5;
  let level = BASE[card.stock] - Math.max(0, rank) * 0.045 - busy * 0.14 + noise * 0.34 + drift * 0.22;
  if (tier === 'community') level -= 0.06;
  if (tier === 'spot') level -= 0.1;
  const trouble = Object.values(hazardState.get().items).some(
    (h) =>
      h.regionId === regionId &&
      h.startsAt <= at &&
      (h.endsAt ?? Infinity) > at &&
      h.severity !== 'minor' &&
      h.machineIds.length > 0
  );
  return clamp(trouble ? level * 0.4 : level, 0, 1);
}
const stockOf = (level: number): StockLevel =>
  level > 0.62 ? 'High' : level > 0.4 ? 'Medium' : level > 0.12 ? 'Low' : 'None';

export const runpodCard = (skuId: string): RunpodCard | undefined =>
  RUNPOD_CARDS.find((c) => c.skuId === skuId);

/** How likely a stopped pod finds its GPUs taken by someone else when it wants to come back. */
export function scarcity(skuId: string, regionId: string, at: Ms): number {
  const card = runpodCard(skuId);
  return card ? 1 - supply(card, regionId, 'secure', at) : 0.4;
}

/* ------------------------------------------------------ RunPod ---------------------------------------------------- */

const COUNTS = [1, 2, 4, 8];

function runpodOffer(
  card: RunpodCard,
  tier: CloudOffer['tier'],
  gpuCount: number,
  regionId: string,
  at: Ms
): CloudOffer | null {
  const cache = priceCache.get();
  const live = pricesAreLive() && !!cache.bySku[card.skuId];
  const price = cache.at ? (cache.bySku[card.skuId] ?? card) : card;
  const max = tier === 'community' ? card.maxCommunity : card.maxSecure;
  const quoted = 'spotUsd' in price ? price.spotUsd : undefined;
  const usd =
    tier === 'secure'
      ? price.secureUsd
      : tier === 'community'
        ? price.communityUsd
        : (quoted ?? (price.secureUsd && price.secureUsd * SPOT_SHARE));
  if (!usd || gpuCount > max || !card.regions.includes(regionId)) return null;
  const level = supply(card, regionId, tier, at);
  const available = Math.floor((level * 14) / gpuCount ** 0.8);
  return {
    id: `runpod:${card.skuId}:${tier}:${gpuCount}:${regionId}`,
    provider: 'runpod',
    skuId: card.skuId,
    gpuCount,
    regionId,
    tier,
    hourlyCents: Math.round(usd * 100) * gpuCount,
    vcpus: card.vcpus * gpuCount,
    ramGb: card.ramGb * gpuCount,
    available,
    reliability: tier === 'community' ? 0.97 : 0.999,
    live: tier === 'spot' ? live && !!quoted : live,
    priceAsOf: live ? undefined : cache.at || PRICES_AS_OF,
    stock: available < 1 ? 'None' : stockOf(level),
    maxGpuCount: max
  };
}

/* ------------------------------------------------------- Vast ----------------------------------------------------- */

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

/** The marketplace's own public listing, when the mirror can reach it. */
async function fetchHosts(skuId: string): Promise<VastHost[]> {
  const now = clock.now();
  const cached = liveHosts.get(skuId);
  if (cached && now - cached.at < 10 * MINUTE) return cached.hosts;
  const name = VAST_NAMES[skuId];
  if (!name) return [];
  const query = JSON.stringify({ gpu_name: { eq: name }, rentable: { eq: true }, limit: 40 });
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
          until: num(o.end_date) * 1000 || now + 30 * DAY
        }
      ];
    });
  } catch {
    hosts = [];
  }
  liveHosts.set(skuId, { at: now, hosts });
  return hosts;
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
      until: (today + r.int(3, 60)) * DAY
    };
  });
}

const vastOffer = (host: VastHost, tier: 'community' | 'spot', live: boolean): CloudOffer => ({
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
    listedUntil: host.until
  }
});

/* ------------------------------------------------------ listing --------------------------------------------------- */

export interface OfferFilter {
  skuId?: string;
  provider?: string;
  minVramGb?: number;
  tier?: CloudOffer['tier'];
  gpuCount?: number;
  regionId?: string;
  allRegions?: boolean;
}

/** RunPod's list from what is known right now, without waiting for anything. */
export function runpodOffers(filter: OfferFilter = {}, at: Ms = clock.now()): CloudOffer[] {
  const out: CloudOffer[] = [];
  for (const card of RUNPOD_CARDS) {
    if (filter.skuId && card.skuId !== filter.skuId) continue;
    if (filter.minVramGb && mustSku(card.skuId).vramGb < filter.minVramGb) continue;
    const counts = filter.gpuCount ? [filter.gpuCount] : COUNTS;
    for (const tier of ['secure', 'community', 'spot'] as const)
      for (const count of counts) {
        if (filter.tier && filter.tier !== tier) continue;
        const list = card.regions
          .filter((id) => !filter.regionId || id === filter.regionId)
          .flatMap((id) => runpodOffer(card, tier, count, id, at) ?? []);
        if (filter.allRegions || filter.regionId) out.push(...list);
        else {
          const best = list.sort((a, b) => b.available - a.available)[0];
          if (best) out.push(best);
        }
      }
  }
  return out.sort(
    (a, b) => a.hourlyCents / a.gpuCount - b.hourlyCents / b.gpuCount || a.gpuCount - b.gpuCount
  );
}

export async function listOffers(filter: OfferFilter = {}): Promise<CloudOffer[]> {
  const asks = (provider: CloudProvider): boolean => !filter.provider || filter.provider === provider;
  await Promise.all([
    asks('runpod') && refreshPrices(),
    asks('vast') && filter.skuId && fetchHosts(filter.skuId),
    asks('spheron') && refreshSpheron()
  ]);
  return offersNow(filter);
}

/** What is known without asking anybody again. */
export function offersNow(filter: OfferFilter): CloudOffer[] {
  const out: CloudOffer[] = [];
  if (!filter.provider || filter.provider === 'runpod') out.push(...runpodOffers(filter));
  if (!filter.provider || filter.provider === 'vast') {
    const now = clock.now();
    const wanted = filter.skuId ? [filter.skuId] : Object.keys(VAST_MARKET);
    for (const skuId of wanted) {
      const sku = skuById(skuId);
      if (!sku || (filter.minVramGb && sku.vramGb < filter.minVramGb)) continue;
      const real = liveHosts.get(skuId)?.hosts ?? [];
      for (const host of real.length ? real : typicalHosts(skuId, now))
        for (const tier of ['community', 'spot'] as const) {
          if (filter.tier && filter.tier !== tier) continue;
          if (filter.gpuCount && host.gpuCount !== filter.gpuCount) continue;
          if (filter.regionId && host.regionId !== filter.regionId) continue;
          out.push(vastOffer(host, tier, real.length > 0));
        }
    }
  }
  if (!filter.provider || filter.provider === 'spheron')
    out.push(
      ...spheronOffers().filter(
        (o) =>
          (!filter.skuId || o.skuId === filter.skuId) &&
          (!filter.minVramGb || mustSku(o.skuId).vramGb >= filter.minVramGb) &&
          (!filter.tier || o.tier === filter.tier) &&
          (!filter.gpuCount || o.gpuCount === filter.gpuCount) &&
          (!filter.regionId || o.regionId === filter.regionId)
      )
    );
  return out.sort((a, b) => a.hourlyCents / a.gpuCount - b.hourlyCents / b.gpuCount);
}

/** The offer behind an id as it stands now, or nothing when it is gone. */
export function findOffer(offerId: string): CloudOffer | null {
  const [provider, skuId, tier, count, regionId, hostId] = offerId.split(':');
  const gpuCount = Number(count);
  if (!skuById(skuId) || !regionById(regionId) || !Number.isInteger(gpuCount) || gpuCount < 1) return null;
  if (provider === 'spheron') return spheronOffer(hostId);
  if (provider === 'runpod') {
    const card = runpodCard(skuId);
    return card ? runpodOffer(card, tier as CloudOffer['tier'], gpuCount, regionId, clock.now()) : null;
  }
  const real = liveHosts.get(skuId)?.hosts.find((h) => h.id === hostId);
  const host = real ?? typicalHosts(skuId, clock.now()).find((h) => h.id === hostId);
  return host && (tier === 'community' || tier === 'spot') ? vastOffer(host, tier, !!real) : null;
}
