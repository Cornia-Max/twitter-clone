import { useEffect, useMemo, useState } from 'react';
import { bus } from '@/kernel/bus';
import { mirror, useMirror } from '@/mirror';
import { corpus } from '../../search/corpus';
import { goDeeper, knownDeep, mayGoDeeper, missed } from '../../search/deeper';
import { heldUp } from '@/world/levers';
import { findOrg } from '@/world/orgs';
import { merge, parseQuery, relevance, sameKey } from '../../search/rank';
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

/** What Google has pushed down stands at the end, what it has thrown out is not there. */
function heldBack(all: Result[]): Result[] {
  // Reddit has taken its content away from Google: nothing of it is found there.
  const feed = heldUp('data', 'google.com');
  const from = feed && findOrg(feed.byName)?.domain;
  const results = from
    ? all.filter(({ url }) => !`.${URL.parse(url)?.hostname ?? ''}`.endsWith(`.${from}`))
    : all;
  const holds = results.map(({ url }) => heldUp('search', URL.parse(url)?.hostname ?? ''));
  if (!holds.some(Boolean)) return results;
  return [...results.filter((_, i) => !holds[i]), ...results.filter((_, i) => holds[i]?.mode === 'down')];
}

export interface Search {
  results: Result[];
  loading: boolean;
  failed: boolean;
  reload: () => void;
}

/** Nobody looks at an empty page for longer. What comes later is there the next time. */
const WAIT_MS = 9000;

export function useSearch(query: string, page = 1): Search {
  const web = useMirror(() => mirror.webSearch(query, page), [query, page]);
  const world = useWorldPages();
  const [deep, setDeep] = useState<{ query: string; results: Result[] }>();
  const free = web.data;
  // Something of this world by that name is an answer, too.
  const lost =
    page === 1 &&
    !web.loading &&
    !!world &&
    missed(query, free ?? []) &&
    !world.some((one) => relevance(parseQuery(query), one) > 0.75);
  const known = lost ? knownDeep(query) : undefined;
  const [able] = useState(mayGoDeeper);
  const looking = lost && !known && able && deep?.query !== query;
  useEffect(() => {
    if (!looking) return;
    let current = true;
    const show = (results: Result[]): void => {
      if (current) setDeep({ query, results });
      current = false;
    };
    void goDeeper(query).then(show);
    const late = setTimeout(show, WAIT_MS, []);
    return () => {
      current = false;
      clearTimeout(late);
    };
  }, [looking, query]);

  const loading = web.loading || !world || looking;
  const better = known ?? (deep?.query === query ? deep.results : undefined);
  const results = useMemo(() => {
    if (loading || !world) return [];
    const wanted = parseQuery(query);
    const rest = better?.length
      ? (free ?? []).filter((one) => relevance(wanted, { ...one, text: '' }) > 0.5)
      : (free ?? []);
    const seen = new Set(better?.map(({ url }) => sameKey(url)));
    const real = [...(better ?? []), ...rest.filter(({ url }) => !seen.has(sameKey(url)))];
    return heldBack(merge(real, page === 1 ? world : [], wanted));
  }, [free, better, loading, world, query, page]);
  return { results, loading, failed: !results.length && web.failed, reload: web.reload };
}
