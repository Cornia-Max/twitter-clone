import { useRef, useSyncExternalStore } from 'react';
import { shallowEqual } from '@/kernel/slice';
import type { Unsubscribe } from '@/contracts/common';

export interface Store<T> {
  get: () => T;
  subscribe: (listener: () => void) => Unsubscribe;
}

/** A selected part of a store outside React. Renders again only when that part changes (compared one level deep). */
export function useStore<T, U>(store: Store<T>, select: (state: T) => U): U {
  const last = useRef<{ of: T; by: unknown; value: U } | null>(null);
  const read = (): U => {
    const state = store.get();
    const known = last.current;
    // The very same answer when React asks again after drawing, also when `select` builds new things (see kernel/slice).
    if (known && known.of === state && known.by === select) return known.value;
    const value = select(state);
    const same = known && shallowEqual(known.value, value);
    last.current = { of: state, by: select, value: same ? known.value : value };
    return last.current.value;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}
