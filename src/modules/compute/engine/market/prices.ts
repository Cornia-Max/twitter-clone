import type { Ms } from '@/contracts/common';

export type StockLevel = 'High' | 'Medium' | 'Low' | 'None';

/** RunPod's public API answer of 22 December 2026: list prices, host limits, where each card is offered and its stock. */
export interface RunpodCard {
  skuId: string;
  secureUsd?: number;
  communityUsd?: number;
  maxSecure: number;
  maxCommunity: number;
  /** Per GPU. */
  vcpus: number;
  ramGb: number;
  stock: StockLevel;
  regions: string[];
}

export const PRICES_AS_OF: Ms = Date.UTC(2026, 11, 22);
/** Spot pods are advertised at about half the on-demand price; the public API names no bid prices to copy. */
export const SPOT_SHARE = 0.5;

const card = (
  skuId: string,
  secureUsd: number | undefined,
  communityUsd: number | undefined,
  maxSecure: number,
  maxCommunity: number,
  vcpus: number,
  ramGb: number,
  stock: StockLevel,
  regions: string
): RunpodCard => ({
  skuId,
  secureUsd,
  communityUsd,
  maxSecure,
  maxCommunity,
  vcpus,
  ramGb,
  stock,
  regions: regions.split(' ')
});

export const RUNPOD_CARDS: RunpodCard[] = [
  card('b300-sxm', 9.29, 6.94, 8, 1, 16, 188, 'High', 'EU-NL-1 EUR-IS-1 US-WA-2'),
  card('b200-sxm', 8.99, 5.98, 8, 1, 24, 251, 'Medium', 'US-CA-2 CA-WPG-1 EU-RO-1 US-NC-2'),
  card(
    'h200-sxm',
    5.29,
    3.59,
    8,
    1,
    12,
    188,
    'High',
    'US-CA-2 CA-MTL-4 EUR-IS-5 US-GA-2 US-CO-1 US-NC-1 US-PA-1 US-TX-4 EUR-IS-4'
  ),
  card(
    'h100-sxm',
    4.39,
    2.69,
    8,
    1,
    16,
    172,
    'High',
    'US-MO-1 AP-IN-1 US-CA-2 US-NE-1 US-GA-2 CA-MTL-1 AP-JP-1 EUR-IS-1 EUR-IS-3 AP-IN-2'
  ),
  card('h100-nvl', 3.19, 2.59, 8, 4, 18, 173, 'Low', 'US-KS-2 US-CA-2'),
  card('h100-pcie', 2.89, 1.99, 8, 1, 16, 251, 'Low', 'US-KS-2'),
  card('a100-sxm-80', 2.19, 1.39, 8, 8, 16, 117, 'High', 'US-MD-1 US-MO-1 US-KS-2 US-WA-1 EUR-IS-1'),
  card('a100-pcie-80', 2.09, 1.19, 8, 1, 31, 117, 'Low', 'CA-MTL-3'),
  card('a100-sxm-40', undefined, 1, 0, 2, 15, 60, 'Low', 'US-TX-3'),
  card('l40s', 1.09, 0.79, 8, 8, 16, 94, 'Low', 'US-MO-1 EU-NL-1 EUR-IS-1 OC-AU-1 US-NC-1'),
  card('l4', 0.69, undefined, 8, 0, 6, 62, 'Low', 'US-MO-2 EU-RO-1 EUR-IS-1 EUR-IS-2'),
  card('a40', 0.59, undefined, 10, 0, 9, 50, 'Low', 'CA-MTL-1 EU-SE-1'),
  card(
    'rtx-pro-6000',
    2.69,
    1.69,
    8,
    8,
    16,
    94,
    'High',
    'EUR-IS-1 US-NC-1 US-NC-2 US-NE-1 EU-CZ-1 EU-RO-1 EU-NL-1 US-PA-1 US-MO-2 EUR-IS-2'
  ),
  card('rtx-6000-ada', 1.09, 0.74, 8, 2, 16, 62, 'Low', 'US-WA-1'),
  card('rtx-a6000', 0.69, 0.33, 10, 3, 9, 50, 'Low', 'EU-SE-1'),
  card('rtx-a5000', 0.27, 0.16, 10, 10, 9, 50, 'Low', 'EU-SE-1'),
  card('rtx-a4000', 0.25, 0.17, 10, 8, 8, 37, 'Low', 'EU-SE-1 US-IL-1'),
  card('rtx-5090', 1.39, 0.69, 8, 8, 9, 50, 'Low', 'EU-RO-1 EU-CZ-1'),
  card('rtx-4090', 0.89, 0.34, 8, 8, 6, 41, 'Low', 'US-IL-1 EU-RO-1 EUR-IS-2'),
  card('rtx-3090', 0.5, 0.22, 8, 8, 8, 42, 'Low', 'EU-CZ-1 EU-SE-1'),
  card('v100-sxm2', undefined, 0.23, 0, 8, 10, 43, 'Low', 'US-TX-3'),
  card('mi300x', 2.39, undefined, 8, 0, 24, 283, 'Low', 'EU-RO-1')
];

/** Vast.ai marketplace, same day: 10th percentile, median and 90th percentile per GPU-hour, interruptible median. */
export const VAST_MARKET: Record<string, { low: number; median: number; high: number; bid: number }> = {
  'rtx-3090': { low: 0.134, median: 0.201, high: 0.247, bid: 0.17 },
  'rtx-4090': { low: 0.391, median: 0.473, high: 0.76, bid: 0.4 },
  'rtx-5090': { low: 0.448, median: 0.602, high: 0.758, bid: 0.533 },
  'rtx-a6000': { low: 0.404, median: 0.482, high: 0.524, bid: 0.333 },
  'rtx-a5000': { low: 0.178, median: 0.229, high: 0.267, bid: 0.2 },
  'rtx-a4000': { low: 0.079, median: 0.108, high: 0.136, bid: 0.087 },
  'rtx-6000-ada': { low: 0.562, median: 0.679, high: 0.934, bid: 0.653 },
  l40s: { low: 0.467, median: 0.641, high: 0.801, bid: 0.4 },
  l4: { low: 0.215, median: 0.322, high: 0.6, bid: 0.267 },
  a40: { low: 0.496, median: 0.534, high: 0.548, bid: 0.2 },
  'a100-sxm-80': { low: 0.516, median: 0.767, high: 1.242, bid: 0.667 },
  'a100-pcie-80': { low: 0.605, median: 0.74, high: 1.07, bid: 0.561 },
  'h100-sxm': { low: 1.734, median: 2.667, high: 4.127, bid: 1.933 },
  'h100-pcie': { low: 2.44, median: 2.568, high: 2.668, bid: 1.6 },
  'h200-sxm': { low: 3.291, median: 4.335, high: 5.264, bid: 3.116 },
  'b200-sxm': { low: 7.399, median: 7.502, high: 7.815, bid: 6.996 },
  'rtx-pro-6000': { low: 1.334, median: 1.476, high: 1.736, bid: 0.961 },
  'v100-sxm2': { low: 0.108, median: 0.161, high: 0.262, bid: 0.133 },
  t4: { low: 0.134, median: 0.149, high: 0.2, bid: 0.107 }
};
