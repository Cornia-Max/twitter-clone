import { afterEach, describe, expect, it } from 'vitest';
import { vfs } from '@/kernel/vfs';
import { testTerminal } from './harness';
import { allHosts, forgetHosts } from './host/host';
import { noteRunning } from './host/schedule';
import { terminals } from './session';

/** The screen ends with a prompt that waits. */
const PROMPT = /#$/;
const UP = '\x1b[A';
const CTRL = (key: string): string => String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64);
const last = (screen: string): string => screen.split('\n').at(-1) ?? '';

afterEach(() => terminals.list().forEach((s) => s.close()));

describe('command line', () => {
  it('shows a prompt, runs lines and keeps history', async () => {
    const t = testTerminal();
    await t.shows('root@box:/workspace#');
    t.type('echo $((6*7))\r');
    await t.shows('\n42\n');
    t.type('echo !!:1\r');
    await t.shows(/42\n.*!!:1\necho .*\n42\n.*#$/);
    t.type(`${UP}${UP}`);
    await t.shows(/# echo \$\(\(6\*7\)\)$/);
    t.type('\x7f\x7f + 1))\r');
    await t.shows('\n43\n');
    t.type(`${CTRL('r')}6*7`);
    await t.shows("(reverse-i-search)`6*7'");
    t.type(CTRL('g'));
  });

  it('takes what was typed while a program ran', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('echo first\r');
    await t.shows('\nfirst\n');
    t.type(`sleep 0.1\r${UP}${UP}\r`);
    await t.shows(/first\n[^]*sleep 0.1\n[^]*\nfirst\n/);
    t.type('read name; echo "<$name>"\rada\recho next\r');
    await t.shows('\n<ada>\n');
    await t.shows('\nnext\n');
  });

  it('says how a signal ended a program, and goes on with the loop around it', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('for n in 0.31 0.01; do (sleep 0.1; pkill -9 -f "sleep 0.31") & sleep $n; echo "rc $?"; done\r');
    await t.shows(/Killed\nrc 137\n[^]*rc 0\n/);
  });

  it('edits in the middle of the line', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type(`cho one three\x1b[H\x1b[3~${CTRL('a')}echo ${CTRL('e')}${CTRL('w')}two\r`);
    await t.shows('\nho one two'.slice(1));
    t.type(`echo a b c${CTRL('u')}printf 'kept\\n'\r`);
    await t.shows('\nkept\n');
  });

  it('completes commands, paths and git branches', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('mkdir -p project/src && touch project/src/train.py project/src/tokens.py\r');
    await t.shows(/tokens.py\n.*#$/);
    t.type('cat pro\ts\ttr\t');
    await t.shows('cat project/src/train.py');
    t.type(`${CTRL('u')}ls project/src/t\t\t`);
    await t.shows(/tokens\.py\s+train\.py/);
  });

  it('asks for more until a statement is complete', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('for i in 1 2; do\recho n$i\rdone\r');
    const screen = await t.shows('n2');
    expect(screen).toContain('> echo n$i');
  });
});

describe('jobs', () => {
  it('interrupts, suspends and resumes', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('sleep 100\r');
    await expect.poll(() => t.session.foreground).toBe('sleep');
    t.type(CTRL('c'));
    await t.shows('^C');
    t.type('echo $?\r');
    await t.shows('\n130\n');
    t.type('sleep 200\r');
    await expect.poll(() => t.session.foreground).toBe('sleep');
    t.type(CTRL('z'));
    await t.shows('[1]+  Stopped                 sleep 200');
    t.type('bg\rjobs\r');
    await t.shows('[1]+  Running                 sleep 200 &');
    t.type('kill %1\r\r');
    await t.shows('Terminated');
  });
  it('announces what ended in the background', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('sleep 0.05 &\r');
    await t.shows(/\[1\] \d+/);
    await new Promise((resolve) => setTimeout(resolve, 100));
    t.type('\r');
    await t.shows(/\[1\]\+\s+Done\s+sleep 0.05/);
  });
});

describe('editors', () => {
  it('nano writes a file', async () => {
    const t = testTerminal({ volume: 'nano' });
    await t.shows(PROMPT);
    t.type('nano notes.txt\r');
    await t.shows('GNU nano');
    t.type('first line\rsecond');
    await t.shows('second');
    t.type(CTRL('o'));
    await t.shows('File Name to Write: notes.txt');
    t.type('\r');
    await t.shows('Wrote 2 lines');
    t.type(CTRL('x'));
    await t.shows(PROMPT);
    expect(t.screen()).not.toContain('GNU nano');
    expect(await vfs.readText('nano', '/notes.txt')).toBe('first line\nsecond\n');
  });
  it('vim inserts, moves, deletes, substitutes and saves', async () => {
    const t = testTerminal({ volume: 'vim' });
    await vfs.write('vim', '/a.py', 'one\ntwo\nthree\n');
    await t.shows(PROMPT);
    t.type('vim a.py\r');
    await t.shows('"a.py" 3L, 14B');
    t.type('jddGoadded');
    await t.shows('-- INSERT --');
    t.type('\x1b:%s/three/3/\r');
    await t.shows(/^3$/m);
    t.type(':q\r');
    await t.shows('E37: No write since last change (add ! to override)');
    t.type(':wq\r');
    await t.shows(PROMPT);
    await expect.poll(() => vfs.readText('vim', '/a.py')).toBe('one\n3\nadded\n');
  });
});

describe('tmux', () => {
  it('hands what was exported on to its panes', async () => {
    const t = testTerminal();
    await t.shows(PROMPT);
    t.type('export HF_TOKEN=hf_handed_on\r');
    t.type(
      'tmux new -d "echo token=$HF_TOKEN > /tmp/a; env > /tmp/b"; sleep 0.5; grep -c hf_handed_on /tmp/b\r'
    );
    await t.shows(/\n1\n/);
    t.type('tmux\r');
    await t.shows(/\[\d\] 0:bash\*/);
    t.type('echo "is $HF_TOKEN in $TERM"\r');
    await t.shows('is hf_handed_on in tmux-256color');
    t.type('tmux kill-server\r');
    await t.shows('[server exited]');
  });
  it('keeps programs running while detached, in several windows and panes', async () => {
    const t = testTerminal({ volume: 'mux' });
    await t.shows(PROMPT);
    t.type('tmux new -s train\r');
    await t.shows(/\[train\] 0:bash\*/);
    t.type('for i in $(seq 30); do echo step $i; sleep 0.05; done\r');
    await t.shows('step 2');
    t.type(`${CTRL('b')}d`);
    await t.shows('[detached (from session train)]');
    t.type('tmux ls\r');
    await t.shows(/train: 1 windows \(created /);
    await new Promise((resolve) => setTimeout(resolve, 200));

    const other = testTerminal({ volume: 'mux' });
    await other.shows(PROMPT);
    other.type('tmux attach -t train\r');
    await other.shows('step 9');
    other.type(`${CTRL('b')}%`);
    await other.shows('│');
    other.type('echo right side\r');
    await other.shows(/│right side/);
    other.type(`${CTRL('b')}c`);
    await other.shows(/0:bash- 1:bash\*/);
    other.type(`tmux kill-server\r`);
    await other.shows('[server exited]');
    expect(last(other.screen())).toBe('root@box:/workspace#');
  });
});

it('replays its screen to a window that opens later', async () => {
  const t = testTerminal();
  await t.shows(PROMPT);
  t.type('echo still here\r');
  await t.shows('\nstill here\n');
  let seen = '';
  terminals.get(t.session.id)?.attach({ cols: 80, rows: 24, write: (d) => (seen += d) });
  expect(seen).toContain('still here');
  t.type('exit\r');
  await t.shows('press Enter to start again');
  expect(t.session.status).toBe('exited');
});

describe('after a reload', () => {
  it('says once what stopped with the page', async () => {
    const before = testTerminal({ volume: 'phone' });
    await before.shows('$');
    before.type("printf 'sleep 30\\n' > train.sh; nohup bash train.sh > log 2>&1 &\r");
    await before.shows(/^\[1\] \d+$/m);
    const look = (): void => allHosts().forEach(noteRunning);
    look();
    look();
    forgetHosts();
    const after = testTerminal({ volume: 'phone', rows: 60 });
    expect((await after.shows('stopped with the page')).replace(/\s+/g, ' ')).toContain(
      'nohup bash train.sh > log 2>&1 was still running here'
    );
    const later = testTerminal({ volume: 'phone', rows: 60 });
    await later.shows(/\$$/);
    expect(later.screen()).not.toContain('stopped with the page');
  });
});
