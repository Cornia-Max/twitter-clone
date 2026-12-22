import { describe, expect, it } from 'vitest';
import { keystrokesFor } from './soft-input';

describe('keystrokesFor', () => {
  it('types what was added', () => {
    expect(keystrokesFor('  l', '  ls')).toBe('s');
    expect(keystrokesFor('  ', '  ls -la')).toBe('ls -la');
  });
  it('deletes what was taken away', () => {
    expect(keystrokesFor('  ls', '  l')).toBe('\x7f');
  });
  it('repeats a correction from the first letter that changed', () => {
    expect(keystrokesFor('  pyhton', '  python')).toBe('\x7f\x7f\x7f\x7fthon');
  });
  it('counts an emoji as one character and sends Enter as a carriage return', () => {
    expect(keystrokesFor('a😀', 'a')).toBe('\x7f');
    expect(keystrokesFor('ls', 'ls\n')).toBe('\r');
  });
});
