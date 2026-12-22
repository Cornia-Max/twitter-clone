import { CATALOGUE, curated } from './catalogue';
import { amazon, shelves } from './state';
import type { Id } from '@/contracts/common';
import type { Opinion, Product } from './types';

export const productById = (id: Id): Product | undefined => curated(id) ?? shelves.get().products[id];

export function useProduct(id: Id): Product | undefined {
  const invented = shelves.use((s) => s.products[id]);
  return curated(id) ?? invented;
}

/** Everything the shop knows right now. */
export const allProducts = (): Product[] => [...CATALOGUE, ...Object.values(shelves.get().products)];

export const isGpu = (product: Pick<Product, 'skuId'>): boolean => !!product.skuId;

/** What people think of it, with the player's own review counted in. */
export function opinionOf(id: Id): Opinion | undefined {
  const known = shelves.get().opinions[id];
  const mine = amazon.get().reviews[id];
  if (!mine) return known;
  if (!known) return { stars: mine.stars, count: 1 };
  return {
    ...known,
    stars: (known.stars * known.count + mine.stars) / (known.count + 1),
    count: known.count + 1
  };
}

export function useOpinion(id: Id): Opinion | undefined {
  shelves.use((s) => s.opinions[id]);
  amazon.use((s) => s.reviews[id]);
  return opinionOf(id);
}

/** 'Capacity: 2TB, Color: Silver' */
export const optionText = (product: Product, choice: number[]): string =>
  (product.options ?? [])
    .map(({ name, values }, i) => `${name}: ${values[choice[i] ?? 0]?.label ?? values[0]?.label ?? ''}`)
    .join(', ');

/** The title without the technical tail. */
export const shortTitle = (title: string, max = 60): string => {
  const head = title.split(/ - |, | \(|: | \| /)[0];
  const text = head.length >= 14 ? head : title;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};
