/** Pure rules for what sits where on the home screen. Empty cells are '' so icons stay where they were put. */

export const COLUMNS = 5;
export const ROWS = 5;
export const PAGE_SIZE = COLUMNS * ROWS;
export const DOCK_SIZE = 5;

export interface HomeLayout {
  dock: string[];
  pages: string[][];
}
export type Spot = { area: 'dock'; index: number } | { area: 'page'; page: number; cell: number };

const EMPTY = '';
/** At a Glance fills the top row of the main page. */
export const isReserved = (page: number, cell: number): boolean => page === 0 && cell < COLUMNS;
const at = (page: string[] | undefined, cell: number): string => page?.[cell] || EMPTY;

const trimPage = (page: string[]): string[] => {
  let end = page.length;
  while (end && !page[end - 1]) end -= 1;
  return page.slice(0, end);
};
const tidy = ({ dock, pages }: HomeLayout): HomeLayout => {
  const kept = pages.map(trimPage);
  while (kept.length > 1 && !kept[kept.length - 1].length) kept.pop();
  return { dock: dock.filter(Boolean).slice(0, DOCK_SIZE), pages: kept.length ? kept : [[]] };
};
const withCell = (pages: string[][], page: number, cell: number, id: string): string[][] => {
  const next = pages.map((p) => [...p]);
  while (next.length <= page) next.push([]);
  while (next[page].length <= cell) next[page].push(EMPTY);
  next[page][cell] = id;
  return next;
};

export function findSpot({ dock, pages }: HomeLayout, id: string): Spot | null {
  const index = dock.indexOf(id);
  if (index >= 0) return { area: 'dock', index };
  for (const [page, cells] of pages.entries()) {
    const cell = cells.indexOf(id);
    if (cell >= 0) return { area: 'page', page, cell };
  }
  return null;
}

export function removeFromHome(layout: HomeLayout, id: string): HomeLayout {
  return tidy({
    dock: layout.dock.filter((other) => other !== id),
    pages: layout.pages.map((page) => page.map((other) => (other === id ? EMPTY : other)))
  });
}

/** Where Android puts a new icon: the first free cell, leaving the main page as the player arranged it if there are more. */
export function addToHome(layout: HomeLayout, id: string): HomeLayout {
  if (findSpot(layout, id)) return layout;
  for (let page = Math.min(1, layout.pages.length); ; page += 1)
    for (let cell = 0; cell < PAGE_SIZE; cell += 1)
      if (!isReserved(page, cell) && !at(layout.pages[page], cell))
        return tidy({ ...layout, pages: withCell(layout.pages, page, cell, id) });
}

/** Drops an icon. Whatever is already there swaps places with it, or moves to the nearest free cell. */
export function moveOnHome(layout: HomeLayout, id: string, to: Spot): HomeLayout {
  const from = findSpot(layout, id);
  const bare = {
    dock: layout.dock.filter((other) => other !== id),
    pages: layout.pages.map((page) => page.map((other) => (other === id ? EMPTY : other)))
  };

  if (to.area === 'dock') {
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
        : addToHome(swapped, evicted)
    );
  }

  if (to.page < 0 || to.cell < 0 || to.cell >= PAGE_SIZE || isReserved(to.page, to.cell)) return layout;
  const occupant = at(bare.pages[to.page], to.cell);
  const pages = withCell(bare.pages, to.page, to.cell, id);
  if (!occupant) return tidy({ ...bare, pages });
  if (from?.area === 'page') return tidy({ ...bare, pages: withCell(pages, from.page, from.cell, occupant) });

  const nearest = Array.from({ length: PAGE_SIZE }, (_, cell) => cell)
    .filter((cell) => !isReserved(to.page, cell) && !at(pages[to.page], cell))
    .sort((a, b) => Math.abs(a - to.cell) - Math.abs(b - to.cell))[0];
  return nearest === undefined
    ? addToHome({ ...bare, pages }, occupant)
    : tidy({ ...bare, pages: withCell(pages, to.page, nearest, occupant) });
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
