import { createSlice } from '@/kernel/slice';

export interface Follow {
  kind: 'topic' | 'search' | 'source';
  /** Topic id, words to search for, or a domain. */
  key: string;
  label: string;
}
export interface Saved {
  title: string;
  url: string;
  source: string;
  domain?: string;
  at: number;
  imageUrl?: string;
}

/** Google News: what the player follows and keeps. */
export const news = createSlice('chrome_news', () => ({ follows: [] as Follow[], saved: [] as Saved[] }), {
  compact: (s) => ({ follows: s.follows.slice(0, 60), saved: s.saved.slice(0, 200) })
});

export const isFollowed = (follows: Follow[], one: Pick<Follow, 'kind' | 'key'>): boolean =>
  follows.some(({ kind, key }) => kind === one.kind && key.toLowerCase() === one.key.toLowerCase());

export const toggleFollow = (one: Follow): void =>
  news.set((s) => {
    s.follows = isFollowed(s.follows, one)
      ? s.follows.filter(({ kind, key }) => kind !== one.kind || key.toLowerCase() !== one.key.toLowerCase())
      : [one, ...s.follows];
  });

export const toggleSaved = (story: Saved): void =>
  news.set((s) => {
    s.saved = s.saved.some(({ url }) => url === story.url)
      ? s.saved.filter(({ url }) => url !== story.url)
      : [{ ...story }, ...s.saved];
  });
