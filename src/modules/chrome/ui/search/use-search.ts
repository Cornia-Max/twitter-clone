import { useEffect, useMemo, useState } from 'react';
import { bus } from '@/kernel/bus';
import { mirror, useMirror } from '@/mirror';
import { corpus } from '../../search/corpus';
import { merge, parseQuery } from '../../search/rank';
import type { Indexed, Result } from '../../search/rank';

/** Everything this world has published that a search engine knows by now. */
export function useWorldPages(): Indexed[] | null {
  const [pages, setPages] = useState<Indexed[] | null>(null);
  useEffect(() => {
    let current = true;
    const read = (): void =>
      void corpus().then(
        (found) => current && setPages(found),
        () => current && setPages([])
      );
    read();
    const stops = [bus.on('press.published', read), bus.on('site.deployed', read)];
    return () => {
      current = false;
      stops.forEach((stop) => stop());
    };
  }, []);
  return pages;
}

export interface Search {
  results: Result[];
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

export function useSearch(query: string, page = 1): Search {
  const web = useMirror(() => mirror.webSearch(query, page), [query, page]);
  const world = useWorldPages();
  const results = useMemo(
    () => (web.loading || !world ? [] : merge(web.data ?? [], page === 1 ? world : [], parseQuery(query))),
    [web.data, web.loading, world, query, page]
  );
  return {
    results,
    loading: web.loading || !world,
    failed: !results.length && web.failed,
    reload: web.reload
  };
}
