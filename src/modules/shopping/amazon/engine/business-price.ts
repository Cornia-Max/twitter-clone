import type { Product } from './types';

/** Discount for registered businesses in whole percent: a little on work equipment, more for quantities. */
export function businessPercent(product: Product, quantity: number): number {
  const work = ['Computers', 'Electronics', 'Office Products', 'Industrial & Scientific'].includes(
    product.dept
  );
  if (!work || product.skuId || product.brand === 'Apple') return 0;
  return (product.fulfilled ? 2 : 0) + (quantity >= 25 ? 8 : quantity >= 10 ? 5 : quantity >= 5 ? 3 : 0);
}
