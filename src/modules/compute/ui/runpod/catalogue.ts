import { mustSku } from '../../engine';
import type { CloudOffer } from '@/contracts/compute';

export type CloudKind = 'secure' | 'community';

/** One GPU card of the deploy page: everything on offer for a model in the chosen cloud. */
export interface GpuCard {
  skuId: string;
  name: string;
  vendor: string;
  vramGb: number;
  year: number;
  /** Price of a single GPU, cents per hour. */
  fromCents: number;
  spotCents?: number;
  stock: NonNullable<CloudOffer['stock']>;
  maxGpuCount: number;
  live: boolean;
  priceAsOf?: number;
}

const RANK = { None: 0, Low: 1, Medium: 2, High: 3 };

export function cardsOf(
  offers: CloudOffer[],
  filter: { cloud: CloudKind; minVramGb: number; vendor: string; query: string; hideSoldOut: boolean }
): GpuCard[] {
  const bySku = new Map<string, CloudOffer[]>();
  for (const offer of offers) bySku.set(offer.skuId, [...(bySku.get(offer.skuId) ?? []), offer]);
  const cards: GpuCard[] = [];
  for (const [skuId, list] of bySku) {
    const own = list.filter((o) => o.tier === filter.cloud);
    if (!own.length) continue;
    const sku = mustSku(skuId);
    if (sku.vramGb < filter.minVramGb) continue;
    if (filter.vendor && sku.vendor !== filter.vendor) continue;
    if (filter.query && !sku.name.toLowerCase().includes(filter.query.trim().toLowerCase())) continue;
    const single = own.reduce((a, b) => (b.gpuCount < a.gpuCount ? b : a));
    const spot = list.filter((o) => o.tier === 'spot').sort((a, b) => a.gpuCount - b.gpuCount)[0];
    const stock = own.reduce<GpuCard['stock']>(
      (best, o) => (RANK[o.stock ?? 'None'] > RANK[best] ? (o.stock ?? 'None') : best),
      'None'
    );
    if (filter.hideSoldOut && stock === 'None') continue;
    cards.push({
      skuId,
      name: sku.name,
      vendor: sku.vendor,
      vramGb: sku.vramGb,
      year: sku.year,
      fromCents: single.hourlyCents / single.gpuCount,
      spotCents: spot && spot.hourlyCents / spot.gpuCount,
      stock,
      maxGpuCount: Math.max(...own.map((o) => o.maxGpuCount ?? o.gpuCount)),
      live: single.live,
      priceAsOf: single.priceAsOf
    });
  }
  return cards.sort((a, b) => b.year - a.year || b.fromCents - a.fromCents);
}

export interface CardGroup {
  title: string;
  cards: GpuCard[];
}
/** The console's sections: what is current, what came before, other makers. */
export function groupCards(cards: GpuCard[]): CardGroup[] {
  const nvidia = cards.filter((c) => c.vendor === 'NVIDIA');
  const newest = Math.max(0, ...nvidia.map((c) => c.year)) - 2;
  return [
    { title: 'NVIDIA latest gen', cards: nvidia.filter((c) => c.year >= newest) },
    { title: 'NVIDIA previous gen', cards: nvidia.filter((c) => c.year < newest) },
    { title: 'AMD', cards: cards.filter((c) => c.vendor === 'AMD') }
  ].filter((group) => group.cards.length > 0);
}

/** 'KEY=value' lines, as in an .env file; comments and blank lines are skipped. */
export function parseEnv(text: string): { env: Record<string, string>; bad?: string } {
  const env: Record<string, string> = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) return { env, bad: line };
    env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return { env };
}
export const formatEnv = (env: Record<string, string> = {}): string =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

/** Null when every entry is '<port>/http' or '<port>/tcp'. */
export function portsProblem(ports: string): string | null {
  const entries = ports
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  const bad = entries.find((entry) => {
    const match = /^(\d{1,5})\/(http|tcp)$/.exec(entry);
    return !match || Number(match[1]) < 1 || Number(match[1]) > 65535;
  });
  if (bad) return `"${bad}" is not a port. Write 8888/http or 22/tcp.`;
  if (entries.filter((e) => e.endsWith('/http')).length > 10)
    return 'A Pod can expose at most 10 HTTP ports.';
  return null;
}
