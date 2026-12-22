import { useCallback, useEffect, useState } from 'react';
import { clock, MINUTE } from '@/kernel/clock';
import { createSlice } from '@/kernel/slice';
import { mirror } from '@/mirror';
import { getPlayer } from '@/world/player';
import type { Ms } from '@/contracts/common';
import type { NewsItem } from '@/contracts/mirror';
import type { ExploreTab } from '../core/routes';

type NewsTab = Exclude<ExploreTab, 'trending'>;
const TOPIC: Record<NewsTab, string | undefined> = {
  'for-you': undefined,
  news: 'world',
  sports: 'sports',
  entertainment: 'entertainment'
};
const cache = createSlice(
  'x.news',
  () => ({
    items: {} as Partial<Record<NewsTab, NewsItem[]>>,
    at: {} as Partial<Record<NewsTab, Ms>>,
    failed: {} as Partial<Record<NewsTab, boolean>>
  }),
  { persist: false }
);
const loading = new Set<NewsTab>();

async function load(tab: NewsTab): Promise<void> {
  if (loading.has(tab)) return;
  loading.add(tab);
  const items = await mirror.news({
    topic: TOPIC[tab],
    countryCode: getPlayer()?.home.countryCode,
    limit: 20
  });
  loading.delete(tab);
  cache.set((s) => {
    // The mirror never throws, and a day without any news does not exist.
    s.failed[tab] = !items.length;
    if (!items.length) return;
    s.items[tab] = items;
    s.at[tab] = clock.now();
  });
}

/** Today's real headlines. `items` stays undefined until they are here; `failed` says they cannot be reached. */
export function useNews(tab: NewsTab): { items?: NewsItem[]; failed: boolean; retry: () => void } {
  const [turn, setTurn] = useState(0);
  const { items, failed } = cache.use((s) => ({ items: s.items[tab], failed: !!s.failed[tab] }));
  useEffect(() => {
    if (clock.now() - (cache.get().at[tab] ?? 0) > 15 * MINUTE) void load(tab);
  }, [tab, turn]);
  return {
    items,
    failed: failed && !items,
    retry: useCallback(() => {
      cache.set((s) => void (s.failed[tab] = false));
      setTurn((n) => n + 1);
    }, [tab])
  };
}
