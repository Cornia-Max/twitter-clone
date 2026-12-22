import { describe, expect, it } from 'vitest';
import { rng } from '@/kernel/rng';
import { applyHunks, changedParts, diffTexts, editScript, hunkHeader, mergeTexts, parseHunks } from './diff';

const text = (...lines: (string | number)[]): string => `${lines.join('\n')}\n`;
const numbers = (n: number): string[] => Array.from({ length: n }, (_, i) => `line ${i + 1}`);

describe('diffs', () => {
  it('finds the shortest script', () => {
    const edits = editScript([...'ABCABBA'], [...'CBABAC']);
    expect(edits.filter(({ op }) => op !== ' ')).toHaveLength(5);
    expect(edits.filter(({ op }) => op !== '+').map((e) => e.text)).toEqual([...'ABCABBA']);
    expect(edits.filter(({ op }) => op !== '-').map((e) => e.text)).toEqual([...'CBABAC']);
  });

  it('rebuilds both sides of random texts', () => {
    const r = rng('diff');
    for (let round = 0; round < 300; round++) {
      const pick = (): string[] => Array.from({ length: r.int(0, 24) }, () => r.pick([...'abcde']));
      const [a, b] = [pick(), pick()];
      const edits = editScript(a, b);
      expect(edits.filter(({ op }) => op !== '+').map((e) => e.text)).toEqual(a);
      expect(edits.filter(({ op }) => op !== '-').map((e) => e.text)).toEqual(b);
      const [before, after] = [text(...a), text(...b)];
      if (a.length && b.length) expect(applyHunks(before, diffTexts(before, after))).toBe(after);
    }
  });

  it('writes the header git writes', () => {
    const before = text(...numbers(20));
    const [hunk, second] = diffTexts(
      before,
      before.replace('line 4\n', 'line four\n').replace('line 17\n', '')
    );
    expect(hunkHeader(hunk)).toBe('@@ -1,7 +1,7 @@');
    expect(hunkHeader(second)).toContain('@@ -14,7 +14,6 @@');
    expect(hunkHeader(diffTexts('', text('a'))[0])).toBe('@@ -0,0 +1 @@');
  });

  it('reads a patch as the API sends it and applies it where the lines went', () => {
    const before = text(...numbers(12));
    const after = before.replace('line 6', 'line six');
    const patch = diffTexts(before, after)
      .map((h) => [hunkHeader(h), ...h.lines.map(({ op, text: t }) => op + t)].join('\n'))
      .join('\n');
    const hunks = parseHunks(patch);
    expect(applyHunks(before, hunks)).toBe(after);
    expect(applyHunks(text('new', 'top') + before, hunks)).toBe(text('new', 'top') + after);
    expect(applyHunks(before.replace('line 5', 'other'), hunks)).toBeNull();
  });

  it('marks only the words that changed', () => {
    const parts = changedParts('const rate = 2e-4;', 'const rate = 1e-4;');
    expect(parts?.[1].filter(({ op }) => op === '+').map((p) => p.text)).toEqual(['1e']);
    expect(changedParts('abc', 'something else entirely')).toBeNull();
  });
});

describe('three-way merge', () => {
  const base = text(...numbers(9));
  it('takes changes from both sides', () => {
    const ours = base.replace('line 2', 'ours');
    const theirs = base.replace('line 8', 'theirs');
    expect(mergeTexts(base, ours, theirs)).toBe(ours.replace('line 8', 'theirs'));
  });
  it('refuses when both changed the same line', () => {
    expect(mergeTexts(base, base.replace('line 2', 'a'), base.replace('line 2', 'b'))).toBeNull();
    expect(mergeTexts(base, base.replace('line 2', 'a'), base.replace('line 2', 'a'))).toBe(
      base.replace('line 2', 'a')
    );
  });
});
