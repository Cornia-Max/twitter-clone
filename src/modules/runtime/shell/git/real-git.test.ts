import { expect, it } from 'vitest';
import { testShell } from '../harness';
import recorded from './real-git.json';

/* What git 2.43 printed for these scripts, line for line. */

/** Hashes and times differ from run to run. */
const steady = (text: string): string[] =>
  text
    .replace(/\x1b\[K/g, '')
    .replace(/\b[0-9a-f]{40}\b/g, '<hash>')
    .replace(/(?<![\w-])\^?[0-9a-f]{7,8}\b/g, '<short>')
    .replace(/-g[0-9a-f]{7}\b/g, '-g<short>')
    .replace(/^commit [0-9a-f]{5}$/gm, 'commit <short>')
    .replace(/^(\s*(?:Date|AuthorDate|CommitDate):\s+).*$/gm, '$1<date>')
    .replace(/\d{4}-\d\d-\d\d( \d\d:\d\d:\d\d \+0000)?/g, '<date>')
    .split('\n')
    // Hints in the editor are worded for what this git can do.
    .filter((line) => !/^#( |\t|$)/.test(line) && line.trim());

for (const [name, { script, out }] of Object.entries(recorded))
  it(
    name,
    async () => {
      const { $ } = testShell();
      await $(`mkdir -p /root; cat > /root/script.sh <<'EOF'\n${script}EOF\n`);
      expect(steady((await $('bash /root/script.sh 2>&1 | cat')).out)).toEqual(steady(out));
    },
    60000
  );
