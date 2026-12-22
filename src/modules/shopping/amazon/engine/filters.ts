import { daysBetween } from '../../shared/zone';
import { priceOf, stockOf } from './pricing';
import { opinionOf } from './products';
import { promiseFor } from './quote';
import type { Cents, Ms } from '@/contracts/common';
import type { Address, Product } from './types';

export const SORTS = {
  featured: 'Featured',
  'price-asc': 'Price: Low to High',
  'price-desc': 'Price: High to Low',
  review: 'Avg. Customer Review',
  sales: 'Best Sellers'
} as const;
export type Sort = keyof typeof SORTS;

export interface Filters {
  brands: string[];
  tags: string[];
  stars: number;
  from?: Cents;
  to?: Cents;
  /** 0 today, 1 tomorrow. */
  within?: number;
  prime?: boolean;
  deals?: boolean;
  renewed?: boolean;
  inStock?: boolean;
}
export const NO_FILTERS: Filters = { brands: [], tags: [], stars: 0 };

export const filterCount = (f: Filters): number =>
  f.brands.length +
  f.tags.length +
  [
    f.stars,
    f.from ?? f.to,
    f.within !== undefined,
    f.prime,
    f.deals,
    f.renewed !== undefined,
    f.inStock
  ].filter(Boolean).length;

const fastest = (product: Product, address: Address | null, at: Ms, prime: boolean): number => {
  const { free, fastest: quick } = promiseFor(product, address, { at, prime });
  return daysBetween(at, (free && free.promise[1] < quick.promise[1] ? free : quick).promise[1]);
};

export function narrow(
  products: Product[],
  f: Filters,
  { at, address, prime }: { at: Ms; address: Address | null; prime: boolean }
): Product[] {
  return products.filter((product) => {
    const price = priceOf(product, at);
    return (
      (!f.brands.length || f.brands.includes(product.brand)) &&
      f.tags.every((tag) => product.tags?.includes(tag)) &&
      (!f.stars || (opinionOf(product.id)?.stars ?? 0) >= f.stars) &&
      (f.from === undefined || price.cents >= f.from) &&
      (f.to === undefined || price.cents <= f.to) &&
      (!f.deals || !!price.deal) &&
      (!f.prime || product.fulfilled) &&
      (f.renewed === undefined || !!product.renewed === f.renewed) &&
      (!f.inStock || stockOf(product, at).left > 0) &&
      (f.within === undefined ||
        (stockOf(product, at).left > 0 && fastest(product, address, at, prime) <= f.within))
    );
  });
}

export function sorted(products: Product[], sort: Sort, at: Ms): Product[] {
  if (sort === 'featured') return products;
  const value = (product: Product): number =>
    sort === 'review'
      ? -(opinionOf(product.id)?.stars ?? 0) * 1000 - Math.log10(1 + (opinionOf(product.id)?.count ?? 0))
      : sort === 'sales'
        ? -(opinionOf(product.id)?.monthly ?? 0)
        : priceOf(product, at).cents * (sort === 'price-asc' ? 1 : -1);
  return products
    .map((p) => [value(p), p] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, p]) => p);
}

const nice = (cents: number): Cents => {
  const step = 10 ** Math.floor(Math.log10(cents / 100)) / 2;
  return Math.max(5, Math.round(cents / 100 / step) * step) * 100;
};

/** 'Up to $30', '$30 to $50' …: from the prices that are really there. */
export function priceRanges(prices: Cents[]): [Cents | undefined, Cents | undefined][] {
  if (prices.length < 5) return [];
  const order = [...prices].sort((a, b) => a - b);
  const marks = [
    ...new Set([0.2, 0.4, 0.6, 0.8].map((q) => nice(order[Math.floor(q * (order.length - 1))])))
  ];
  return [
    [undefined, marks[0]],
    ...marks.slice(1).map((mark, i): [Cents, Cents] => [marks[i], mark]),
    [marks.at(-1), undefined]
  ];
}

export const counted = (values: string[], most: number): string[] => {
  const count = new Map<string, number>();
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1);
  return [...count.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, most)
    .map(([value]) => value);
};
