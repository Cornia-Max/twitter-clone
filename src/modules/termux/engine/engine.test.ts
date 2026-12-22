import { describe, expect, it } from 'vitest';
import { parseColor, themeFrom } from './colors';
import { readConfig } from './config';
import { DEFAULT_EXTRA_KEYS, parseExtraKeys } from './extra-keys';
import { controlOf, fnKey, namedKey, withModifiers } from './key-codes';
import { parseProperties } from './properties';

describe('termux.properties', () => {
  it('reads comments, continued lines and escapes like Java', () => {
    expect(
      parseProperties(
        "# c\n! d\n  back-key = escape\nextra-keys = [['ESC', \\\n   'TAB']]\nk\\=1:v\\\\w\nbare\n"
      )
    ).toEqual({ 'back-key': 'escape', 'extra-keys': "[['ESC', 'TAB']]", 'k=1': 'v\\w', bare: '' });
  });
  it('falls back to defaults for values the app would refuse', () => {
    const { config, errors } = readConfig(
      'terminal-toolbar-height=9\nbell-character=loud\nextra-keys=[[',
      ''
    );
    expect(config.toolbarHeight).toBe(1);
    expect(config.bell).toBe('vibrate');
    expect(config.extraKeys).toHaveLength(2);
    expect(errors[0]).toMatch(/extra-keys/);
  });
});

describe('extra keys', () => {
  it('lays out the two default rows', () => {
    const rows = parseExtraKeys(DEFAULT_EXTRA_KEYS);
    expect(rows.map((row) => row.map((k) => k.display))).toEqual([
      ['ESC', '/', '―', 'HOME', '↑', 'END', 'PGUP'],
      ['↹', 'CTRL', 'ALT', '←', '↓', '→', 'PGDN']
    ]);
    expect(rows[0][2].popup?.key).toBe('|');
  });
  it('knows aliases, macros, own labels and styles', () => {
    const [[a, b, c]] = parseExtraKeys(
      `[[{key: ESCAPE, popup: {macro: "CTRL f d", display: "tmux exit"}}, {macro: 'CTRL f BACKSPACE'}, QUOTE]]`,
      'all'
    );
    expect(a).toEqual({
      key: 'ESC',
      macro: false,
      display: '⎋',
      popup: { key: 'CTRL f d', macro: true, display: 'TMUX EXIT' }
    });
    expect(b).toMatchObject({ key: 'CTRL f BKSP', display: '⎈ F ⌫' });
    expect(c.key).toBe('"');
  });
  it('refuses what is not a matrix', () => {
    expect(() => parseExtraKeys("['ESC']")).toThrow();
    expect(() => parseExtraKeys("[['ESC']")).toThrow(/Unterminated/);
  });
});

describe('keys', () => {
  it('sends cursor keys by mode and modifier', () => {
    expect(namedKey('UP')).toBe('\x1b[A');
    expect(namedKey('UP', {}, true)).toBe('\x1bOA');
    expect(namedKey('LEFT', { ctrl: true }, true)).toBe('\x1b[1;5D');
    expect(namedKey('PGDN', { shift: true })).toBe('\x1b[6;2~');
    expect(namedKey('F5')).toBe('\x1b[15~');
    expect(namedKey('nope')).toBeNull();
  });
  it('turns characters into control codes', () => {
    expect(controlOf('c')).toBe('\x03');
    expect(controlOf(' ')).toBe('\0');
    expect(controlOf('/')).toBe('\x1f');
    expect(withModifiers('d', { ctrl: true, alt: true })).toBe('\x1b\x04');
    expect(withModifiers('\x1b[A', { ctrl: true })).toBe('\x1b[A');
  });
  it('maps volume up combinations', () => {
    expect(fnKey('w', false)).toEqual({ send: '\x1b[A' });
    expect(fnKey('h', false)).toEqual({ send: '~' });
    expect(fnKey('0', false)).toEqual({ send: '\x1b[21~' });
    expect(fnKey('q', false)).toEqual({ app: 'toolbar' });
  });
});

describe('colours', () => {
  it('reads every notation', () => {
    expect(parseColor('#fff')).toBe('#ffffff');
    expect(parseColor('rgb:80/0/ffff')).toBe('#8000ff');
    expect(parseColor('red')).toBeNull();
  });
  it('makes the cursor dark on a light background', () => {
    const { theme, errors } = themeFrom({
      background: '#fdf6e3',
      color1: '#dc322f',
      color99: '#010203',
      x: '#000'
    });
    expect(theme.cursor).toBe('#000000');
    expect(theme.red).toBe('#dc322f');
    expect(theme.extendedAnsi?.[83]).toBe('#010203');
    expect(theme.extendedAnsi?.[0]).toBe('#000000');
    expect(errors).toEqual(["Invalid property: 'x'"]);
  });
});
