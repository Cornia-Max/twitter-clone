import { useCallback, useEffect, useRef, useState } from 'react';
import { collect, freshnessOf, onRefreshed } from './store';
import type { DependencyList } from 'react';

export interface MirrorState<T> {
  /** Undefined until something is known. Methods that found nothing give null or []. */
  data: T | undefined;
  loading: boolean;
  /** `data` is an earlier answer: a new one is on its way, or the real world cannot be reached right now. */
  stale: boolean;
  /** Nothing could be loaded and nothing was remembered (offline), as opposed to "does not exist". */
  failed: boolean;
  /** Asks the real world again, whatever the cache says. */
  reload: () => void;
}

const BLANK = { data: undefined, loading: true, stale: false, failed: false };

/**
 * `const { data, loading } = useMirror(() => mirror.xProfile(handle), [handle])`
 *
 * Shows a remembered answer at once and swaps in the new one when it arrives. Call the mirror before the first `await`
 * inside `fn`, so the hook can see which answers it depends on; combining several with Promise.all is fine.
 */
export function useMirror<T>(fn: () => Promise<T> | null | undefined, deps: DependencyList): MirrorState<T> {
  const latest = useRef(fn);
  useEffect(() => void (latest.current = fn));
  const [state, setState] = useState<Omit<MirrorState<T>, 'reload'>>(BLANK);
  const run = useRef<(force?: boolean) => void>(() => undefined);

  useEffect(() => {
    let turn = 0;
    let alive = true;
    let keys = new Set<string>();
    const start = (force = false): void => {
      const mine = ++turn;
      const call = collect(() => latest.current(), force);
      keys = call.keys;
      if (!call.result) {
        setState({ data: undefined, loading: false, stale: false, failed: false });
        return;
      }
      void call.result
        .then((data) => {
          if (!alive || mine !== turn) return;
          const status = [...keys].map(freshnessOf);
          const stale = status.includes('stale');
          const failed = status.length > 0 && status.every((s) => s === 'failed');
          setState((s) =>
            s.data === data && !s.loading && s.stale === stale && s.failed === failed
              ? s
              : { data, loading: false, stale, failed }
          );
        })
        .catch(() => {
          if (alive && mine === turn)
            setState((s) => ({ ...s, loading: false, failed: s.data === undefined }));
        });
    };
    run.current = start;
    setState(BLANK);
    start();
    // A background refresh finished: read the answers again (they come from memory now).
    let queued = false;
    const stop = onRefreshed((key) => {
      if (!keys.has(key) || queued || freshnessOf(key) !== 'fresh') return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (alive) start();
      });
    });
    return () => {
      alive = false;
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's deps decide when to ask again
  }, deps);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, loading: true }));
    run.current(true);
  }, []);
  return { ...state, reload };
}
