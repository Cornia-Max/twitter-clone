import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import type {} from '@/contracts/events';
import type { Id, Ms } from '@/contracts/common';
import type { SiteChange, SitePage } from '@/contracts/sites';

/** What organisations changed on their websites in this world, and the pages they added. */
export const sites = createSlice(
  'sites',
  () => ({ changes: [] as SiteChange[], pages: {} as Record<string, SitePage> }),
  {
    compact: (s) => ({
      changes: s.changes.slice(0, 200),
      pages: Object.fromEntries(
        Object.entries(s.pages)
          .sort(([, a], [, b]) => b.publishedAt - a.publishedAt)
          .slice(0, 300)
      )
    })
  }
);

/** 'https://www.DeepSeek.com/news/?utm=1#top' → { host: 'deepseek.com', path: '/news' } */
export function placeOf(url: string): { host: string; path: string } {
  try {
    const { hostname, pathname } = new URL(/^[a-z]+:\/\//i.test(url) ? url : `https://${url}`);
    return { host: hostname.toLowerCase().replace(/^www\./, ''), path: pathname.replace(/\/+$/, '') || '/' };
  } catch {
    return { host: '', path: '/' };
  }
}

const keyOf = (url: string): string => {
  const { host, path } = placeOf(url);
  return `${host}${path}`;
};

export function saveSiteChange(input: Omit<SiteChange, 'id' | 'at'> & { at?: Ms }): SiteChange {
  const change: SiteChange = { ...input, id: newId('site'), at: input.at ?? clock.now() };
  sites.set((s) => void s.changes.unshift(change));
  bus.emit('site.changed', { host: change.host, change });
  return change;
}

export function undoSiteChange(id: Id): void {
  const change = sites.get().changes.find((c) => c.id === id);
  if (!change) return;
  sites.set((s) => void (s.changes = s.changes.filter((c) => c.id !== id)));
  bus.emit('site.changed', { host: change.host });
}

export function publishPage(input: Omit<SitePage, 'publishedAt'> & { publishedAt?: Ms }): SitePage {
  const page: SitePage = { ...input, publishedAt: input.publishedAt ?? clock.now() };
  sites.set((s) => void (s.pages[keyOf(page.url)] = page));
  bus.emit('site.changed', { host: placeOf(page.url).host, page });
  return page;
}

export const pageAt = (url: string): SitePage | undefined => sites.get().pages[keyOf(url)];

const applies = (change: SiteChange, host: string, path: string, now: Ms): boolean =>
  change.host === host &&
  (change.path === '*' || change.path === path) &&
  (!change.until || change.until > now);

/** Oldest first: later changes build on earlier ones. */
export function changesOn(url: string, all: SiteChange[] = sites.get().changes): SiteChange[] {
  const { host, path } = placeOf(url);
  return all.filter((change) => applies(change, host, path, clock.now())).reverse();
}

export function useSite(url: string): { changes: SiteChange[]; page?: SitePage } {
  const { all, page } = sites.use((s) => ({ all: s.changes, page: s.pages[keyOf(url)] }));
  return { changes: changesOn(url, all), page };
}
