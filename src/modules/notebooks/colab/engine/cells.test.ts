import { describe, expect, it } from 'vitest';
import {
  compareCells,
  convertCell,
  findMatches,
  headingsOf,
  mergeCells,
  moveCells,
  sectionCells,
  splitCell
} from './cells';
import { newCell } from './nbformat';
import type { Cell } from './nbformat';

const cell = (id: string, source: string, type: Cell['type'] = 'code'): Cell => ({
  ...newCell(type, source),
  id
});
const order = (cells: Cell[]): string => cells.map(({ id }) => id).join('');
const cells = ['a', 'b', 'c', 'd'].map((id) => cell(id, id));

describe('moving', () => {
  it('moves one cell and stops at the ends', () => {
    expect(order(moveCells(cells, ['b'], -1))).toBe('bacd');
    expect(order(moveCells(cells, ['b'], 1))).toBe('acbd');
    expect(moveCells(cells, ['a'], -1)).toBe(cells);
    expect(moveCells(cells, ['d'], 1)).toBe(cells);
  });
  it('keeps several cells together', () => {
    expect(order(moveCells(cells, ['a', 'b'], 1))).toBe('cabd');
    expect(order(moveCells(cells, ['b', 'd'], -1))).toBe('bdac');
  });
});

describe('merging and splitting', () => {
  it('merges into the first cell and splits back', () => {
    const merged = mergeCells(cells, ['b', 'c']);
    expect(order(merged)).toBe('abd');
    expect(merged[1].source).toBe('b\nc');
    const split = splitCell(merged, 'b', 1);
    expect(split.map(({ source }) => source)).toEqual(['a', 'b', 'c', 'd']);
    expect(new Set(split.map(({ id }) => id)).size).toBe(4);
  });
  it('drops outputs when a cell becomes text', () => {
    const run = {
      ...cells[0],
      count: 3,
      outputs: [{ kind: 'stream' as const, name: 'stdout' as const, text: 'x' }]
    };
    expect(convertCell(run, 'markdown')).toMatchObject({ type: 'markdown', outputs: [], count: null });
    expect(convertCell(run, 'code')).toBe(run);
  });
});

describe('sections', () => {
  const book = [
    cell('1', '# One', 'markdown'),
    cell('2', 'x'),
    cell('3', '## Two **bold** [link](http://a)', 'markdown'),
    cell('4', '```\n# not a heading\n```', 'markdown'),
    cell('5', '# Three', 'markdown')
  ];
  it('reads headings without their markup, and none from code', () => {
    expect(headingsOf(book).map(({ level, text }) => `${level} ${text}`)).toEqual([
      '1 One',
      '2 Two bold link',
      '1 Three'
    ]);
  });
  it('reaches to the next heading of the same level', () => {
    expect(order(sectionCells(book, '1'))).toBe('234');
    expect(order(sectionCells(book, '3'))).toBe('4');
    expect(sectionCells(book, '2')).toEqual([]);
  });
});

describe('finding', () => {
  const book = [cell('1', 'Loss = loss + 1'), cell('2', 'x.y')];
  it('looks for text or patterns', () => {
    expect(findMatches(book, 'loss', {})).toHaveLength(2);
    expect(findMatches(book, 'loss', { matchCase: true })).toEqual([{ cellId: '1', from: 7, to: 11 }]);
    expect(findMatches(book, 'x.y', {})).toEqual([{ cellId: '2', from: 0, to: 3 }]);
    expect(findMatches(book, '[xy]', { regex: true })).toHaveLength(2);
  });
  it('survives an unfinished pattern', () => {
    expect(findMatches(book, '(', { regex: true })).toEqual([]);
    expect(findMatches(book, 'z*', { regex: true })).toEqual([]);
  });
});

it('compares two versions of a notebook', () => {
  const later = [cell('a', 'a'), cell('n', 'new'), cell('c', 'other'), cell('d', 'd')];
  expect(compareCells(cells, later).map(({ before, after }) => [before?.id, after?.source])).toEqual([
    [undefined, 'new'],
    ['b', undefined],
    ['c', 'other']
  ]);
  expect(compareCells(cells, cells)).toEqual([]);
});
