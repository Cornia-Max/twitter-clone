import { rng } from '@/kernel/rng';
import type { Department, Product } from '../types';

const LETTERS = '0123456789BCDFGHJKLMNPQRSTVWXYZ';

/** Ten characters that look like the real ones and are always the same for the same thing. */
export function asin(seed: string): string {
  const r = rng(`asin:${seed}`);
  return `B0${Array.from({ length: 8 }, () => LETTERS[r.int(0, LETTERS.length - 1)]).join('')}`;
}

type Extra = Partial<Omit<Product, 'id' | 'title' | 'brand' | 'dept' | 'crumbs' | 'cents' | 'origin'>>;

export const shelf =
  (dept: Department, ...crumbs: string[]) =>
  (brand: string, title: string, usd: number, look: Product['look'], extra: Extra = {}): Product => ({
    id: asin(title),
    title,
    brand,
    dept,
    crumbs,
    cents: Math.round(usd * 100),
    about: [],
    specs: [],
    seller: 'Amazon.com',
    fulfilled: true,
    kg: 1,
    look,
    origin: 'real',
    ...extra
  });
