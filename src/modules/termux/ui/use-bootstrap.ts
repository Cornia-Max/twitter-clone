import { useEffect, useState } from 'react';
import { prefs } from '../engine/state';

/** Unpacking the bundled packages takes a phone a few seconds, once. */
const UNPACK_MS = 3200;

/** True while the first start is being prepared. */
export function useBootstrap(): boolean {
  const done = prefs.use((s) => s.bootstrapped);
  const [began] = useState(() => Date.now());
  useEffect(() => {
    if (done) return;
    const timer = setTimeout(
      () => prefs.set((s) => void (s.bootstrapped = true)),
      Math.max(0, began + UNPACK_MS - Date.now())
    );
    return () => clearTimeout(timer);
  }, [done, began]);
  return !done;
}
