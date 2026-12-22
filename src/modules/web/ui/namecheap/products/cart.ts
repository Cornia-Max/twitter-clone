import { createSlice } from '@/kernel/slice';
import { newId } from '@/kernel/ids';
import type { Cents, Id } from '@/contracts/common';

/** Everything in the shopping cart that is not a domain name. Domains stay in the shop's own cart. */
export interface ProductItem {
  id: Id;
  kind: string;
  /** 'Shared Hosting' */
  category: string;
  title: string;
  detail: string;
  /** The name it is for, if it belongs to one. */
  domain?: string;
  /** '1 year', 'one time' */
  period: string;
  cents: Cents;
  /** What every later period costs; absent when it is paid once. */
  renewalCents?: Cents;
  autoRenew: boolean;
  options: Record<string, string>;
}

export const products = createSlice('namecheap_products', () => ({ cart: [] as ProductItem[] }));

export function addProduct(item: Omit<ProductItem, 'id'>): void {
  products.set((s) => {
    // Choosing another plan for the same name replaces the first choice.
    s.cart = s.cart.filter((old) => !(item.domain && old.kind === item.kind && old.domain === item.domain));
    s.cart.push({ ...item, id: newId('item') });
  });
}
export const removeProduct = (id: Id): void =>
  products.set((s) => void (s.cart = s.cart.filter((item) => item.id !== id)));
export const changeProduct = (id: Id, patch: Partial<ProductItem>): void =>
  products.set((s) => {
    const item = s.cart.find((i) => i.id === id);
    if (item) Object.assign(item, patch);
  });
export const emptyProducts = (): void => products.set((s) => void (s.cart = []));
export const useProducts = (): ProductItem[] => products.use((s) => ({ cart: s.cart })).cart;
export const productsTotal = (cart: ProductItem[]): Cents => cart.reduce((sum, { cents }) => sum + cents, 0);
