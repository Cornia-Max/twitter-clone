import { COMPONENTS } from './components';
import { DATACENTER } from './datacenter';
import { DESK } from './desk';
import { DEVICES } from './devices';
import { GRAPHICS } from './graphics';
import { SAFETY } from './safety';
import type { Product } from '../types';

/** Real products at typical street prices. Everything else is found by searching (search.ts). */
export const CATALOGUE: Product[] = [
  ...GRAPHICS,
  ...COMPONENTS,
  ...DATACENTER,
  ...DEVICES,
  ...DESK,
  ...SAFETY
];

const byId = new Map(CATALOGUE.map((product) => [product.id, product]));
export const curated = (id: string): Product | undefined => byId.get(id);
