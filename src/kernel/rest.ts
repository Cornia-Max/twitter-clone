import type { Unsubscribe } from '@/contracts/common';

/* While something covers the whole phone, the screens behind it need not follow the world: thousands of changes in a few
   seconds would be drawn for nobody. They are drawn once, as things are then, when they can be seen again. */

/** The slices the cover itself shows. Null: nothing is covered. */
let shown: string[] | null = null;
const missed = new Set<() => void>();

/** `except`: names of the slices that are still drawn. Returns how to wake the screens up again. */
export function restScreens(except: string[]): Unsubscribe {
  shown = except;
  return () => {
    shown = null;
    const waiting = [...missed];
    missed.clear();
    for (const redraw of waiting) redraw();
  };
}

/** For whatever makes React draw: `follow` starts listening with the given callback. */
export function whileSeen(
  source: string,
  follow: (tell: () => void) => Unsubscribe,
  redraw: () => void
): Unsubscribe {
  const stop = follow(() => {
    if (shown && !shown.includes(source)) missed.add(redraw);
    else redraw();
  });
  return () => {
    stop();
    missed.delete(redraw);
  };
}
