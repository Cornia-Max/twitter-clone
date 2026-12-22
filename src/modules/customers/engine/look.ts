import { useEffect } from 'react';
import { clock, DAY } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { createSlice } from '@/kernel/slice';
import type { SiteLook } from '@/contracts/sites';
import type { Ms } from '@/contracts/common';

export const areas = createSlice('customer_areas', () => ({
  /** Hosts at which the player is signed in. */
  signedIn: {} as Record<string, true>,
  /** The colours and type of their real pages. */
  looks: {} as Record<string, { look?: SiteLook; at: Ms }>
}));

const PLAIN: SiteLook = {
  background: '#ffffff',
  text: '#1c1c1e',
  accent: '#1c1c1e',
  accentText: '#ffffff',
  font: 'system-ui, sans-serif',
  headingFont: 'system-ui, sans-serif',
  radius: '6px'
};

/** Looked at once; until then, and where nobody may look, it is plain black on white. */
export function useLook(host: string): SiteLook {
  const { look, at } = areas.use(({ looks }) => ({ look: looks[host]?.look, at: looks[host]?.at ?? 0 }));
  useEffect(() => {
    if (look || clock.now() - at < DAY) return;
    void (tryService('sites')?.look?.(host) ?? Promise.resolve(null))
      .catch(() => null)
      .then((seen) =>
        areas.set((s) => void (s.looks[host] = { at: clock.now(), ...(seen && { look: seen }) }))
      );
  }, [host, look, at]);
  return { ...PLAIN, ...look };
}
