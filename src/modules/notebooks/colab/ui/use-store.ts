import { useRef, useSyncExternalStore } from 'react';
import { shallowEqual } from '@/kernel/slice';
import type { Unsubscribe } from '@/contracts/common';

export interface Store<T> {
  get: () => T;
  subscribe: (listener: () => void) => Unsubscribe;
}

/** A selected part of a store outside React. Renders again only when that part changes (compared one level deep). */
export function useStore<T, U>(store: Store<T>, select: (state: T) => U): U {
  const last = useRef<{ value: U } | null>(null);
  const read = (): U => {
    const value = select(store.get());
    if (last.current && shallowEqual(last.current.value, value)) return last.current.value;
    last.current = { value };
    return value;
  };
  return useSyncExternalStore(store.subscribe, read, read);
}
