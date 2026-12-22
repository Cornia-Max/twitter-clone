import { describe, expect, it } from 'vitest';
import { Tty } from './tty';

describe('a window on a machine far away', () => {
  it('shows everything later, in order, also what is written after the connection ended', async () => {
    let seen = '';
    const tty = new Tty('pts/0', 80, 24, (text) => (seen += text));
    tty.write('near ');
    tty.lag = 30;
    tty.write('one ');
    tty.write('two ');
    tty.lag = 0;
    tty.write('three');
    expect(seen).toBe('near ');
    await expect.poll(() => seen).toBe('near one two three');
  });
  it('leaves the full screen of a program that was cut off, and nothing when there was none', () => {
    let seen = '';
    const tty = new Tty('pts/0', 80, 24, (text) => (seen += text));
    tty.recover();
    expect(seen).not.toContain('\x1b[?1049l');
    tty.write('\x1b[?1049h');
    tty.recover();
    expect(seen).toContain('\x1b[?1049l');
  });
});
