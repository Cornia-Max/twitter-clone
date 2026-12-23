import { BOARDS } from './boards';
import { DEVICES } from './devices';
import { OFFICE } from './office';
import { RACKS } from './racks';
import { SAFETY } from './safety';
import type { Product } from '../../engine/types';

const ALL = { ...BOARDS, ...RACKS, ...DEVICES, ...OFFICE, ...SAFETY };
const done = new Map<string, string>();

/** Our own picture of a product from the table, as a data: URL. */
export function drawingOf(product: Pick<Product, 'id' | 'look'>): string | undefined {
  const { look } = product;
  if (!look) return undefined;
  let url = done.get(product.id);
  if (!url) {
    const svg = ALL[look.kind]?.({ text: '', ...look });
    if (!svg) return undefined;
    done.set(product.id, (url = `data:image/svg+xml,${encodeURIComponent(svg)}`));
  }
  return url;
}
