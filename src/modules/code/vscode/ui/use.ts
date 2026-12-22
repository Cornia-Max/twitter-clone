import { createContext, useContext, useEffect, useState } from 'react';

/** Below 768 px of window the side bar covers the editor instead of standing beside it. */
export const NarrowContext = createContext(false);
export const useNarrow = (): boolean => useContext(NarrowContext);

/** The value once it has stopped changing for a moment. */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(() => value), settled === undefined ? 0 : ms);
    return () => clearTimeout(timer);
  }, [value, ms, settled]);
  return settled;
}
