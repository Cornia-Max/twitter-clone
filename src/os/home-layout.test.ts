import { describe, expect, it } from 'vitest';
import { addToHome, findSpot, firstLayout, moveOnHome, PAGE_SIZE, removeFromHome } from './home-layout';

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
