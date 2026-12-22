import { describe, expect, it } from 'vitest';
import {
  addToHome,
  addToMain,
  findSpot,
  firstLayout,
  joinOnHome,
  moveOnHome,
  occupied,
  PAGE_SIZE,
  removeFromHome
} from './home-layout';

const ids = (n: number, prefix = 'a'): string[] => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
const count = (layout: { dock: string[]; pages: string[][] }): number =>
  [...layout.dock, ...layout.pages.flat()].filter(Boolean).length;

describe('home layout', () => {
  it('starts with a full dock, two rows at the bottom and the rest on page two', () => {
    const layout = firstLayout(ids(5, 'd'), ids(14));
    expect(layout.dock).toEqual(ids(5, 'd'));
    expect(findSpot(layout, 'a0')).toEqual({ area: 'page', page: 0, cell: 15 });
    expect(layout.pages[1]).toEqual(['a10', 'a11', 'a12', 'a13']);
  });

  it('survives having no apps at all', () => {
    expect(firstLayout([], [])).toEqual({ dock: [], pages: [[]] });
  });

  it('adds new apps after the main page and opens pages as they fill up', () => {
    let layout = firstLayout(['d'], ['a']);
    for (const id of ids(PAGE_SIZE + 1, 'n')) layout = addToHome(layout, id);
    expect(layout.pages).toHaveLength(3);
    expect(layout.pages[2]).toEqual([`n${PAGE_SIZE}`]);
    expect(addToHome(layout, 'n3')).toBe(layout);
  });

  it('finds room on the main page without moving anything', () => {
    const layout = firstLayout(['d'], ids(10));
    const added = addToMain(layout, 'company');
    expect(findSpot(added, 'company')).toEqual({ area: 'page', page: 0, cell: 10 });
    expect(removeFromHome(added, 'company')).toEqual(layout);
    const full = { dock: [], pages: [[...ids(5, '').map(() => ''), ...ids(20)]] };
    expect(findSpot(addToMain(full, 'company'), 'company')).toEqual({ area: 'page', page: 1, cell: 0 });
  });

  it('leaves a gap behind instead of shuffling the other icons', () => {
    const layout = { dock: [], pages: [[], ['a', 'b', 'c']] };
    expect(moveOnHome(layout, 'a', { area: 'page', page: 1, cell: 7 }).pages[1]).toEqual([
      '',
      'b',
      'c',
      '',
      '',
      '',
      '',
      'a'
    ]);
    expect(removeFromHome(layout, 'b').pages[1]).toEqual(['a', '', 'c']);
  });

  it('swaps two icons on a page and drops empty trailing pages', () => {
    const layout = { dock: [], pages: [[], ['a', 'b'], ['c']] };
    const swapped = moveOnHome(layout, 'c', { area: 'page', page: 1, cell: 0 });
    expect(swapped.pages).toEqual([[], ['c', 'b'], ['a']]);
    const moved = moveOnHome(layout, 'c', { area: 'page', page: 1, cell: 2 });
    expect(moved.pages).toEqual([[], ['a', 'b', 'c']]);
  });

  it('never loses an app when a full dock receives one', () => {
    const layout = { dock: ids(5, 'd'), pages: [['a']] };
    const fromPage = moveOnHome(layout, 'a', { area: 'dock', index: 2 });
    expect(fromPage.dock).toEqual(['d0', 'd1', 'a', 'd3', 'd4']);
    expect(fromPage.pages).toEqual([['d2']]);
    const fromDrawer = moveOnHome(layout, 'new', { area: 'dock', index: 0 });
    expect(count(fromDrawer)).toBe(7);
  });

  it('pushes an icon aside when something comes in from the drawer', () => {
    const full = { dock: [], pages: [[], ids(PAGE_SIZE)] };
    const layout = moveOnHome(full, 'new', { area: 'page', page: 1, cell: 4 });
    expect(findSpot(layout, 'new')).toEqual({ area: 'page', page: 1, cell: 4 });
    expect(count(layout)).toBe(PAGE_SIZE + 1);
    expect(findSpot(layout, 'a4')).toEqual({ area: 'page', page: 2, cell: 0 });
  });

  it('keeps the row of At a Glance free', () => {
    const layout = { dock: ['d'], pages: [[]] };
    expect(moveOnHome(layout, 'd', { area: 'page', page: 0, cell: 3 })).toBe(layout);
  });
});

describe('folders', () => {
  const fresh = { id: 'folder:1', name: 'Social' };
  const layout = { dock: ['d'], pages: [[], ['a', 'b', 'c']] };
  const two = joinOnHome(layout, 'c', 'a', fresh);

  it('are made of an app dropped on another one, and take more', () => {
    expect(two.pages[1]).toEqual(['folder:1', 'b']);
    expect(two.folders).toEqual({ 'folder:1': { name: 'Social', apps: ['a', 'c'] } });
    const three = joinOnHome(two, 'b', 'folder:1', { id: 'folder:2', name: '' });
    expect(three.folders?.['folder:1'].apps).toEqual(['a', 'c', 'b']);
    expect(addToHome(three, 'b')).toBe(three);
    expect(moveOnHome(three, 'folder:1', { area: 'dock', index: 0 }).dock).toEqual(['folder:1', 'd']);
  });

  it('fall apart when one app is left', () => {
    const one = moveOnHome(two, 'c', { area: 'page', page: 1, cell: 4 });
    expect(one.pages[1]).toEqual(['a', 'b', '', '', 'c']);
    expect(one.folders).toEqual({});
    expect(removeFromHome(two, 'a').pages[1]).toEqual(['c', 'b']);
  });
});

describe('widgets', () => {
  it('take their whole area and push icons aside, but not each other', () => {
    const layout = { dock: [], pages: [[], ['a', 'b', 'c', 'd', 'e', 'f']] };
    const placed = moveOnHome(layout, 'widget:clock', { area: 'page', page: 1, cell: 0 });
    expect(findSpot(placed, 'widget:clock')).toEqual({ area: 'page', page: 1, cell: 0 });
    expect([...occupied(placed.pages[1]).values()].filter((id) => id === 'widget:clock')).toHaveLength(4);
    expect(count(placed)).toBe(7);
    for (const id of ['a', 'b', 'f']) expect(findSpot(placed, id)).not.toBeNull();
    expect(moveOnHome(placed, 'c', { area: 'page', page: 1, cell: 1 })).toBe(placed);
    expect(moveOnHome(placed, 'widget:clock', { area: 'page', page: 1, cell: 4 })).toBe(placed);
    expect(addToHome(placed, 'widget:calendar').pages.flat()).toContain('widget:calendar');
  });

  it('keep free of the row of At a Glance', () => {
    const layout = addToHome({ dock: [], pages: [[]] }, 'widget:weather', 0);
    expect(findSpot(layout, 'widget:weather')).toEqual({ area: 'page', page: 0, cell: 5 });
  });
});
