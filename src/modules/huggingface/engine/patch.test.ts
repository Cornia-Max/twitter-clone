import { expect, it } from 'vitest';
import { parsePatch } from './patch';

it('reads the patch the Hub serves for a commit', () => {
  const [readme, added, moved, weights] = parsePatch(
    [
      'diff --git a/README.md b/README.md',
      'index ec6e..ecc3 100644',
      '--- a/README.md',
      '+++ b/README.md',
      '@@ -341,3 +341,4 @@ To achieve optimal performance',
      ' ```',
      '-@misc{qwen3,',
      '+@misc{qwen3technicalreport,',
      '+      year={2025},',
      ' }',
      '\\ No newline at end of file',
      'diff --git a/app.py b/app.py',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/app.py',
      '@@ -0,0 +1 @@',
      '+print(1)',
      'diff --git a/a.txt b/b.txt',
      'similarity index 100%',
      'rename from a.txt',
      'rename to b.txt',
      'diff --git a/x.bin b/x.bin',
      'Binary files a/x.bin and b/x.bin differ',
      ''
    ].join('\n')
  );
  expect(readme).toMatchObject({ path: 'README.md', kind: 'modified', added: 2, removed: 1 });
  expect(readme.hunks[0].skipped).toBe(340);
  expect(readme.hunks[0].lines.map(({ before, after }) => [before, after])).toEqual([
    [341, 341],
    [342, undefined],
    [undefined, 342],
    [undefined, 343],
    [343, 344]
  ]);
  expect(added).toMatchObject({ path: 'app.py', kind: 'added', added: 1, removed: 0 });
  expect(moved).toMatchObject({ path: 'b.txt', from: 'a.txt', kind: 'renamed' });
  expect(weights.binary).toBe(true);
});
