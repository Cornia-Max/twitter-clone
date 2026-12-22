import { describe, expect, it } from 'vitest';
import { countChanges, diffLines, hunksOf, sideBySide } from './diff';
import type { DiffLine } from './diff';
import { rng } from '@/kernel/rng';

const rebuild = (lines: DiffLine[], side: 'before' | 'after'): string =>
  lines
    .filter((line) => line[side] !== undefined)
    .map(({ text }) => text)
    .join('\n');

describe('diff', () => {
  it('finds the smallest change', () => {
    const lines = diffLines('a\nb\nc\nd\n', 'a\nx\nc\nd\ne\n');
    expect(countChanges(lines)).toEqual({ added: 2, removed: 1 });
    expect(lines[1]).toMatchObject({ kind: 'removed', text: 'b', before: 2 });
    expect(lines.at(-1)).toMatchObject({ kind: 'added', text: 'e', after: 5 });
  });

  it('always rebuilds both versions', () => {
    for (let seed = 0; seed < 60; seed++) {
      const r = rng(seed);
      const text = (): string =>
        Array.from({ length: r.int(1, 30) }, () => r.pick(['a', 'b', 'c', 'd'])).join('\n');
      const [before, after] = [text(), text()];
      const lines = diffLines(before, after);
      expect(rebuild(lines, 'before')).toBe(before);
      expect(rebuild(lines, 'after')).toBe(after);
      lines.forEach((line, i) => {
        if (line.before) expect(line.before).toBe(lines.slice(0, i + 1).filter((l) => l.before).length);
      });
    }
  });

  it('handles new, emptied and equal files', () => {
    expect(countChanges(diffLines('', 'a\nb'))).toEqual({ added: 2, removed: 0 });
    expect(countChanges(diffLines('a\nb', ''))).toEqual({ added: 0, removed: 2 });
    expect(hunksOf(diffLines('a\nb', 'a\nb'))).toEqual([]);
  });

  it('cuts into hunks and pairs lines', () => {
    const before = Array.from({ length: 40 }, (_, i) => `line ${i}`);
    const after = [...before];
    after[2] = 'changed';
    after[30] = 'changed too';
    const hunks = hunksOf(diffLines(before.join('\n'), after.join('\n')));
    expect(hunks).toHaveLength(2);
    expect(hunks[1].skipped).toBe(21);
    expect(sideBySide(hunks[0].lines).filter(({ left, right }) => left !== right)).toHaveLength(1);
  });
});
