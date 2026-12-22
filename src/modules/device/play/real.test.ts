import { expect, it } from 'vitest';
import { topApps } from './catalogue';
import { withCounts } from './real';
import type { StoreApp } from './catalogue';

const app = (id: string, downloads: string): StoreApp =>
  ({
    id,
    name: id,
    store: { developer: 'Acme', category: 'Tools', rating: 4.6, reviews: '3.1K', downloads, summary: '' }
  }) as unknown as StoreApp;

it('shows no number that was not read from the real store', () => {
  const { store } = withCounts(app('huggingface', '100K+'), {});
  expect([store.rating, store.reviews, store.downloads]).toEqual([undefined, undefined, undefined]);
  const read = withCounts(app('gofundme', '1M+'), {
    gofundme: { rating: 4.593, ratings: 82_984, downloads: '5M+', at: 1 }
  });
  expect(read.store).toMatchObject({ rating: 4.6, reviews: '83K reviews', downloads: '5M+' });
});

it('keeps the order of the lists while numbers are still being read', () => {
  const apps = [app('small', '10K+'), app('big', '1B+')].map((one) => withCounts(one, {}));
  expect(topApps(apps).map(({ id }) => id)).toEqual(['big', 'small']);
});
