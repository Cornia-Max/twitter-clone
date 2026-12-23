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

export const averageOf = (votes: number[]): { stars: number; count: number } => ({
  stars: votes.length ? votes.reduce((sum, stars) => sum + stars, 0) / votes.length : 0,
  count: votes.length
});

/** What people think of it, with the player's own review counted in. Undefined when nobody has rated it. */
export function opinionOf(id: Id): Required<Opinion> | undefined {
  const { opinions, details } = shelves.get();
  const others = opinions[id]?.votes ?? details[id]?.reviews.map(({ stars }) => stars) ?? [];
  const mine = amazon.get().reviews[id];
  const votes = mine && !mine.held ? [mine.stars, ...others] : others;
  return votes.length ? { ...averageOf(votes), votes } : undefined;
}

/** Percent of 5, 4, 3, 2 and 1 stars, 100 in all. */
export function spreadOf(votes: number[]): number[] {
  const share = [5, 4, 3, 2, 1].map((n) =>
    Math.round((votes.filter((stars) => stars === n).length / votes.length) * 100)
  );
  const most = share.indexOf(Math.max(...share));
  share[most] += 100 - share.reduce((a, b) => a + b, 0);
  return share;
}

export function useOpinion(id: Id): Required<Opinion> | undefined {
  shelves.use((s) => s.opinions[id]);
  shelves.use((s) => s.details[id]);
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
