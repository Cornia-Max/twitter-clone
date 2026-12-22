import { useCallback, useMemo, useRef, useState } from 'react';
import type { Modifiers } from '../engine/key-codes';

export type StickyName = 'CTRL' | 'ALT' | 'SHIFT' | 'FN';
type StickyState = 'off' | 'once' | 'locked';

export const isSticky = (key: string): key is StickyName => /^(?:CTRL|ALT|SHIFT|FN)$/.test(key);

export interface Sticky {
  state: Record<StickyName, StickyState>;
  /** A tap: on for the next key, or off again. */
  tap: (name: StickyName) => void;
  /** Held: stays on until it is tapped. */
  lock: (name: StickyName) => void;
  /** The modifiers for the key being sent; those that were on for one key go off. */
  take: () => Modifiers & { fn: boolean };
}

const OFF = { CTRL: 'off', ALT: 'off', SHIFT: 'off', FN: 'off' } as const;

export function useSticky(): Sticky {
  const [state, setState] = useState<Record<StickyName, StickyState>>(OFF);
  const now = useRef<Record<StickyName, StickyState>>(OFF);
  const put = useCallback((next: Record<StickyName, StickyState>) => {
    now.current = next;
    setState(next);
  }, []);
  return useMemo(
    () => ({
      state,
      tap: (name) => put({ ...now.current, [name]: now.current[name] === 'off' ? 'once' : 'off' }),
      lock: (name) => put({ ...now.current, [name]: now.current[name] === 'locked' ? 'off' : 'locked' }),
      take: () => {
        const { CTRL, ALT, SHIFT, FN } = now.current;
        if ([CTRL, ALT, SHIFT, FN].includes('once'))
          put(
            Object.fromEntries(
              Object.entries(now.current).map(([key, value]) => [key, value === 'once' ? 'off' : value])
            ) as Record<StickyName, StickyState>
          );
        return { ctrl: CTRL !== 'off', alt: ALT !== 'off', shift: SHIFT !== 'off', fn: FN !== 'off' };
      }
    }),
    [state, put]
  );
}
