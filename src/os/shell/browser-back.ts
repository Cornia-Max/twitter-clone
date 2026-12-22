import Router from 'next/router';
import { systemBack } from '../api';

const TRAP = 'mirrorworld:back';
/** How often in a row Back works without a tap in between. */
const DEPTH = 16;

/** How many entries of ours lie below the one the browser is at. */
const depth = (): number => Number(history.state?.[TRAP]) || 0;

/**
 * The browser's Back button (and the back gesture of a real phone) acts as Android's Back. Entries of our own lie in the
 * browser's history above the page itself: going back takes one away, and the page, still open, does what Back means.
 * Browsers skip entries that a page added without being touched, or the next Back would leave the site. So the stock is
 * filled up whenever the player taps or types.
 */
export function startBrowserBack(): () => void {
  let last = 0;
  const add = (): void => {
    last = depth() + 1;
    history.pushState({ [TRAP]: last }, '');
  };
  const fill = (): void => {
    while (depth() < DEPTH) add();
  };
  const moved = (): void => {
    const now = depth();
    const forward = now > last;
    last = now;
    if (forward) return;
    if (!now) add();
    systemBack();
  };
  Router.beforePopState(() => false);
  last = depth();
  if (!last) add();
  addEventListener('popstate', moved);
  // Both count as being touched; a finger that scrolls does not.
  addEventListener('click', fill, true);
  addEventListener('keydown', fill, true);
  return () => {
    removeEventListener('popstate', moved);
    removeEventListener('click', fill, true);
    removeEventListener('keydown', fill, true);
    Router.beforePopState(() => true);
  };
}
