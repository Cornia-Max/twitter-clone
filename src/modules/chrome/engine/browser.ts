import { clock, DAY, useNow } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { hostOf, internalPage, NEW_TAB, queryOf } from './address';
import type { Id, Ms } from '@/contracts/common';

/** One page in the history of a tab. */
export interface Entry {
  url: string;
  title?: string;
  icon?: string;
}

export interface Tab {
  id: Id;
  entries: Entry[];
  index: number;
  incognito?: boolean;
  groupId?: Id;
  /** The tab a link was opened from: closing this one returns there. */
  openerId?: Id;
  createdAt: Ms;
  seenAt: Ms;
  /** Request the desktop site (or, in a wide window, the phone one). */
  desktop?: boolean;
  /** Page zoom in per cent. */
  zoom?: number;
}

export interface TabGroup {
  id: Id;
  name: string;
  colour: GroupColour;
}
export const GROUP_COLOURS = {
  grey: ['#5f6368', '#dadce0'],
  blue: ['#1a73e8', '#8ab4f8'],
  red: ['#d93025', '#f28b82'],
  yellow: ['#f9ab00', '#fdd663'],
  green: ['#188038', '#81c995'],
  pink: ['#d01884', '#ff8bcb'],
  purple: ['#a142f4', '#c58af9'],
  cyan: ['#007b83', '#78d9ec']
} as const;
export type GroupColour = keyof typeof GROUP_COLOURS;

export interface TabsState {
  tabs: Tab[];
  activeId: Id | null;
  incognitoId: Id | null;
  /** The incognito side is in front. */
  incognito: boolean;
  groups: Record<Id, TabGroup>;
  /** Recently closed, newest first. */
  closed: Tab[];
}

const MOST_ENTRIES = 50;

/* Pure functions on a draft, so the rules of tabs can be tested without a browser around them. */

export const currentEntry = (tab: Tab): Entry => tab.entries[tab.index];

export const visibleTabs = (s: TabsState, incognito = s.incognito): Tab[] =>
  s.tabs.filter((tab) => !!tab.incognito === incognito);

export const activeTab = (s: TabsState): Tab | undefined => {
  const id = s.incognito ? s.incognitoId : s.activeId;
  return s.tabs.find((tab) => tab.id === id);
};

export function activate(s: TabsState, id: Id, now: Ms): void {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return;
  tab.seenAt = now;
  s.incognito = !!tab.incognito;
  if (tab.incognito) s.incognitoId = id;
  else s.activeId = id;
}

export function addTab(
  s: TabsState,
  tab: { url: string; incognito?: boolean; background?: boolean; openerId?: Id },
  now: Ms
): Tab {
  const opener = s.tabs.find(({ id }) => id === tab.openerId);
  const made: Tab = {
    id: newId('tab'),
    entries: [{ url: tab.url }],
    index: 0,
    createdAt: now,
    seenAt: now,
    ...(tab.incognito && { incognito: true }),
    ...(opener && { openerId: opener.id }),
    ...(opener?.groupId && { groupId: opener.groupId })
  };
  // A link opens next to where it was, after its siblings; everything else goes to the end.
  let at = s.tabs.length;
  if (opener) {
    at = s.tabs.indexOf(opener) + 1;
    while (s.tabs[at]?.openerId === opener.id) at++;
  }
  s.tabs.splice(at, 0, made);
  if (!tab.background) activate(s, made.id, now);
  return made;
}

export function go(s: TabsState, id: Id, url: string, options: { replace?: boolean } = {}): void {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return;
  const here = currentEntry(tab);
  if (here.url === url) return;
  if (options.replace) {
    tab.entries[tab.index] = { url, ...(hostOf(url) === hostOf(here.url) && { icon: here.icon }) };
    return;
  }
  tab.entries = [...tab.entries.slice(0, tab.index + 1), { url }].slice(-MOST_ENTRIES);
  tab.index = tab.entries.length - 1;
}

export function step(s: TabsState, id: Id, delta: number): boolean {
  const tab = s.tabs.find((t) => t.id === id);
  const to = (tab?.index ?? 0) + delta;
  if (!tab || to < 0 || to >= tab.entries.length) return false;
  tab.index = to;
  return true;
}

export function removeTab(s: TabsState, id: Id, now: Ms): void {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab) return;
  const side = visibleTabs(s, !!tab.incognito);
  const at = side.indexOf(tab);
  s.tabs = s.tabs.filter((t) => t !== tab);
  if (!tab.incognito && internalPage(currentEntry(tab).url) !== 'newtab')
    s.closed = [tab, ...s.closed].slice(0, 25);
  if (tab.groupId && !s.tabs.some(({ groupId }) => groupId === tab.groupId)) delete s.groups[tab.groupId];
  const wasActive = (tab.incognito ? s.incognitoId : s.activeId) === id;
  if (!wasActive) return;
  const rest = side.filter((t) => t !== tab);
  const next = rest.find((t) => t.id === tab.openerId) ?? rest[Math.min(at, rest.length - 1)];
  if (tab.incognito) {
    s.incognitoId = next?.id ?? null;
    // The last incognito tab ends the session.
    if (!next) s.incognito = false;
  } else s.activeId = next?.id ?? null;
  if (next) next.seenAt = now;
}

export function reopen(s: TabsState, now: Ms, id = s.closed[0]?.id): Tab | undefined {
  const tab = s.closed.find((t) => t.id === id);
  if (!tab) return undefined;
  s.closed = s.closed.filter((t) => t !== tab);
  const back: Tab = { ...tab, groupId: tab.groupId && s.groups[tab.groupId] ? tab.groupId : undefined };
  s.tabs.push(back);
  activate(s, back.id, now);
  return back;
}

export function group(s: TabsState, ids: Id[], into?: Id): Id | undefined {
  const members = s.tabs.filter(({ id, incognito }) => ids.includes(id) && !incognito);
  if (!members.length) return undefined;
  const used = Object.values(s.groups).map(({ colour }) => colour);
  const colours = Object.keys(GROUP_COLOURS) as GroupColour[];
  const id = into && s.groups[into] ? into : newId('group');
  s.groups[id] ??= { id, name: '', colour: colours.find((c) => !used.includes(c)) ?? 'grey' };
  const left = new Set(members.map(({ groupId }) => groupId));
  for (const tab of members) tab.groupId = id;
  for (const old of left) if (old && !s.tabs.some(({ groupId }) => groupId === old)) delete s.groups[old];
  // Members of a group stand side by side.
  const first = s.tabs.findIndex(({ groupId }) => groupId === id);
  const inside = s.tabs.filter(({ groupId }) => groupId === id);
  const before = s.tabs.slice(0, first);
  s.tabs = [...before, ...inside, ...s.tabs.slice(first).filter((t) => !inside.includes(t))];
  return id;
}

export function ungroup(s: TabsState, id: Id): void {
  const tab = s.tabs.find((t) => t.id === id);
  if (!tab?.groupId) return;
  const old = tab.groupId;
  tab.groupId = undefined;
  if (!s.tabs.some(({ groupId }) => groupId === old)) delete s.groups[old];
}

export const tabTitle = (tab: Tab): string => {
  const { url, title } = currentEntry(tab);
  const page = internalPage(url);
  if (page === 'newtab') return tab.incognito ? 'New Incognito tab' : 'New tab';
  if (page) return page[0].toUpperCase() + page.slice(1);
  const query = queryOf(url);
  return title || (query ? `${query} - Google Search` : hostOf(url));
};

/** Tabs whose page is kept alive: the one in front and the few looked at last. */
export function mountedTabs(s: TabsState, limit = 4): Id[] {
  const front = activeTab(s)?.id;
  return s.tabs
    .toSorted((a, b) => Number(b.id === front) - Number(a.id === front) || b.seenAt - a.seenAt)
    .slice(0, limit)
    .map(({ id }) => id);
}

/* ------------------------------------------------------ slices --------------------------------------------------- */

export const tabs = createSlice<TabsState>(
  'chrome_tabs',
  () => ({ tabs: [], activeId: null, incognitoId: null, incognito: false, groups: {}, closed: [] }),
  {
    // Incognito leaves no trace: its tabs are never written to disk.
    compact: (s) => ({
      ...s,
      tabs: s.tabs.filter(({ incognito }) => !incognito).slice(-120),
      incognito: false,
      incognitoId: null
    })
  }
);

export interface Visit {
  id: Id;
  url: string;
  title: string;
  icon?: string;
  at: Ms;
}
export interface Bookmark {
  id: Id;
  url: string;
  title: string;
  folder: string;
  at: Ms;
}
export interface Download {
  id: Id;
  url: string;
  name: string;
  path: string;
  mime: string;
  sizeBytes: number;
  at: Ms;
  status: 'running' | 'done' | 'failed';
  error?: string;
}

export const MOBILE_BOOKMARKS = 'Mobile bookmarks';
export const BAR = 'Bookmarks bar';

export const library = createSlice(
  'chrome_library',
  () => ({
    /** Newest first. */
    history: [] as Visit[],
    bookmarks: [] as Bookmark[],
    folders: [BAR, MOBILE_BOOKMARKS] as string[],
    downloads: [] as Download[],
    /** Tiles of the new tab page the player added or took away. */
    pinned: [] as { url: string; title: string }[],
    hiddenTiles: [] as string[],
    /** Stories and sources the player does not want in Discover. */
    hiddenStories: [] as string[],
    hiddenSources: [] as string[],
    likedStories: [] as string[],
    showDiscover: true,
    homeButton: true,
    bookmarksBar: true,
    neverTranslate: [] as string[]
  }),
  {
    compact: (s) => ({
      ...s,
      history: s.history.slice(0, 3000),
      downloads: s.downloads.slice(0, 300),
      hiddenStories: s.hiddenStories.slice(-300),
      likedStories: s.likedStories.slice(-300)
    })
  }
);

/* ------------------------------------------------------ actions -------------------------------------------------- */

export function openTab(
  url = NEW_TAB,
  options: { incognito?: boolean; background?: boolean; openerId?: Id } = {}
): Id {
  let id = '';
  tabs.set((s) => {
    const incognito = options.incognito ?? s.incognito;
    id = addTab(s, { url, ...options, incognito }, clock.now()).id;
  });
  return id;
}

export const showTab = (id: Id): void => tabs.set((s) => activate(s, id, clock.now()));
export const closeTab = (id: Id): void => tabs.set((s) => removeTab(s, id, clock.now()));
export const reopenTab = (id?: Id): void => tabs.set((s) => void reopen(s, clock.now(), id));
export const visit = (id: Id, url: string, options?: { replace?: boolean }): void =>
  tabs.set((s) => go(s, id, url, options));
export function move(id: Id, delta: number): boolean {
  let moved = false;
  tabs.set((s) => void (moved = step(s, id, delta)));
  return moved;
}
export const patchTab = (id: Id, patch: Partial<Pick<Tab, 'desktop' | 'zoom'>>): void =>
  tabs.set((s) => {
    const tab = s.tabs.find((t) => t.id === id);
    if (tab) Object.assign(tab, patch);
  });

/** Chrome opens with whatever was open; the very first time, and after the last tab was closed, with a new tab. */
export function ensureTab(): void {
  if (!activeTab(tabs.get())) openTab(NEW_TAB, { incognito: false });
}

/** The page each tab last counted as a visit. A page says what it is called more than once. */
const counted = new Map<Id, string>();

/** A page has arrived: its title, icon and place in the history. */
export function arrived(tabId: Id, page: { url: string; title: string; icon?: string }): void {
  const tab = tabs.get().tabs.find((t) => t.id === tabId);
  if (!tab) return;
  const here = currentEntry(tab);
  if (here.url !== page.url) return;
  if (here.title !== page.title || (page.icon && here.icon !== page.icon))
    tabs.set((s) => {
      const target = s.tabs.find((t) => t.id === tabId);
      if (target) Object.assign(currentEntry(target), { title: page.title, icon: page.icon ?? here.icon });
    });
  if (tab.incognito || internalPage(page.url)) return;
  const key = `${tab.index} ${page.url}`;
  const again = counted.get(tabId) === key;
  counted.set(tabId, key);
  library.set((s) => {
    const day = new Date(clock.now()).setHours(0, 0, 0, 0);
    const known = s.history.find((visit) => visit.url === page.url && visit.at >= day);
    if (again) {
      // The same visit under a better title. When it is gone, the player has deleted it.
      if (known) Object.assign(known, page);
      return;
    }
    s.history = [
      { id: newId('visit'), ...page, at: clock.now() },
      ...s.history.filter((visit) => visit !== known)
    ];
  });
}

export function forget(match: (visit: Visit) => boolean): void {
  library.set((s) => void (s.history = s.history.filter((visit) => !match(visit))));
}

export const isBookmarked = (url: string, all = library.get().bookmarks): Bookmark | undefined =>
  all.find((b) => b.url === url);

export function addBookmark(page: { url: string; title: string }, folder = MOBILE_BOOKMARKS): Bookmark {
  const known = isBookmarked(page.url);
  if (known) return known;
  const made: Bookmark = { ...page, id: newId('bm'), folder, at: clock.now() };
  library.set((s) => void s.bookmarks.push(made));
  return made;
}
export const removeBookmark = (id: Id): void =>
  library.set((s) => void (s.bookmarks = s.bookmarks.filter((b) => b.id !== id)));
export const changeBookmark = (id: Id, patch: Partial<Pick<Bookmark, 'url' | 'title' | 'folder'>>): void =>
  library.set((s) => {
    const target = s.bookmarks.find((b) => b.id === id);
    if (target) Object.assign(target, patch);
  });

/** Sites the player goes to most, each once, the most recent visits counting most. */
export function mostVisited(history: Visit[], now: Ms, hidden: string[] = [], limit = 8): Visit[] {
  const scores = new Map<string, { score: number; visit: Visit }>();
  for (const visit of history) {
    const host = hostOf(visit.url);
    if (!host || queryOf(visit.url) !== null || hidden.includes(host)) continue;
    const known = scores.get(host);
    const score = 0.5 ** ((now - visit.at) / (10 * DAY));
    if (!known) scores.set(host, { score, visit: { ...visit, url: new URL(visit.url).origin + '/' } });
    else known.score += score;
  }
  return [...scores.values()]
    .filter(({ score }) => score > 0.2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ visit }) => visit);
}

export const useMinute = (): Ms => useNow(60_000);

/** Puts a tab where another one is (dragging along the strip). */
export const placeTab = (id: Id, overId: Id): void =>
  tabs.set((s) => {
    const from = s.tabs.findIndex((t) => t.id === id);
    const to = s.tabs.findIndex((t) => t.id === overId);
    if (from < 0 || to < 0 || from === to || s.tabs[from].groupId !== s.tabs[to].groupId) return;
    const [tab] = s.tabs.splice(from, 1);
    s.tabs.splice(to, 0, tab);
  });
