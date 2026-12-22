import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isOutdated } from './updates';

const answer = (status: number) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ status }))
  );

beforeEach(() => void Object.assign(window, { __NEXT_DATA__: { buildId: 'abc' } }));
afterEach(() => vi.unstubAllGlobals());

it('knows that the site has moved on when its files are gone, and only then', async () => {
  answer(404);
  expect(await isOutdated()).toBe(true);
  expect(fetch).toHaveBeenCalledWith('/_next/static/abc/_buildManifest.js', expect.anything());
  answer(200);
  expect(await isOutdated()).toBe(false);
  answer(503);
  expect(await isOutdated()).toBe(false);
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('offline')));
  expect(await isOutdated()).toBe(false);
});
