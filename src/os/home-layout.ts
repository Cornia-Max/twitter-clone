/**
 * Pure rules for what sits where on the home screen. Empty cells are '' so things stay where they were put. A cell holds
 * an app id, a folder ('folder:…') or a widget ('widget:…', in its upper left cell).
 */

export const COLUMNS = 5;
export const ROWS = 5;
export const PAGE_SIZE = COLUMNS * ROWS;
export const DOCK_SIZE = 5;

export interface Folder {
  name: string;
  apps: string[];
}
export interface HomeLayout {
  dock: string[];
  pages: string[][];
  folders?: Record<string, Folder>;
}
export type Spot = { area: 'dock'; index: number } | { area: 'page'; page: number; cell: number };

/** Columns and rows of the widgets there are. */
export const WIDGETS = {
  'widget:clock': { name: 'Clock', w: 2, h: 2 },
  'widget:weather': { name: 'Weather', w: 2, h: 2 },
  'widget:calendar': { name: 'Calendar', w: 3, h: 2 }
} as const;
export type WidgetId = keyof typeof WIDGETS;
export const isWidget = (id: string): id is WidgetId => id in WIDGETS;
export const isFolder = (id: string): boolean => id.startsWith('folder:');
export const sizeOf = (id: string): { w: number; h: number } => (isWidget(id) ? WIDGETS[id] : { w: 1, h: 1 });

const EMPTY = '';
/** At a Glance fills the top row of the main page. */
export const isReserved = (page: number, cell: number): boolean => page === 0 && cell < COLUMNS;

/** The cells something fills when its upper left corner is on `cell`; null when it would stick out. */
export function cellsFor(id: string, cell: number): number[] | null {
  const { w, h } = sizeOf(id);
  const column = cell % COLUMNS;
  const row = Math.floor(cell / COLUMNS);
  if (cell < 0 || column + w > COLUMNS || row + h > ROWS) return null;
  return Array.from({ length: w * h }, (_, i) => cell + (i % w) + Math.floor(i / w) * COLUMNS);
}
/** What fills which cell of a page, counting the whole area of a widget. */
export function occupied(page: string[] = []): Map<number, string> {
  const taken = new Map<number, string>();
  for (const [cell, id] of page.entries())
    if (id) for (const each of cellsFor(id, cell) ?? [cell]) taken.set(each, id);
  return taken;
}
function fits({ pages }: HomeLayout, id: string, page: number, cell: number): boolean {
  const taken = occupied(pages[page]);
  return Boolean(cellsFor(id, cell)?.every((each) => !isReserved(page, each) && !taken.has(each)));
}

const trimPage = (page: string[]): string[] => {
  let end = page.length;
  while (end && !page[end - 1]) end -= 1;
  return page.slice(0, end);
};
/** A folder with one app left is that app again, and one without any is gone. */
function unfold({ dock, pages, folders }: HomeLayout): HomeLayout {
  if (!folders) return { dock, pages };
  const real = (id: string): string => {
    if (!isFolder(id)) return id;
    const apps = folders[id]?.apps ?? [];
    return apps.length > 1 ? id : (apps[0] ?? EMPTY);
  };
  const next = { dock: dock.map(real), pages: pages.map((page) => page.map(real)) };
  const shown = new Set([...next.dock, ...next.pages.flat()]);
  return { ...next, folders: Object.fromEntries(Object.entries(folders).filter(([id]) => shown.has(id))) };
}
const tidy = (layout: HomeLayout): HomeLayout => {
  const { dock, pages, folders } = unfold(layout);
  const kept = pages.map(trimPage);
  while (kept.length > 1 && !kept[kept.length - 1].length) kept.pop();
  return {
    dock: dock.filter(Boolean).slice(0, DOCK_SIZE),
    pages: kept.length ? kept : [[]],
    ...(folders && { folders })
  };
};
const withCell = (pages: string[][], page: number, cell: number, id: string): string[][] => {
  const next = pages.map((p) => [...p]);
  while (next.length <= page) next.push([]);
  while (next[page].length <= cell) next[page].push(EMPTY);
  next[page][cell] = id;
  return next;
};
/** Without this icon, folder or widget; an app also leaves the folder it is in. */
const without = ({ dock, pages, folders }: HomeLayout, id: string): HomeLayout => ({
  dock: dock.filter((other) => other !== id),
  pages: pages.map((page) => page.map((other) => (other === id ? EMPTY : other))),
  ...(folders && {
    folders: Object.fromEntries(
      Object.entries(folders).map(([key, folder]) => [
        key,
        folder.apps.includes(id) ? { ...folder, apps: folder.apps.filter((app) => app !== id) } : folder
      ])
    )
  })
});

export function findSpot({ dock, pages }: HomeLayout, id: string): Spot | null {
  const index = dock.indexOf(id);
  if (index >= 0) return { area: 'dock', index };
  for (const [page, cells] of pages.entries()) {
    const cell = cells.indexOf(id);
    if (cell >= 0) return { area: 'page', page, cell };
  }
  return null;
}
export const folderOf = ({ folders = {} }: HomeLayout, app: string): string | undefined =>
  Object.keys(folders).find((id) => folders[id].apps.includes(app));

export const removeFromHome = (layout: HomeLayout, id: string): HomeLayout => tidy(without(layout, id));

/** In the first place it fits. */
function place(layout: HomeLayout, id: string, from = Math.min(1, layout.pages.length)): HomeLayout {
  for (let page = from; ; page += 1)
    for (let cell = 0; cell < PAGE_SIZE; cell += 1)
      if (fits(layout, id, page, cell)) return { ...layout, pages: withCell(layout.pages, page, cell, id) };
}

/** Where Android puts something new: the first free place, leaving the main page as the player arranged it. */
export const addToHome = (layout: HomeLayout, id: string, from?: number): HomeLayout =>
  findSpot(layout, id) || folderOf(layout, id) ? layout : tidy(place(layout, id, from));

/**
 * For an app the world gets later and that belongs in sight: the main page, right above what is already at the bottom
 * there, so nothing has to move. A full page sends it to where other new icons go.
 */
export function addToMain(layout: HomeLayout, id: string): HomeLayout {
  if (findSpot(layout, id) || folderOf(layout, id)) return layout;
  for (let row = ROWS - 1; row >= 0; row -= 1)
    for (let cell = row * COLUMNS; cell < (row + 1) * COLUMNS; cell += 1)
      if (fits(layout, id, 0, cell)) return tidy({ ...layout, pages: withCell(layout.pages, 0, cell, id) });
  return addToHome(layout, id);
}

/** Drops something. An icon that is already there swaps places with it, or moves to the nearest free cell. */
export function moveOnHome(layout: HomeLayout, id: string, to: Spot): HomeLayout {
  const from = findSpot(layout, id);
  const bare = without(layout, id);

  if (to.area === 'dock') {
    if (isWidget(id)) return layout;
    if (bare.dock.length < DOCK_SIZE) {
      const dock = [...bare.dock];
      dock.splice(Math.max(0, Math.min(to.index, dock.length)), 0, id);
      return tidy({ ...bare, dock });
    }
    const index = Math.max(0, Math.min(to.index, DOCK_SIZE - 1));
    const evicted = bare.dock[index];
    const swapped = { ...bare, dock: bare.dock.map((other, i) => (i === index ? id : other)) };
    return tidy(
      from?.area === 'page'
        ? { ...swapped, pages: withCell(swapped.pages, from.page, from.cell, evicted) }
        : place(swapped, evicted)
    );
  }

  const area = cellsFor(id, to.cell);
  if (to.page < 0 || !area || area.some((cell) => isReserved(to.page, cell))) return layout;
  if (fits(bare, id, to.page, to.cell))
    return tidy({ ...bare, pages: withCell(bare.pages, to.page, to.cell, id) });
  const taken = occupied(bare.pages[to.page]);
  const inTheWay = [...new Set(area.flatMap((cell) => taken.get(cell) ?? []))];
  // Widgets stay where they are until they are moved themselves.
  if (inTheWay.some(isWidget)) return layout;

  let next: HomeLayout = {
    ...bare,
    pages: bare.pages.map((page) => page.map((other) => (inTheWay.includes(other) ? EMPTY : other)))
  };
  next = { ...next, pages: withCell(next.pages, to.page, to.cell, id) };
  for (const other of inTheWay) {
    const start = taken.size ? bare.pages[to.page].indexOf(other) : to.cell;
    if (inTheWay.length === 1 && from?.area === 'page' && !isWidget(id)) {
      next = { ...next, pages: withCell(next.pages, from.page, from.cell, other) };
      continue;
    }
    const nearest = Array.from({ length: PAGE_SIZE }, (_, cell) => cell)
      .filter((cell) => fits(next, other, to.page, cell))
      .sort((a, b) => Math.abs(a - start) - Math.abs(b - start))[0];
    next =
      nearest === undefined
        ? place(next, other)
        : { ...next, pages: withCell(next.pages, to.page, nearest, other) };
  }
  return tidy(next);
}

/** An app dropped on another one makes a folder of the two; dropped on a folder it goes in. */
export function joinOnHome(
  layout: HomeLayout,
  app: string,
  onto: string,
  fresh: { id: string; name: string }
): HomeLayout {
  if (app === onto || isWidget(app) || isWidget(onto) || isFolder(app) || !findSpot(layout, onto))
    return layout;
  const bare = { ...without(layout, app), folders: without({ folders: {}, ...layout }, app).folders ?? {} };
  if (isFolder(onto)) {
    const folder = bare.folders[onto];
    return tidy({
      ...bare,
      folders: { ...bare.folders, [onto]: { ...folder, apps: [...folder.apps, app] } }
    });
  }
  const swap = (id: string): string => (id === onto ? fresh.id : id);
  return tidy({
    dock: bare.dock.map(swap),
    pages: bare.pages.map((page) => page.map(swap)),
    folders: { ...bare.folders, [fresh.id]: { name: fresh.name, apps: [onto, app] } }
  });
}

/** A new phone: dock, two tidy rows above it on the main page, everything else on the next pages. */
export function firstLayout(dock: string[], others: string[]): HomeLayout {
  const pinned = dock.slice(0, DOCK_SIZE);
  const rest = [...dock.slice(DOCK_SIZE), ...others];
  const main = rest.slice(0, 2 * COLUMNS);
  const lead = PAGE_SIZE - Math.ceil(main.length / COLUMNS) * COLUMNS;
  const pages = [[...Array<string>(main.length ? lead : 0).fill(EMPTY), ...main]];
  for (let i = main.length; i < rest.length; i += PAGE_SIZE) pages.push(rest.slice(i, i + PAGE_SIZE));
  return tidy({ dock: pinned, pages });
}
