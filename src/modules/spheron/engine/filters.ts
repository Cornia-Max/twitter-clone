import type { GpuGroup, VmOffer } from './catalog';

export const PAGE_SIZE = 12;
export const SORTS = {
  popularity: 'Popularity',
  price: 'Price: low to high',
  'price-desc': 'Price: high to low',
  memory: 'GPU memory'
} as const;
export type Sort = keyof typeof SORTS;

export interface Filters {
  q: string;
  provider: string;
  /** Cluster, in the operator's own spelling. */
  region: string;
  type: '' | 'spot' | 'dedicated';
  link: string;
  /** Highest price per GPU and hour, in dollars; 0 is no limit. */
  max: number;
  view: 'available' | 'all';
  sort: Sort;
  page: number;
}
export const NO_FILTERS: Filters = {
  q: '',
  provider: '',
  region: '',
  type: '',
  link: '',
  max: 0,
  view: 'available',
  sort: 'popularity',
  page: 1
};

/** Filters live in the address, so a filtered list can be bookmarked and survives going back. */
export function readFilters(query: URLSearchParams): Filters {
  const type = query.get('type');
  const sort = query.get('sort') ?? '';
  return {
    q: query.get('q') ?? '',
    provider: query.get('provider') ?? '',
    region: query.get('region') ?? '',
    type: type === 'spot' || type === 'dedicated' ? type : '',
    link: query.get('interconnect') ?? '',
    max: Math.max(0, Number(query.get('maxPrice')) || 0),
    view: query.get('view') === 'all' ? 'all' : 'available',
    sort: sort in SORTS ? (sort as Sort) : 'popularity',
    page: Math.max(1, Math.floor(Number(query.get('page')) || 1))
  };
}
export function filterPath(filters: Filters): string {
  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.provider) query.set('provider', filters.provider);
  if (filters.region) query.set('region', filters.region);
  if (filters.type) query.set('type', filters.type);
  if (filters.link) query.set('interconnect', filters.link);
  if (filters.max) query.set('maxPrice', String(filters.max));
  if (filters.view === 'all') query.set('view', 'all');
  if (filters.sort !== 'popularity') query.set('sort', filters.sort);
  if (filters.page > 1) query.set('page', String(filters.page));
  const text = query.toString();
  return text ? `/deploy?${text}` : '/deploy';
}
export const isFiltered = (f: Filters): boolean =>
  !!(f.q || f.provider || f.region || f.type || f.link || f.max);

const squash = (text: string): string => text.toLowerCase().replace(/[\s_-]+/g, '');
export const matchesName = (q: string, ...names: string[]): boolean =>
  names.some((name) => squash(name).includes(squash(q)));

export const perGpu = (offer: VmOffer): number => offer.hourlyCents / offer.gpuCount;
export const isSpot = (offer: VmOffer): boolean => offer.tier === 'spot';

const fits = (offer: VmOffer, f: Filters): boolean =>
  (!f.provider || offer.vm.operator === f.provider) &&
  (!f.region || offer.vm.cluster === f.region) &&
  (!f.type || isSpot(offer) === (f.type === 'spot')) &&
  (!f.link || offer.vm.interconnect === f.link) &&
  (!f.max || perGpu(offer) <= f.max * 100);

/** The cards to show, each with only the offers that match. */
export function filterGroups(groups: GpuGroup[], f: Filters): GpuGroup[] {
  const found = groups
    .map((group) => {
      const named = !f.q || matchesName(f.q, group.name, group.gpuType);
      const offers = group.offers.filter(
        (o) => fits(o, f) && (named || matchesName(f.q, o.vm.operatorName, o.vm.cluster))
      );
      return { ...group, offers };
    })
    .filter((group) => group.offers.length > 0);
  const cheapest = (group: GpuGroup): number => Math.min(...group.offers.map((o) => o.hourlyCents));
  if (f.sort === 'price') found.sort((a, b) => cheapest(a) - cheapest(b));
  if (f.sort === 'price-desc') found.sort((a, b) => cheapest(b) - cheapest(a));
  if (f.sort === 'memory') found.sort((a, b) => b.vramGb - a.vramGb);
  return found;
}

const compare = (a: string, b: string): number => a.localeCompare(b, 'en', { numeric: true });
/** What the selects above the list offer. */
export function choices(groups: GpuGroup[]): {
  providers: { id: string; name: string }[];
  regions: string[];
  links: string[];
} {
  const offers = groups.flatMap((g) => g.offers);
  const providers = new Map(offers.map((o) => [o.vm.operator, o.vm.operatorName]));
  return {
    providers: [...providers].map(([id, name]) => ({ id, name })).sort((a, b) => compare(a.name, b.name)),
    regions: [...new Set(offers.map((o) => o.vm.cluster))].sort(compare),
    links: [...new Set(offers.map((o) => o.vm.interconnect).filter(Boolean))].sort(compare)
  };
}
