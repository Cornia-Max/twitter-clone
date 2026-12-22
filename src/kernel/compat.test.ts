import { describe, expect, it } from 'vitest';
import { mapGroupBy, objectGroupBy } from './compat';

describe('grouping in browsers that cannot', () => {
  const words = ['one', 'two', 'three', 'four'];
  it('does what the language does', () => {
    const byLength = (word: string): number => word.length;
    expect([...mapGroupBy(words, byLength)]).toEqual([...Map.groupBy(words, byLength)]);
    expect(objectGroupBy(words, byLength)).toEqual(Object.groupBy(words, byLength));
    expect(mapGroupBy(new Set(words), (_, i) => i % 2).get(1)).toEqual(['two', 'four']);
  });
});
