import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { createSlice } from './slice';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Item {
  id: number;
  at: number;
}
const items = createSlice('test.react', () => ({ list: [] as Item[], other: 0 }), { persist: false });

/** Draws a component, changes the state, and says how often it was drawn. */
function drawn(select: () => unknown): number {
  let count = 0;
  const box = document.createElement('div');
  const root = createRoot(box);
  const Reader = (): null => {
    count++;
    select();
    return null;
  };
  act(() => root.render(<Reader />));
  act(() => items.set((s) => void s.list.push({ id: s.list.length, at: s.list.length })));
  act(() => items.set((s) => void s.other++));
  act(() => root.unmount());
  return count;
}

test('a selector that builds new things inside what it returns does not draw forever', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(drawn(() => items.use((s) => ({ even: s.list.filter(({ id }) => id % 2 === 0) })))).toBeLessThan(8);
  expect(quiet).not.toHaveBeenCalled();
  quiet.mockRestore();
});

test('ordering the list it returned in place does not draw forever either', () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const newestFirst = (): Item[] =>
    items.use((s) => Object.values(s.list).filter(({ id }) => id >= 0)).sort((a, b) => b.at - a.at);
  expect(drawn(newestFirst)).toBeLessThan(8);
  expect(quiet).not.toHaveBeenCalled();
  quiet.mockRestore();
});

test('a change elsewhere in the state does not draw again', () => {
  const list = vi.fn(() => items.use((s) => s.list));
  // First draw, one more item, and nothing for the other field.
  expect(drawn(list)).toBe(2);
});
