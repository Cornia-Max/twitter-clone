import { expect, it, vi } from 'vitest';
import { mirror } from '@/mirror';
import { topApps } from './catalogue';
import { abroad, appOfPackage, packageIn, searchAbroad, withCounts } from './real';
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

it('knows an app by the package of the real store', () => {
  expect(appOfPackage('com.google.android.youtube')).toBe('youtube');
  expect(appOfPackage('com.king.candycrushsaga')).toBeUndefined();
  expect(packageIn('https://play.google.com/store/apps/details?hl=en&id=com.duolingo')).toBe('com.duolingo');
  expect(packageIn('https://example.com/?id=com.duolingo')).toBeUndefined();
});

it('finds real apps that are not in this world, and leaves out what only links to the store', async () => {
  const page = (id: string, title: string) => ({ id, title, developer: 'Acme' });
  vi.spyOn(mirror, 'playFind').mockRejectedValue(new Error('busy'));
  vi.spyOn(mirror, 'webSearch').mockResolvedValue(
    ['com.duolingo', 'com.other.thing', 'com.google.android.youtube'].map((id) => ({
      url: `https://play.google.com/store/apps/details?id=${id}`,
      title: id,
      snippet: '',
      site: 'play.google.com'
    }))
  );
  vi.spyOn(mirror, 'playApp').mockImplementation((id) =>
    Promise.resolve(page(id, id === 'com.duolingo' ? 'Duolingo: Language Lessons' : 'Something else'))
  );
  await searchAbroad('Duolingo');
  expect(abroad.get().found.duolingo).toEqual(['com.duolingo']);
});

it('says nothing about words nobody could look up', async () => {
  vi.spyOn(mirror, 'playFind').mockRejectedValue(new Error('busy'));
  vi.spyOn(mirror, 'webSearch').mockRejectedValue(new Error('offline'));
  await searchAbroad('unknown thing');
  expect(abroad.get().found['unknown thing']).toBeUndefined();
});
