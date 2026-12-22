import { describe, expect, it } from 'vitest';
import { filterGroups, filterPath, NO_FILTERS, readFilters } from './filters';
import type { GpuGroup, VmOffer } from './catalog';

const offer = (cents: number, gpuCount: number, tier: 'spot' | 'secure', cluster: string): VmOffer =>
  ({
    id: `${cents}`,
    hourlyCents: cents,
    gpuCount,
    tier,
    vm: { operator: 'spheron-ai', operatorName: 'Spheron AI', cluster, interconnect: 'SXM5' }
  }) as VmOffer;
const group = (name: string, vramGb: number, offers: VmOffer[]): GpuGroup =>
  ({ gpuType: name.replace(' ', '_'), name, vramGb, offers, soldOut: [] }) as unknown as GpuGroup;

const groups = [
  group('H100 SXM5', 80, [offer(130, 1, 'spot', 'CANADA-1'), offer(1600, 8, 'secure', 'OSL1')]),
  group('L4 PCIe', 24, [offer(60, 1, 'secure', 'CANADA-1')])
];

describe('catalogue filters', () => {
  it('survive a trip through the address bar', () => {
    const filters = { ...NO_FILTERS, q: 'h100 sxm5', type: 'spot' as const, max: 2.5, page: 3 };
    const path = filterPath(filters);
    expect(readFilters(new URL(path, 'https://x').searchParams)).toEqual(filters);
    expect(filterPath(NO_FILTERS)).toBe('/deploy');
  });

  it('find a GPU by the name on the card or by its key', () => {
    for (const q of ['H100 SXM5', 'h100_sxm5', 'h100sxm'])
      expect(filterGroups(groups, { ...NO_FILTERS, q }).map((g) => g.name)).toEqual(['H100 SXM5']);
  });

  it('find a place, keeping only the offers there', () => {
    const [found] = filterGroups(groups, { ...NO_FILTERS, q: 'osl' });
    expect(found.offers).toHaveLength(1);
  });

  it('compare the price per GPU, not per machine', () => {
    const [found] = filterGroups(groups, { ...NO_FILTERS, max: 2 });
    expect(found.offers.map((o) => o.hourlyCents)).toEqual([130, 1600]);
  });

  it('sort by the cheapest offer that is left', () => {
    const names = filterGroups(groups, { ...NO_FILTERS, sort: 'price' }).map((g) => g.name);
    expect(names).toEqual(['L4 PCIe', 'H100 SXM5']);
  });
});
