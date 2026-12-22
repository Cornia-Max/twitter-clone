import { expect, it } from 'vitest';
import { columnStats, readStats } from './stats';

it('describes columns the way the dataset viewer does', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    text: 'x'.repeat(i + 1),
    label: i % 2 ? 'pos' : 'neg',
    n: i,
    f: i / 2
  }));
  expect(columnStats(rows, 'text')).toMatchObject({ type: 'string', measure: 'lengths', min: 1, max: 30 });
  expect(columnStats(rows, 'text').bars?.reduce((a, b) => a + b)).toBe(30);
  expect(columnStats(rows, 'label')).toMatchObject({
    measure: 'classes',
    classes: [
      ['neg', 15],
      ['pos', 15]
    ]
  });
  expect(columnStats(rows, 'n').type).toBe('int64');
  expect(columnStats(rows, 'f').type).toBe('float64');
  expect(columnStats([{ a: 5 }, { a: 5 }], 'a')).toMatchObject({ min: 5, max: 5, bars: [2] });
  expect(columnStats([], 'a').bars).toBeUndefined();
});

it('reads the numbers of the real viewer', () => {
  expect(
    readStats({
      column_type: 'string_text',
      column_statistics: { min: 32, max: 99, histogram: { hist: [3, 1] } }
    })
  ).toMatchObject({
    type: 'string',
    measure: 'lengths',
    bars: [3, 1]
  });
  expect(
    readStats({ column_type: 'class_label', column_statistics: { frequencies: { neg: 1, pos: 5 } } })
      .classes?.[0]
  ).toEqual(['pos', 5]);
});
