export interface Modifiers {
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
}

/** Final letter of `ESC [ … X`; the cursor keys change to `ESC O X` when the program asks for it. */
const CURSOR: Record<string, string> = { UP: 'A', DOWN: 'B', RIGHT: 'C', LEFT: 'D', HOME: 'H', END: 'F' };
const TILDE: Record<string, number> = {
  INS: 2,
  DEL: 3,
  PGUP: 5,
  PGDN: 6,
  F5: 15,
  F6: 17,
  F7: 18,
  F8: 19,
  F9: 20,
  F10: 21,
  F11: 23,
  F12: 24
};
const SS3: Record<string, string> = { F1: 'P', F2: 'Q', F3: 'R', F4: 'S' };

/** What a terminal sends for a named key, or null for a name that is no key. */
export function namedKey(name: string, mods: Modifiers = {}, applicationCursor = false): string | null {
  const modifier = 1 + (mods.shift ? 1 : 0) + (mods.alt ? 2 : 0) + (mods.ctrl ? 4 : 0);
  const plain = modifier === 1;
  if (CURSOR[name])
    return plain
      ? `\x1b${applicationCursor ? 'O' : '['}${CURSOR[name]}`
      : `\x1b[1;${modifier}${CURSOR[name]}`;
  if (TILDE[name]) return `\x1b[${TILDE[name]}${plain ? '' : `;${modifier}`}~`;
  if (SS3[name]) return plain ? `\x1bO${SS3[name]}` : `\x1b[1;${modifier}${SS3[name]}`;
  const prefix = mods.alt ? '\x1b' : '';
  switch (name) {
    case 'ESC':
      return `${prefix}\x1b`;
    case 'ENTER':
      return `${prefix}\r`;
    case 'TAB':
      return mods.shift ? '\x1b[Z' : `${prefix}\t`;
    case 'BKSP':
      return `${prefix}${mods.ctrl ? '\b' : '\x7f'}`;
    case 'SPACE':
      return `${prefix}${mods.ctrl ? '\0' : ' '}`;
    default:
      return null;
  }
}

/** Ctrl on a character, with the digits standing in for what a phone keyboard hides. */
export function controlOf(ch: string): string {
  if (/^[a-z]$/i.test(ch)) return String.fromCharCode(ch.toUpperCase().charCodeAt(0) - 64);
  const code = {
    ' ': 0,
    '2': 0,
    '[': 27,
    '3': 27,
    '\\': 28,
    '4': 28,
    ']': 29,
    '5': 29,
    '^': 30,
    '6': 30,
    _: 31,
    '7': 31,
    '/': 31,
    '8': 127
  }[ch];
  return code === undefined ? ch : String.fromCharCode(code);
}

/** Typed text with Ctrl or Alt held. Escape sequences and pastes pass unchanged. */
export function withModifiers(data: string, mods: Modifiers): string {
  if ([...data].length !== 1) return data;
  const ch = mods.shift ? data.toUpperCase() : data;
  return `${mods.alt ? '\x1b' : ''}${mods.ctrl ? controlOf(ch) : ch}`;
}

const FN_KEYS: Record<string, string> = {
  w: 'UP',
  a: 'LEFT',
  s: 'DOWN',
  d: 'RIGHT',
  p: 'PGUP',
  n: 'PGDN',
  t: 'TAB',
  i: 'INS',
  e: 'ESC',
  '1': 'F1',
  '2': 'F2',
  '3': 'F3',
  '4': 'F4',
  '5': 'F5',
  '6': 'F6',
  '7': 'F7',
  '8': 'F8',
  '9': 'F9',
  '0': 'F10'
};
const FN_TEXT: Record<string, string> = {
  h: '~',
  u: '_',
  l: '|',
  '.': '\x1c',
  b: '\x1bb',
  f: '\x1bf',
  x: '\x1bx'
};

/** Volume up (or the FN key) held with a letter. `volume` and `toolbar` are for the app, not the program. */
export function fnKey(
  ch: string,
  applicationCursor: boolean
): { send: string } | { app: 'volume' | 'toolbar' } {
  const key = ch.toLowerCase();
  if (key === 'v') return { app: 'volume' };
  if (key === 'q' || key === 'k') return { app: 'toolbar' };
  const name = FN_KEYS[key];
  return { send: name ? (namedKey(name, {}, applicationCursor) ?? '') : (FN_TEXT[key] ?? ch) };
}
