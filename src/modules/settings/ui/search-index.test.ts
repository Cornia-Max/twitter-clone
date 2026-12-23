import { describe, expect, it } from 'vitest';
import { searchIndex } from './search-index';

const titles = (query: string): string[] => searchIndex(query).map((hit) => hit.title);

describe('settings search', () => {
  it('finds settings by name, by synonym and by several words', () => {
    expect(titles('wi-fi')[0]).toBe('Wi-Fi');
    expect(titles('factory reset')).toEqual(['Erase world']);
    for (const words of ['new game', 'restart game', 'start over', 'new world'])
      expect(titles(words)).toContain('Erase world');
    expect(titles('dark')[0]).toBe('Dark theme');
    expect(titles('celsius')).toEqual(['Units']);
  });
  it('puts matching titles before matching keywords', () => {
    expect(titles('battery')[0]).toBe('Battery Saver');
    expect(titles('zzz')).toEqual([]);
    expect(titles('  ')).toEqual([]);
  });
});
