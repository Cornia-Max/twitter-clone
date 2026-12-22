import { describe, expect, it } from 'vitest';
import { testTerminal } from './harness';

/** A startup script as people paste it: programs of several languages inside, more than a megabyte. */
const script = (kilobytes: number): string => {
  let out = '#!/bin/bash\nset -euo pipefail\n';
  for (let part = 0; out.length < kilobytes * 1024; part++) {
    out += `cat > part_${part}.py <<'PY'\n`;
    for (let i = 0; i < 400; i++)
      out += `    x_${i} = f"{i}\\t'${part}' $HOME \`$(no)\`" # "${'é✓'.repeat(i % 5)}\n`;
    out += 'PY\n';
  }
  return `${out}echo "wrote $(ls part_*.py | wc -l) parts"\n`;
};
const pasted = (text: string): string => `\x1b[200~${text.replace(/\n/g, '\r')}\x1b[201~`;

describe('at the prompt', () => {
  it('takes a pasted script of 1.4 MB whole', async () => {
    const t = testTerminal();
    await t.shows('#');
    const text = script(1400);
    const started = performance.now();
    t.type(pasted(`cat > big.sh <<'ALL'\n${text}ALL\n`));
    t.type('\r');
    t.type('wc -c big.sh; tail -1 big.sh; echo do""ne\r');
    await t.shows(/^done$/m);
    expect(performance.now() - started).toBeLessThan(15_000);
    expect(t.screen()).toContain(`${new TextEncoder().encode(text).length} big.sh`);
    t.type('clear; bash big.sh; echo st=$?\r');
    await t.shows(/^st=0$/m);
    expect(t.screen()).toMatch(/wrote \d+ parts/);
  }, 40_000);
  it('keeps the last line end of a paste, whatever is typed or pasted after it', async () => {
    const t = testTerminal();
    await t.shows('#');
    t.type(pasted("cat > two.sh <<'ALL'\necho one\n"));
    t.type(pasted('echo two\n'));
    t.type(pasted('ALL\n'));
    t.type('\r');
    t.type('wc -l two.sh; bash two.sh\r');
    await t.shows(/^2 two\.sh\none\ntwo$/m);
    t.type(pasted('echo a""b\n'));
    t.type('\r');
    expect(await t.shows(/^ab$/m)).not.toMatch(/# *\n.*# *$/);
  });
  it('ends everything with ctrl-c, also a script that loops', async () => {
    const t = testTerminal();
    await t.shows('#');
    t.type(`printf 'while true; do sleep 0.05; done\\n' > l.sh; bash l.sh; echo no\r`);
    await new Promise((r) => setTimeout(r, 300));
    t.type('\x03');
    t.type('echo st""ill $?\r');
    expect(await t.shows(/^still \d+$/m)).not.toMatch(/^no$/m);
    t.type('clear; while :; do echo x > /dev/null; done\r');
    await new Promise((r) => setTimeout(r, 200));
    t.type('\x03');
    t.type('echo he""re\r');
    await t.shows(/^here$/m);
  });
  it('stops with ctrl-z, goes on with fg and bg', async () => {
    const t = testTerminal();
    await t.shows('#');
    t.type('sleep 0.4; echo next\r');
    await new Promise((r) => setTimeout(r, 100));
    t.type('\x1a');
    await t.shows('Stopped');
    t.type('bg; jobs\r');
    await t.shows(/sleep 0\.4 &/);
    t.type('sleep 0.3 && echo aft""er\r');
    await new Promise((r) => setTimeout(r, 80));
    t.type('\x1a');
    await t.shows(/Stopped[\s\S]*Stopped/);
    t.type('fg\r');
    await new Promise((r) => setTimeout(r, 600));
    t.type('jobs; echo e""nd\r');
    await t.shows(/^end$/m);
  });
  it('remembers a command of several lines as one', async () => {
    const t = testTerminal();
    await t.shows('#');
    t.type('for i in 1 2; do\recho n$i\rdone\r');
    await t.shows(/n1\s+n2/);
    t.type('clear\r');
    await t.shows(/^[^\n]*#$/);
    t.type('\x1b[A\x1b[A\r');
    await t.shows(/n1\s+n2/);
    t.type('echo one two\r!! three\r');
    await t.shows(/^one two three$/m);
    t.type('echo !$ !e:1\r');
    await t.shows(/^three one$/m);
  });
  it('completes paths, options and variables', async () => {
    const t = testTerminal();
    await t.shows('#');
    t.type("mkdir 'a dir'; touch 'a dir/file one'; MY_LONG_NAME=5\r");
    t.type('ls a\t\t\r');
    await t.shows(/file one/);
    t.type('echo $MY_LO\t\r');
    await t.shows(/^5$/m);
  });
  it('ends what bash ends when the window closes, and nothing else', async () => {
    const t = testTerminal({ volume: 'closing' });
    await t.shows('#');
    t.type('(while :; do date +%s%N > plain; sleep 0.05; done) &\r');
    t.type(
      "printf 'while :; do date +%%s%%N > kept; sleep 0.05; done' > k.sh; nohup bash k.sh > /dev/null 2>&1 &\r"
    );
    t.type('(while :; do date +%s%N > disowned; sleep 0.05; done) & disown -h\r');
    t.type('echo rea""dy\r');
    await t.shows(/^ready$/m);
    await new Promise((r) => setTimeout(r, 300));
    t.session.close();
    await new Promise((r) => setTimeout(r, 200));
    const u = testTerminal({ volume: 'closing' });
    await u.shows('#');
    for (const [name, moves] of [
      ['plain', 'same'],
      ['kept', 'new'],
      ['disowned', 'new']
    ]) {
      u.type(
        `clear; a=$(cat ${name}); sleep 0.4; [ "$a" = "$(cat ${name})" ] && echo ${name} same || echo ${name} new\r`
      );
      await u.shows(new RegExp(`^${name} (same|new)$`, 'm'));
      expect(u.screen()).toMatch(new RegExp(`^${name} ${moves}$`, 'm'));
    }
    u.type('pkill -f k.sh; pkill sleep\r');
  });
});
