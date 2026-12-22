import { describe, expect, it } from 'vitest';
import { DAY } from '@/kernel/clock';
import {
  activate,
  activeTab,
  addTab,
  currentEntry,
  go,
  group,
  mostVisited,
  mountedTabs,
  removeTab,
  reopen,
  step,
  tabTitle,
  ungroup,
  visibleTabs
} from './browser';
import type { TabsState } from './browser';

const empty = (): TabsState => ({
  tabs: [],
  activeId: null,
  incognitoId: null,
  incognito: false,
  groups: {},
  closed: []
});
const urls = (s: TabsState): string[] => s.tabs.map((t) => currentEntry(t).url);

describe('tabs', () => {
  it('keeps a history per tab and forgets the way forward after a new turn', () => {
    const s = empty();
    const { id } = addTab(s, { url: 'https://a.com/' }, 1);
    go(s, id, 'https://b.com/');
    go(s, id, 'https://b.com/');
    go(s, id, 'https://c.com/');
    expect(activeTab(s)!.entries).toHaveLength(3);
    expect(step(s, id, -2)).toBe(true);
    expect(currentEntry(activeTab(s)!).url).toBe('https://a.com/');
    expect(step(s, id, -1)).toBe(false);
    go(s, id, 'https://d.com/');
    expect(activeTab(s)!.entries.map(({ url }) => url)).toEqual(['https://a.com/', 'https://d.com/']);
    expect(step(s, id, 1)).toBe(false);
    go(s, id, 'https://d.com/x', { replace: true });
    expect(activeTab(s)!.entries).toHaveLength(2);
  });

  it('opens links next to their opener and returns there', () => {
    const s = empty();
    const a = addTab(s, { url: 'https://a.com/' }, 1);
    addTab(s, { url: 'https://z.com/' }, 2);
    activate(s, a.id, 3);
    addTab(s, { url: 'https://a.com/1', openerId: a.id, background: true }, 4);
    const two = addTab(s, { url: 'https://a.com/2', openerId: a.id }, 5);
    expect(urls(s)).toEqual(['https://a.com/', 'https://a.com/1', 'https://a.com/2', 'https://z.com/']);
    expect(activeTab(s)!.id).toBe(two.id);
    removeTab(s, two.id, 6);
    expect(activeTab(s)!.id).toBe(a.id);
    expect(reopen(s, 7)!.id).toBe(two.id);
    expect(activeTab(s)!.id).toBe(two.id);
  });

  it('keeps incognito apart and ends it with its last tab', () => {
    const s = empty();
    const normal = addTab(s, { url: 'https://a.com/' }, 1);
    const secret = addTab(s, { url: 'https://s.com/', incognito: true }, 2);
    expect(visibleTabs(s)).toEqual([secret]);
    removeTab(s, secret.id, 3);
    expect(s.incognito).toBe(false);
    expect(activeTab(s)!.id).toBe(normal.id);
    expect(s.closed).toEqual([]);
  });

  it('moves members of a group together and drops empty groups', () => {
    const s = empty();
    const [a, b, c] = ['a', 'b', 'c'].map((x, i) => addTab(s, { url: `https://${x}.com/` }, i));
    const id = group(s, [a.id, c.id])!;
    expect(urls(s)).toEqual(['https://a.com/', 'https://c.com/', 'https://b.com/']);
    const child = addTab(s, { url: 'https://a.com/x', openerId: a.id }, 9);
    expect(child.groupId).toBe(id);
    for (const tab of [a, c, child]) ungroup(s, tab.id);
    expect(s.groups).toEqual({});
    expect(b.groupId).toBeUndefined();
  });

  it('keeps only a few pages alive, the front one first', () => {
    const s = empty();
    const all = [1, 2, 3, 4, 5, 6].map((n) => addTab(s, { url: `https://${n}.com/` }, n));
    activate(s, all[0].id, 10);
    expect(mountedTabs(s, 3)).toEqual([all[0].id, all[5].id, all[4].id]);
  });

  it('names tabs by title, search or host', () => {
    const s = empty();
    const tab = addTab(s, { url: 'https://www.google.com/search?q=llama+4' }, 1);
    expect(tabTitle(tab)).toBe('llama 4 - Google Search');
    go(s, tab.id, 'https://www.runpod.io/pricing');
    expect(tabTitle(tab)).toBe('runpod.io');
  });
});

it('ranks the most visited sites by recent use', () => {
  const now = 100 * DAY;
  const visit = (url: string, days: number) => ({ id: url + days, url, title: url, at: now - days * DAY });
  const top = mostVisited(
    [
      visit('https://news.example/a', 0),
      visit('https://old.example/', 60),
      visit('https://old.example/', 61),
      visit('https://news.example/b', 1),
      visit('https://www.google.com/search?q=x', 0),
      visit('https://hub.example/', 0),
      visit('https://gone.example/', 0)
    ],
    now,
    ['gone.example']
  );
  expect(top.map(({ url }) => url)).toEqual(['https://news.example/', 'https://hub.example/']);
});
