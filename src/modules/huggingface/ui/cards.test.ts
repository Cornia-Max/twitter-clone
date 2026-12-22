import { describe, expect, it } from 'vitest';
import { mergeInto } from './cards';
import type { Listed } from './cards';

const repo = (id: string, likes: number): Listed => ({
  type: 'model',
  id,
  provenance: 'mirrored',
  likes,
  downloads: 0,
  updatedAt: 0
});
const ids = (list: Listed[]): string[] => list.map(({ id }) => id);
const page = [repo('a', 50), repo('b', 30), repo('c', 10)];

describe('own repos in a real list', () => {
  it('stand where their numbers put them', () => {
    expect(ids(mergeInto(page, [repo('x', 40), repo('y', 90), repo('z', 3)], 'likes', true, false))).toEqual([
      'y',
      'a',
      'x',
      'b',
      'c'
    ]);
  });
  it('are not repeated on other pages', () => {
    expect(ids(mergeInto(page, [repo('x', 90), repo('y', 20)], 'likes', false, false))).toEqual([
      'a',
      'b',
      'y',
      'c'
    ]);
    expect(ids(mergeInto(page, [repo('z', 3)], 'likes', false, true))).toEqual(['a', 'b', 'c', 'z']);
  });
  it('are all there is when nothing real matches', () => {
    expect(ids(mergeInto([], [repo('x', 1), repo('y', 2)], 'likes', true, true))).toEqual(['y', 'x']);
    expect(mergeInto([], [repo('x', 1)], 'likes', false, true)).toEqual([]);
  });
});
