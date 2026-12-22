import { describe, expect, it } from 'vitest';
import { categoryOf, countOf, editionOf, listed, searchApps, shelves, topApps } from './catalogue';
import { downloadMs, lineSpeed, paused, progressOf, readyAt, resumed, setupMs } from './progress';
import { histogram, updatesFor } from './store';
import type { AppManifest } from '@/contracts/module';
import type { StoreApp } from './catalogue';
import type { Download } from './progress';

const app = (id: string, category: string, downloads: string, more: Partial<AppManifest> = {}): StoreApp =>
  ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    brand: id,
    component: () => null,
    store: {
      developer: 'Acme',
      category,
      rating: 4,
      reviews: '10K reviews',
      downloads,
      sizeMb: 40,
      summary: 'Does things',
      description: 'Charts and notes'
    },
    ...more
  }) as StoreApp;

const start: Download = {
  appId: 'x',
  bytes: 100e6,
  speed: 10e6,
  since: 1000,
  had: 0,
  queuedAt: 1000,
  update: false
};

describe('install progress', () => {
  it('runs from zero to done and never backwards', () => {
    expect(downloadMs(start)).toBe(10_000);
    expect(progressOf(start, 1000)).toMatchObject({ phase: 'downloading', share: 0 });
    expect(progressOf(start, 6000)).toMatchObject({ phase: 'downloading', share: 0.5, got: 50e6 });
    expect(progressOf(start, 11_000)).toMatchObject({ phase: 'installing', share: 1 });
    expect(progressOf(start, readyAt(start)!)).toMatchObject({ phase: 'done', leftMs: 0 });
    let last = -1;
    for (let at = 0; at < 20_000; at += 137) {
      const { share } = progressOf(start, at);
      expect(share).toBeGreaterThanOrEqual(last);
      last = share;
    }
  });
  it('takes longer for bigger apps and slower lines', () => {
    expect(readyAt({ ...start, bytes: 200e6 })!).toBeGreaterThan(readyAt(start)!);
    expect(readyAt({ ...start, speed: 1e6 })!).toBeGreaterThan(readyAt(start)!);
    expect(setupMs(600e6)).toBeGreaterThan(setupMs(6e6));
  });
  it('keeps what has arrived when the connection drops', () => {
    const held = paused(start, 4000);
    expect(progressOf(held, 9_999_999)).toMatchObject({ phase: 'waiting', share: 0.3 });
    const again = resumed(held, 50_000, 5e6);
    expect(progressOf(again, 50_000).share).toBeCloseTo(0.3);
    expect(downloadMs(again)).toBe(14_000);
    expect(progressOf(again, readyAt(again)!).phase).toBe('done');
  });
  it('reads the capped answer of Chrome as an ordinary line', () => {
    expect(lineSpeed(10)).toBe(12.5e6);
    expect(lineSpeed(undefined)).toBe(12.5e6);
    expect(lineSpeed(4)).toBe(0.5e6);
    expect(lineSpeed(0.05)).toBe(0.125e6);
  });
});

describe('catalogue', () => {
  const apps = [
    app('alpha', 'Developer tools', '1M+'),
    app('beta', 'Developer Tools', '10B+'),
    app('gamma', 'Finance', '500K+')
  ];
  it('lists only apps with a store page', () => {
    expect(
      listed([
        ...apps,
        app('play', 'Tools', '1'),
        app('hid', 'Tools', '1', { hidden: true }),
        app('none', 'Tools', '1', { store: undefined })
      ])
    ).toHaveLength(3);
  });
  it('reads download counts and ranks by them', () => {
    expect([countOf('10B+'), countOf('1,234 reviews'), countOf('2.7M'), countOf('new')]).toEqual([
      10e9, 1234, 2.7e6, 0
    ]);
    expect(topApps(apps).map(({ id }) => id)).toEqual(['beta', 'alpha', 'gamma']);
  });
  it('puts different spellings of a category on one shelf', () => {
    expect(categoryOf(apps[0])).toBe('Developer Tools');
    expect(shelves(apps).map(({ category, apps: list }) => [category, list.length])).toEqual([
      ['Developer Tools', 2],
      ['Finance', 1]
    ]);
  });
  it('finds names before descriptions and needs every word', () => {
    const list = [app('notes', 'Tools', '5'), app('beta', 'Tools', '10B+')];
    expect(searchApps(list, 'notes').map(({ id }) => id)).toEqual(['notes', 'beta']);
    expect(searchApps(list, 'notes zebra')).toEqual([]);
    expect(searchApps(list, '  ')).toEqual([]);
  });
  it('offers an update only when the store page changed since the install', () => {
    const [old] = apps;
    const editions = { alpha: { edition: editionOf(old), at: 1 } };
    expect(updatesFor(apps, ['alpha', 'beta'], editions)).toEqual([]);
    const newer = { ...old, store: { ...old.store, sizeMb: 44 } };
    expect(updatesFor([newer], ['alpha'], editions)).toEqual([newer]);
    expect(updatesFor([newer], [], editions)).toEqual([]);
  });
  it('draws bars from the reviews that are there', () => {
    expect(histogram([{ stars: 5 }, { stars: 5 }, { stars: 1 }, { stars: 3 }])).toEqual([
      0.5, 0, 0.25, 0, 0.25
    ]);
    expect(histogram([])).toEqual([0, 0, 0, 0, 0]);
  });
});
