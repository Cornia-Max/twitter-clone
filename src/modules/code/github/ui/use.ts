import { useCallback, useEffect, useRef, useState } from 'react';
import { changed } from '../engine/changes';
import type { DependencyList, RefObject } from 'react';

export interface Async<T> {
  data: T | undefined;
  loading: boolean;
  reload: () => void;
}
/**
 * The answer of `fn`, asked again when `deps` change. What was shown stays until the new answer is there, unless
 * `reset` says that it belongs to something else entirely.
 */
export function useAsync<T>(fn: () => Promise<T> | null, deps: DependencyList, reset = ''): Async<T> {
  const [state, setState] = useState<{ data?: T; loading: boolean; reset: string }>({ loading: true, reset });
  const [turn, setTurn] = useState(0);
  // What a company changed at its real repositories shows at once on every page that reads them.
  const here = changed.use();
  useEffect(() => {
    let alive = true;
    const call = fn();
    if (!call) {
      setState({ loading: false, reset });
      return;
    }
    setState((s) => (s.reset === reset ? { ...s, loading: true } : { loading: true, reset }));
    call
      .then((data) => alive && setState({ data, loading: false, reset }))
      .catch((error: unknown) => {
        console.error('[github]', error);
        if (alive) setState({ loading: false, reset });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's deps decide when to ask again
  }, [...deps, turn, reset, here]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  return { data: state.reset === reset ? state.data : undefined, loading: state.loading, reload };
}

/** A row that scrolls sideways shows the chosen entry when the page opens, also when it is the last one. */
export function useChosenInView<T extends HTMLElement>(chosen: string): RefObject<T | null> {
  const row = useRef<T>(null);
  useEffect(() => {
    const entry = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (entry && row.current) row.current.scrollLeft = entry.offsetLeft - 48;
  }, [chosen]);
  return row;
}
