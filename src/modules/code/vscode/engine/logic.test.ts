import { describe, expect, it } from 'vitest';
import { conflictsIn, resolved } from './conflicts';
import { fuzzy, lettersIn } from '../../fuzzy';
import { copyName, rowsOf } from './files';
import { parseLog, parseStatus } from './git';
import { createMatcher, keyText, pressOf } from './keys';
import { check, openBracket, placeOf } from './problems';
import { globMatcher, matchesIn, patternOf } from './search';
import { symbolsOf } from './symbols';
import { tidyCompletion } from './copilot';
import type { VStat } from '@/kernel/vfs';

const stat = (path: string, type: 'file' | 'dir' = 'file'): VStat => ({
  path,
  type,
  name: path.slice(path.lastIndexOf('/') + 1),
  size: 0,
  mtime: 0
});
const query = { text: '', caseSensitive: false, word: false, regex: false, include: '', exclude: '' };

describe('explorer tree', () => {
  const files = [
    stat('/p/b.py'),
    stat('/p/a10.py'),
    stat('/p/a2.py'),
    stat('/p/src', 'dir'),
    stat('/p/src/x.py'),
    stat('/p/.git', 'dir'),
    stat('/p/.git/HEAD')
  ];
  it('puts folders first, sorts numbers as numbers and hides .git', () => {
    expect(rowsOf(files, '/p', []).map(({ name }) => name)).toEqual(['src', 'a2.py', 'a10.py', 'b.py']);
  });
  it('shows what lies in open folders one step in', () => {
    expect(rowsOf(files, '/p', ['/p/src']).slice(0, 2)).toMatchObject([
      { name: 'src', depth: 0, open: true },
      { name: 'x.py', depth: 1 }
    ]);
  });
  it('names copies like VS Code', () => {
    const taken = new Set(['a.py', 'a copy.py', '.env']);
    const has = (name: string): boolean => taken.has(name);
    expect([copyName('a.py', has), copyName('b.py', has), copyName('.env', has)]).toEqual([
      'a copy 2.py',
      'b.py',
      '.env copy'
    ]);
  });
});

describe('git output', () => {
  it('reads a status', () => {
    const state = parseStatus(
      '## main...origin/main [ahead 2, behind 1]\nM  a.py\n M b.py\nAM c.py\nUU d.py\n?? new/\n'
    );
    expect(state).toMatchObject({
      branch: 'main',
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
      empty: false
    });
    expect(state.staged).toEqual([
      { path: 'a.py', letter: 'M' },
      { path: 'c.py', letter: 'A' }
    ]);
    expect(state.changes).toEqual([
      { path: 'b.py', letter: 'M' },
      { path: 'c.py', letter: 'M' },
      { path: 'new/', letter: 'U' }
    ]);
    expect(state.conflicts).toEqual([{ path: 'd.py', letter: '!' }]);
  });
  it('knows new repositories, branches with dots and a detached head', () => {
    expect(parseStatus('## No commits yet on main\n')).toMatchObject({
      branch: 'main',
      empty: true,
      upstream: null
    });
    expect(parseStatus('## v1.2-fix\n').branch).toBe('v1.2-fix');
    expect(parseStatus('## HEAD (no branch)\n').detached).toBe(true);
  });
  it('reads a log', () => {
    const line = ['abc', 'p1 p2', '1700000000', 'Ada', 'HEAD -> main, origin/main', 'Merge: "x"'].join(
      '\x1f'
    );
    expect(parseLog(`${line}\n`)).toEqual([
      {
        sha: 'abc',
        parents: ['p1', 'p2'],
        at: 1_700_000_000_000,
        author: 'Ada',
        refs: ['HEAD -> main', 'origin/main'],
        subject: 'Merge: "x"'
      }
    ]);
  });
});

describe('search', () => {
  const find = (text: string, patch: Partial<typeof query>): [number, number][] =>
    matchesIn(text, patternOf({ ...query, ...patch }) as RegExp).map(({ line, column }) => [line, column]);
  it('finds places by line and column', () => {
    expect(find('one\ntwo one\n\nOne', { text: 'one' })).toEqual([
      [1, 1],
      [2, 5],
      [4, 1]
    ]);
    expect(find('one\nOne', { text: 'One', caseSensitive: true })).toEqual([[2, 1]]);
    expect(find('cat concat', { text: 'cat', word: true })).toEqual([[1, 1]]);
  });
  it('takes plain text literally and expressions as such', () => {
    expect(find('a.b axb', { text: 'a.b' })).toHaveLength(1);
    expect(find('a.b axb', { text: 'a.b', regex: true })).toHaveLength(2);
    expect(find('x\ny', { text: '^', regex: true })).toEqual([]);
    expect(() => patternOf({ ...query, text: '(', regex: true })).toThrow();
  });
  it('matches globs at any depth', () => {
    const cases: [string, string, boolean][] = [
      ['*.py', 'a/b/c.py', true],
      ['*.py', 'c.pyc', false],
      ['src', 'src/a.ts', true],
      ['src/', 'lib/src/a.ts', true],
      ['src/**/x.ts', 'src/x.ts', true],
      ['src/*.ts', 'src/deep/x.ts', false],
      ['*.{js,ts}, *.md', 'README.md', true]
    ];
    for (const [glob, path, wanted] of cases)
      expect([glob, path, globMatcher(glob)?.(path)]).toEqual([glob, path, wanted]);
    expect(globMatcher(' ,')).toBeNull();
  });
});

describe('symbols', () => {
  it('nests Python classes and skips docstrings', () => {
    const text =
      '"""\ndef not_me():\n"""\nLIMIT = 3\nclass A(B):\n    def run(self):\n        def inner(): pass\n    async def stop(self): pass\ndef main(): pass\n';
    expect(symbolsOf('a.py', text).map(({ name, kind, line, depth }) => [name, kind, line, depth])).toEqual([
      ['LIMIT', 'variable', 4, 0],
      ['A', 'class', 5, 0],
      ['run', 'method', 6, 1],
      ['inner', 'function', 7, 2],
      ['stop', 'method', 8, 1],
      ['main', 'function', 9, 0]
    ]);
  });
  it('knows TypeScript and Markdown', () => {
    expect(
      symbolsOf(
        'a.ts',
        'export const add = (a: number): number => a;\nexport interface X {}\nclass C {\n  go(): void {\n    if (a) {}\n  }\n}'
      ).map(({ name }) => name)
    ).toEqual(['add', 'X', 'C', 'go']);
    expect(
      symbolsOf('a.md', '# One\n```\n# not\n```\n## Two').map(({ name, depth }) => [name, depth])
    ).toEqual([
      ['One', 0],
      ['Two', 1]
    ]);
  });
});

describe('problems', () => {
  it('points at the bracket that was never closed', async () => {
    expect(openBracket('f("(", (1)\nx', 'python')).toBe(1);
    expect(await check('a.py', 'x = 1\nprint((1)\ny = 2\n')).toMatchObject([
      { line: 2, column: 6, severity: 'error' }
    ]);
  });
  it('is quiet about good code', async () => {
    expect(await check('a.py', 'def f(a, *, b=1) -> int:\n    return f"{a!r}" if a else b\n')).toEqual([]);
    expect(await check('a.ts', 'const a = <T,>(x: T): T => x;\n')).toEqual([]);
    expect(await check('a.json', '{"a": [1, 2]}')).toEqual([]);
  });
  it('reports JSON and merge conflicts', async () => {
    expect(await check('a.json', '{\n  "a": 1,\n}')).toHaveLength(1);
    expect(await check('a.txt', 'a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> x\n')).toMatchObject([
      { line: 2 },
      { line: 6 }
    ]);
    expect(placeOf('ab\ncd', 4)).toEqual({ line: 2, column: 2 });
  });
});

describe('merge conflicts', () => {
  const text = 'a\n<<<<<<< HEAD\nmine\n||||||| base\nold\n=======\ntheirs\n>>>>>>> other\nz\n';
  it('keeps either side or both', () => {
    const [conflict] = conflictsIn(text);
    expect(conflict).toEqual({ start: 2, base: 4, middle: 6, end: 8 });
    expect(resolved(text, conflict, 'current')).toBe('mine\n');
    expect(resolved(text, conflict, 'incoming')).toBe('theirs\n');
    expect(resolved(text, conflict, 'both')).toBe('mine\ntheirs\n');
  });
  it('leaves underlined headings and open markers alone', () => {
    expect(conflictsIn('Title\n=======\n')).toEqual([]);
    expect(conflictsIn('<<<<<<< HEAD\nx\n')).toEqual([]);
  });
});

describe('shortcuts', () => {
  const press = (key: string, code: string, mods = ''): string | null =>
    pressOf(
      {
        key,
        code,
        ctrlKey: mods.includes('c'),
        shiftKey: mods.includes('s'),
        altKey: mods.includes('a'),
        metaKey: mods.includes('m')
      },
      false
    );
  it('names presses by what is printed on the key', () => {
    expect([
      press('P', 'KeyP', 'cs'),
      press('~', 'Backquote', 'cs'),
      press('ArrowUp', 'ArrowUp', 'a'),
      press('Control', 'ControlLeft', 'c')
    ]).toEqual(['ctrl+shift+p', 'ctrl+shift+`', 'alt+up', null]);
    expect(
      pressOf({ key: 'p', code: 'KeyP', ctrlKey: false, shiftKey: false, altKey: false, metaKey: true }, true)
    ).toBe('ctrl+p');
  });
  it('follows two-step shortcuts', () => {
    const match = createMatcher();
    const known = new Map([
      ['ctrl+k ctrl+t', 'theme'],
      ['ctrl+t', 'other']
    ]);
    expect(match('ctrl+k', known)).toEqual({ waiting: 'ctrl+k' });
    expect(match('ctrl+t', known)).toEqual({ command: 'theme' });
    expect(match('ctrl+t', known)).toEqual({ command: 'other' });
    expect(keyText('ctrl+k ctrl+t')).toBe('Ctrl+K Ctrl+T');
    expect(keyText('ctrl+=')).toBe('Ctrl+=');
  });
});

describe('quick open and suggestions', () => {
  it('prefers names over folders', () => {
    expect(fuzzy(['main/util.py', 'src/main.py', 'src/domain.py'], 'main')[0]).toBe('src/main.py');
    expect(fuzzy(['a.py'], 'zz')).toEqual([]);
    expect(lettersIn('main.css', 'mcss')).toEqual([0, 5, 6, 7]);
  });
  it('cleans what a model repeats', () => {
    expect(tidyCompletion('```python\nreturn a + b\n```', '    return a', '')).toBe(' + b');
    expect(tidyCompletion('b)', 'f(a, ', ')\n')).toBe('b');
    expect(tidyCompletion('NONE', 'x', '')).toBeNull();
  });
});
