import { createContext, useContext } from 'react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { useAccount } from '@/world/accounts';
import type { Id, Ms } from '@/contracts/common';

/**
 * - `app`     the Android app: coloured search bar on top, five icons at the bottom
 * - `desk`    amazon.com in a wide window
 * - `mobile`  amazon.com in a phone browser
 */
export type Layout = 'app' | 'desk' | 'mobile';

export interface Shop {
  layout: Layout;
  /** Wide enough for side columns. */
  wide: boolean;
  path: string;
  /** '/dp/B0…' split at the slashes. */
  parts: string[];
  params: URLSearchParams;
  go: (to: string, options?: { replace?: boolean }) => void;
  back: () => void;
}

const Context = createContext<Shop | null>(null);
export const ShopProvider = Context.Provider;

export function useShop(): Shop {
  const shop = useContext(Context);
  if (!shop) throw new Error('useShop outside of the shop');
  return shop;
}

export const useMe = () => useAccount('amazon');

export const productPath = (id: Id): string => `/dp/${id}`;
export const searchPath = (query: string, extra: Record<string, string> = {}): string =>
  `/s?${new URLSearchParams({ k: query, ...extra }).toString()}`;
/** Signs in first and comes back. */
export const signInPath = (to: string): string => `/signin?to=${encodeURIComponent(to)}`;

/** Draws again every minute, and always with the time it really is: an order can change in between. */
export function useMinute(): Ms {
  useNow(MINUTE);
  return clock.now();
}
