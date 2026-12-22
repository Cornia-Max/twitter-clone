import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

/** Every page starts at its top, whoever does the scrolling around it. */
export function useTop<T extends HTMLElement>(path: string): RefObject<T | null> {
  const top = useRef<T>(null);
  useEffect(() => {
    void top.current?.scrollIntoView({ block: 'start' });
  }, [path]);
  return top;
}
