import { describe, expect, it } from 'vitest';
import { cellsOf, rowsOf } from './reading';

describe('files that mean more than text', () => {
  it('reads quoted cells', () => {
    expect(rowsOf('\uFEFFa,b\r\n"x, ""y""\nz",2\n\n')).toEqual([
      ['a', 'b'],
      ['x, "y"\nz', '2']
    ]);
  });
  it('sees which separator a table uses', () => {
    expect(rowsOf('a;b\n1,5;2')).toEqual([
      ['a', 'b'],
      ['1,5', '2']
    ]);
  });
  it('reads a notebook, and says when it is none', () => {
    const cells = [
      { cell_type: 'markdown', source: ['# Hi\n', 'there'] },
      {
        cell_type: 'code',
        source: 'print(1)',
        outputs: [{ text: ['1\n'] }, { data: { 'image/png': 'iVB\n' } }]
      }
    ];
    expect(cellsOf(JSON.stringify({ cells }))).toEqual([
      { type: 'markdown', source: '# Hi\nthere' },
      { type: 'code', source: 'print(1)', output: '1', picture: 'data:image/png;base64,iVB' }
    ]);
    expect(cellsOf('{}')).toBeNull();
    expect(cellsOf('nope')).toBeNull();
  });
});
