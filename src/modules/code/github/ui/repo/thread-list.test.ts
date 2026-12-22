import { describe, expect, it } from 'vitest';
import { applyEdits } from '../../engine/community';
import { entriesIn } from './files';
import { parseQuery, withPart } from './thread-list';

describe('issue queries', () => {
  it('splits qualifiers from words', () => {
    expect(parseQuery('is:issue state:closed label:"good first issue" author:ada crash on start')).toEqual({
      state: 'closed',
      label: ['good first issue'],
      author: 'ada',
      words: 'crash on start'
    });
    expect(parseQuery('see http://x.y/z').words).toBe('see http://x.y/z');
  });
  it('replaces one part', () => {
    expect(withPart('is:issue state:open crash', 'state', 'closed')).toBe('is:issue crash state:closed');
    expect(withPart('label:"a b" x', 'label', null)).toBe('x');
    expect(withPart('x', 'label', 'help wanted')).toBe('x label:"help wanted"');
  });
});

describe('file list', () => {
  it('shows folders first and joins lonely ones', () => {
    const files = ['b.md', 'src/main/app/x.py', 'src/main/app/y.py', 'a/1', 'a/b/2'].map((path) => ({
      path,
      sha: '',
      size: 1
    }));
    expect(entriesIn(files as never, '').map(({ name, dir }) => [name, dir])).toEqual([
      ['a', true],
      ['src/main/app', true],
      ['b.md', false]
    ]);
  });
});

describe('edits of a pull request', () => {
  const files = new Map([['a.py', 'x = 1\ny = 1\n']]);
  it('applies those that fit exactly once', () => {
    expect(
      applyEdits(files, [
        { path: './a.py', find: 'x = 1', replace: 'x = $&' },
        { path: 'a.py', find: 'y = 1', replace: 'y = 2' }
      ])
    ).toEqual([{ path: 'a.py', data: 'x = $&\ny = 2\n' }]);
    expect(applyEdits(files, [{ path: 'b.py', find: '', replace: 'new' }])).toEqual([
      { path: 'b.py', data: 'new\n' }
    ]);
  });
  it('refuses the rest', () => {
    expect(applyEdits(files, [{ path: 'a.py', find: '= 1', replace: '' }])).toBeNull();
    expect(applyEdits(files, [{ path: 'a.py', find: '', replace: 'over it' }])).toBeNull();
    expect(applyEdits(files, [{ path: 'gone.py', find: 'x', replace: 'y' }])).toBeNull();
  });
});
