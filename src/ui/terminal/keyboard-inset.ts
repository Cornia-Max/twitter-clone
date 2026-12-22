import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

/**
 * How much of the element's bottom the on-screen keyboard of a real phone covers, in the element's own px. Use it as
 * bottom padding, so that the line being typed stays in sight. 0 wherever the browser makes room by itself.
 */
export function useKeyboardInset(ref: RefObject<HTMLElement | null>): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport || !matchMedia('(any-pointer: coarse)').matches) return;
    const measure = (): void => {
      const element = ref.current;
      if (!element) return;
      const box = element.getBoundingClientRect();
      const covered = viewport.scale > 1.05 ? 0 : box.bottom - (viewport.offsetTop + viewport.height);
      const scale = box.height / element.offsetHeight || 1;
      setInset(covered > 40 ? Math.round(covered / scale) : 0);
    };
    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, [ref]);
  return inset;
}
