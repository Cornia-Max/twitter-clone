import { afterEach, expect, test, vi } from 'vitest';
import { restScreens, whileSeen } from './rest';
import { createSlice } from './slice';

let wake: (() => void) | undefined;
afterEach(() => wake?.());

test('what is covered is drawn once, when it can be seen again; the cover follows every step', () => {
  const app = createSlice('rest.app', () => ({ n: 0 }), { persist: false });
  const cover = createSlice('rest.cover', () => ({ n: 0 }), { persist: false });
  const [behind, gone, top] = [vi.fn(), vi.fn(), vi.fn()];
  whileSeen(app.name, app.subscribe, behind);
  const close = whileSeen(app.name, app.subscribe, gone);
  whileSeen(cover.name, cover.subscribe, top);
  wake = restScreens([cover.name]);
  for (let i = 0; i < 5; i++) app.set((s) => void s.n++);
  cover.set((s) => void s.n++);
  close();
  expect([behind, gone, top].map((redraw) => redraw.mock.calls.length)).toEqual([0, 0, 1]);
  wake();
  expect([behind, gone].map((redraw) => redraw.mock.calls.length)).toEqual([1, 0]);
  app.set((s) => void s.n++);
  expect(behind).toHaveBeenCalledTimes(2);
});
