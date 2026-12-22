import { createContext, useContext } from 'react';
import { clock, MINUTE, useNow } from '@/kernel/clock';
import { useAccount } from '@/world/accounts';
import type { Ms } from '@/contracts/common';

export interface Site {
  /** The Android app: a bar with icons at the bottom instead of a footer. */
  app: boolean;
  /** Room for the desktop header and a side column. */
  wide: boolean;
  path: string;
  parts: string[];
  params: URLSearchParams;
  go: (to: string, options?: { replace?: boolean }) => void;
  back: () => void;
}

const Context = createContext<Site | null>(null);
export const SiteProvider = Context.Provider;

export function useSite(): Site {
  const site = useContext(Context);
  if (!site) throw new Error('useSite outside of GoFundMe');
  return site;
}

export const useMe = () => useAccount('gofundme');
export const signInPath = (to: string): string => `/signin?to=${encodeURIComponent(to)}`;

/** Draws again every minute, always with the time it really is. */
export function useMinute(): Ms {
  useNow(MINUTE);
  return clock.now();
}
