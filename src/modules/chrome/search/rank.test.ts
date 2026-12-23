import { describe, expect, it } from 'vitest';
import { DAY, HOUR } from '@/kernel/clock';
import { authorityOf, indexedAt, mayIndex } from './index-delay';
import { ended, marked, merge, parseQuery, relevance, snippetOf, siteName } from './rank';
import type { Indexed, Result } from './rank';

const real = (n: number, title = 'GPU cloud pricing'): Result[] =>
  Array.from({ length: n }, (_, i) => ({
    url: `https://r${i}.com/`,
    title,
    snippet: 'Rent GPUs by the hour',
    site: `r${i}`
  }));
const mine = (patch: Partial<Indexed> = {}): Indexed => ({
  url: 'https://ternlab.ai/',
  title: 'Tern Lab: small GPU models',
  snippet: 'We train small models on one GPU.',
  site: 'ternlab.ai',
  text: 'pricing hour rent',
  authority: 0.05,
  world: 'player',
  ...patch
});

describe('ranking', () => {
  it('reads operators', () => {
    expect(parseQuery('site:https://www.x.com/ "exact Words" cheap -aws')).toEqual({
      text: 'exact Words cheap',
      words: ['exact', 'words', 'cheap'],
      phrases: ['exact words'],
      site: 'x.com',
      without: ['aws']
    });
  });
  it('puts a young site at the bottom of a general search and first for its own name', () => {
    const general = merge(real(10), [mine()], parseQuery('rent gpu pricing'));
    expect(general.findIndex(({ world }) => world)).toBe(10);
    const grown = merge(real(10), [mine({ authority: 0.6 })], parseQuery('rent gpu pricing'));
    expect(grown.findIndex(({ world }) => world)).toBeGreaterThan(2);
    const named = merge(real(10, 'Arctic tern facts'), [mine()], parseQuery('ternlab'));
    expect(named.findIndex(({ world }) => world)).toBe(0);
    const taken = merge(real(10, 'Ternlab'), [mine()], parseQuery('ternlab'));
    expect(taken.findIndex(({ world }) => world)).toBeGreaterThan(0);
    const alone = merge([], [mine()], parseQuery('ternlab.ai'));
    expect(alone).toHaveLength(1);
  });
  it('never doubles an address and keeps the order of the web', () => {
    const list = merge(real(3), [mine({ url: 'https://www.r1.com' })], parseQuery('gpu pricing'));
    expect(list.map(({ url }) => url)).toEqual(real(3).map(({ url }) => url));
  });
  it('needs the words', () => {
    expect(relevance(parseQuery('banana bread'), mine())).toBe(0);
    expect(relevance(parseQuery('gpu -pricing'), mine())).toBe(0);
    expect(relevance(parseQuery('site:ternlab.ai'), mine())).toBeGreaterThan(0);
    expect(relevance(parseQuery('site:other.com models'), mine())).toBe(0);
    expect(relevance(parseQuery('"one GPU"'), mine())).toBeGreaterThan(0);
  });
  it('cuts snippets around the words and marks them', () => {
    const text = `${'Lorem '.repeat(60)}the pricing page is here ${'dolor '.repeat(40)}`;
    const cut = `${'The board has named a chief executive. '.repeat(4)}Alex Rivera lead`;
    expect(ended(cut)).toMatch(/Alex Rivera \.\.\.$/);
    expect(ended('Short and without a dot')).toBe('Short and without a dot');
    expect(snippetOf(text, parseQuery('pricing'))).toMatch(/^\.\.\. .*pricing.* \.\.\.$/);
    expect(marked('Rent GPUs now', parseQuery('gpu'))).toEqual([
      { text: 'Rent ', hit: false },
      { text: 'GPUs', hit: true },
      { text: ' now', hit: false }
    ]);
  });
});

describe('getting into the index', () => {
  it('takes days, unless a known page links there', () => {
    const own = indexedAt({ key: 'a', onlineAt: 0 });
    expect(own).toBeGreaterThan(2 * DAY);
    expect(indexedAt({ key: 'a', onlineAt: 0, linkedAt: 5 * HOUR })).toBeLessThan(2 * DAY);
    expect(indexedAt({ key: 'a', onlineAt: 0, platform: true })).toBeLessThan(DAY);
  });
  it('respects robots', () => {
    expect(mayIndex('User-agent: *\nDisallow: /', '<html>')).toBe(false);
    expect(mayIndex('User-agent: Bing\nDisallow: /', '<html>')).toBe(true);
    expect(mayIndex('User-agent: *\nDisallow: /admin\nAllow: /', '', '/admin/x')).toBe(false);
    expect(mayIndex('User-agent: *\nDisallow:', '')).toBe(true);
    expect(mayIndex(null, '<meta name="robots" content="noindex, nofollow">')).toBe(false);
  });
  it('trusts old, visited and written-about sites', () => {
    expect(authorityOf({ ageMs: DAY, visitorsMonth: 0, articles: 0 })).toBeLessThan(0.05);
    expect(authorityOf({ ageMs: 400 * DAY, visitorsMonth: 100_000, articles: 5 })).toBeGreaterThan(0.8);
  });
});

describe('siteName', () => {
  it('finds the name of a site at the end of a title', () => {
    expect(siteName('https://www.ibm.com/think/x', 'What is a transformer model? - IBM', 'ibm.com')).toBe(
      'IBM'
    );
    expect(
      siteName('https://www.geeksforgeeks.org/a', 'Transformers - GeeksforGeeks', 'www.geeksforgeeks.org')
    ).toBe('GeeksforGeeks');
    expect(siteName('https://www.bbc.co.uk/news', 'Storm closes airports | BBC', 'bbc.co.uk')).toBe('BBC');
    expect(siteName('https://blog.example.com/a', 'Notes - Something Else', 'blog.example.com')).toBe(
      'blog.example.com'
    );
  });
});
