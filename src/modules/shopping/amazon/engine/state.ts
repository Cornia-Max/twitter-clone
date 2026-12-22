import { createSlice } from '@/kernel/slice';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { TranscriptLine } from '@/contracts/actors';
import type { Address, CartLine, Details, Opinion, Order, Product, Review } from './types';

export interface WishList {
  id: Id;
  name: string;
  public: boolean;
  items: { productId: Id; addedAt: Ms; cents: Cents }[];
}

export interface GiftCard {
  code: string;
  cents: Cents;
  at: Ms;
  /** 'you' when it was bought for oneself. */
  from: string;
  to?: string;
  message?: string;
  design: string;
  redeemedAt?: Ms;
}

export interface GiftEntry {
  at: Ms;
  text: string;
  cents: Cents;
  orderId?: Id;
}

export interface BusinessAccount {
  name: string;
  ein?: string;
  industry: string;
  size: string;
  appliedAt: Ms;
  decidedAt: Ms;
  status: 'checking' | 'approved' | 'rejected';
  reason?: string;
}

export interface SupportChat {
  lines: (TranscriptLine & { read?: boolean })[];
  /** What it is about, chosen before the chat starts. */
  orderId?: Id;
  typing?: boolean;
  open: boolean;
}

const initial = () => ({
  addresses: [] as Address[],
  addressId: null as Id | null,
  cart: [] as CartLine[],
  orders: [] as (Order & { accountId: Id; token: string })[],
  lists: [] as WishList[],
  /** Newest first. */
  seen: [] as { productId: Id; at: Ms }[],
  searches: [] as { text: string; at: Ms }[],
  reviews: {} as Record<Id, Review>,
  helpful: [] as Id[],
  giftCents: 0 as Cents,
  gifts: [] as GiftEntry[],
  cards: [] as GiftCard[],
  business: null as BusinessAccount | null,
  chat: { lines: [], open: false } as SupportChat,
  /** One per visit to the checkout: the same visit can never pay twice. */
  checkout: null as { token: string; productId?: Id; choice?: number[]; quantity?: number } | null,
  oneClick: true,
  deliveryPhotos: true
});

export type AmazonState = ReturnType<typeof initial>;

/** What belongs to the player. */
export const amazon = createSlice('shopping_amazon', initial, {
  compact: (s) => ({
    ...s,
    seen: s.seen.slice(0, 120),
    searches: s.searches.slice(0, 40),
    orders: s.orders.slice(0, 600),
    chat: { ...s.chat, typing: false, lines: s.chat.lines.slice(-80) }
  })
});

export interface SavedSearch {
  ids: Id[];
  related: string[];
  at: Ms;
}

/** What exists in the shop beyond the table of real products. Kept forever, so a thing found once stays there. */
export const shelves = createSlice(
  'shopping_shelves',
  () => ({
    products: {} as Record<Id, Product>,
    opinions: {} as Record<Id, Opinion>,
    details: {} as Record<Id, Details>,
    searches: {} as Record<string, SavedSearch>,
    photos: {} as Record<Id, { url: string; credit: string; source: string }[]>,
    /** How hard graphics cards are to get, 0..1 per SKU, from what the clouds have left. */
    scarcity: { at: 0 as Ms, bySku: {} as Record<string, number> }
  }),
  {
    compact: (s) => {
      if (Object.keys(s.products).length <= 1600) return s;
      const mine = amazon.get();
      const keep = new Set([
        ...mine.cart.map(({ productId }) => productId),
        ...mine.orders.flatMap(({ lines }) => lines.map(({ productId }) => productId)),
        ...mine.lists.flatMap(({ items }) => items.map(({ productId }) => productId)),
        ...mine.seen.map(({ productId }) => productId)
      ]);
      const searches = Object.fromEntries(
        Object.entries(s.searches)
          .sort(([, a], [, b]) => b.at - a.at)
          .slice(0, 90)
      );
      for (const { ids } of Object.values(searches)) for (const id of ids) keep.add(id);
      const kept = <T>(all: Record<Id, T>): Record<Id, T> =>
        Object.fromEntries(Object.entries(all).filter(([id]) => keep.has(id)));
      return { ...s, products: kept(s.products), details: kept(s.details), photos: kept(s.photos), searches };
    }
  }
);
