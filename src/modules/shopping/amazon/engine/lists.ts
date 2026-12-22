import { clock, DAY } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { priceOf } from './pricing';
import { productById } from './products';
import { amazon } from './state';
import type { Id } from '@/contracts/common';
import type { Product } from './types';
import type { WishList } from './state';

export function newList(name: string, open = false): Id {
  const id = newId('list');
  amazon.set(
    (s) => void s.lists.push({ id, name: name.trim().slice(0, 50) || 'Wish List', public: open, items: [] })
  );
  return id;
}

export const changeList = (id: Id, change: (list: WishList) => void): void =>
  amazon.set((s) => {
    const list = s.lists.find((l) => l.id === id);
    if (list) change(list);
  });

export const removeList = (id: Id): void =>
  amazon.set((s) => void (s.lists = s.lists.filter((list) => list.id !== id)));

/** Puts it on a list, or takes it off when it is there. Without a list the first one is started. */
export function toggleListed(product: Product, listId?: Id): boolean {
  const lists = amazon.get().lists;
  const id = listId ?? lists[0]?.id ?? newList('Wish List');
  const listed = amazon
    .get()
    .lists.find((l) => l.id === id)
    ?.items.some((i) => i.productId === product.id);
  changeList(id, (list) => {
    if (listed) list.items = list.items.filter((i) => i.productId !== product.id);
    else {
      const at = clock.now();
      list.items.unshift({ productId: product.id, addedAt: at, cents: priceOf(product, at).cents });
    }
  });
  return !listed;
}

export const isListed = (lists: WishList[], productId: Id): boolean =>
  lists.some(({ items }) => items.some((item) => item.productId === productId));

export interface BoughtBefore {
  product: Product;
  at: number;
  times: number;
}

/** What was really received, newest first. */
export function boughtBefore(accountId?: Id): BoughtBefore[] {
  const all = new Map<Id, BoughtBefore>();
  for (const order of amazon.get().orders) {
    if (accountId && order.accountId !== accountId) continue;
    for (const line of order.lines) {
      const product = productById(line.productId);
      if (!product || line.gone >= line.quantity) continue;
      const known = all.get(product.id);
      if (known) known.times++;
      else all.set(product.id, { product, at: order.at, times: 1 });
    }
  }
  return [...all.values()];
}

/** The date a review was written, for sorting and showing. */
export const daysAgo = (at: number): number => Math.floor((clock.now() - at) / DAY);
