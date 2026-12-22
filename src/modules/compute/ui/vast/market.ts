import { mustSku, regionById } from '../../engine';
import { countryName } from '../shared/labels';
import type { CloudOffer } from '@/contracts/compute';
import type { Ms } from '@/contracts/common';

export type OfferSort = 'auto' | 'price' | 'price-desc' | 'reliability' | 'vram' | 'tflops' | 'download';
export interface MarketFilter {
  /** Null: any. 9 stands for nine and more. */
  gpus: number | null;
  tier: 'community' | 'spot';
  skuId: string;
  country: string;
  sort: OfferSort;
  verifiedOnly: boolean;
  /** 0..1 */
  minReliability: number;
  /** The host has to stay listed at least this long. */
  minStayMs: Ms;
  maxHourlyCents: number | null;
  minVramGb: number;
  minDownMbps: number;
}
export const NO_FILTER: MarketFilter = {
  gpus: null,
  tier: 'community',
  skuId: '',
  country: '',
  sort: 'auto',
  verifiedOnly: false,
  minReliability: 0.9,
  minStayMs: 0,
  maxHourlyCents: null,
  minVramGb: 0,
  minDownMbps: 0
};

export const tflopsOf = (o: { skuId: string; gpuCount: number }): number =>
  mustSku(o.skuId).tflops * o.gpuCount;
const countryOf = (o: CloudOffer): string => regionById(o.regionId)?.countryCode ?? '';

/** What the marketplace calls its value score: compute per dollar, marked down for unreliable hosts. */
const score = (o: CloudOffer): number => (tflopsOf(o) / o.hourlyCents) * o.reliability ** 4;

const ORDER: Record<OfferSort, (a: CloudOffer, b: CloudOffer) => number> = {
  auto: (a, b) => score(b) - score(a),
  price: (a, b) => a.hourlyCents - b.hourlyCents,
  'price-desc': (a, b) => b.hourlyCents - a.hourlyCents,
  reliability: (a, b) => b.reliability - a.reliability,
  vram: (a, b) => mustSku(b.skuId).vramGb * b.gpuCount - mustSku(a.skuId).vramGb * a.gpuCount,
  tflops: (a, b) => tflopsOf(b) - tflopsOf(a),
  download: (a, b) => (b.host?.inetDownMbps ?? 0) - (a.host?.inetDownMbps ?? 0)
};

export function searchOffers(offers: CloudOffer[], f: MarketFilter, now: Ms): CloudOffer[] {
  return offers
    .filter(
      (o) =>
        o.tier === f.tier &&
        o.available > 0 &&
        (f.gpus === null || (f.gpus >= 9 ? o.gpuCount >= 9 : o.gpuCount === f.gpus)) &&
        (!f.skuId || o.skuId === f.skuId) &&
        (!f.country || countryOf(o) === f.country) &&
        (!f.verifiedOnly || !!o.host?.verified) &&
        o.reliability >= f.minReliability &&
        (o.host?.listedUntil ?? Infinity) - now >= f.minStayMs &&
        (f.maxHourlyCents === null || o.hourlyCents <= f.maxHourlyCents) &&
        mustSku(o.skuId).vramGb >= f.minVramGb &&
        (o.host?.inetDownMbps ?? 0) >= f.minDownMbps
    )
    .sort(ORDER[f.sort]);
}

export const countriesOf = (offers: CloudOffer[]): { code: string; name: string }[] =>
  [...new Set(offers.map(countryOf))]
    .filter(Boolean)
    .map((code) => ({ code, name: countryName(code) }))
    .sort((a, b) => a.name.localeCompare(b.name));

/** 'California, US', 'Czechia, CZ' */
export function placeOf(regionId: string): string {
  const region = regionById(regionId);
  if (!region) return regionId;
  const place = region.countryCode === 'US' ? region.city : countryName(region.countryCode);
  return `${place}, ${region.countryCode}`;
}

/** '7 days', '1 mon, 29d' as the offer cards print it. */
export function stayText(ms: Ms): string {
  const days = Math.max(0, Math.floor(ms / 86_400_000));
  if (days < 1) return `${Math.max(0, Math.floor(ms / 3_600_000))} hours`;
  if (days < 30) return days === 1 ? '1 day' : `${days} days`;
  const months = Math.floor(days / 30);
  const rest = days % 30;
  return `${months} mon${rest ? `, ${rest}d` : '.'}`;
}
