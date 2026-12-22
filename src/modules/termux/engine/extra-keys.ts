/** The keys above the keyboard: their layout from `extra-keys`, and how each one is labelled. */
export interface ExtraKey {
  /** 'ESC', 'UP', 'CTRL', any text, or with `macro` several of them separated by spaces. */
  key: string;
  macro: boolean;
  /** What the button shows. */
  display: string;
  popup?: ExtraKey;
}

export const DEFAULT_EXTRA_KEYS =
  "[['ESC','/',{key: '-', popup: '|'},'HOME','UP','END','PGUP'], ['TAB','CTRL','ALT','LEFT','DOWN','RIGHT','PGDN']]";

const ALIASES: Record<string, string> = {
  ESCAPE: 'ESC',
  CONTROL: 'CTRL',
  SHFT: 'SHIFT',
  RETURN: 'ENTER',
  FUNCTION: 'FN',
  LT: 'LEFT',
  RT: 'RIGHT',
  DN: 'DOWN',
  PAGEUP: 'PGUP',
  PAGE_UP: 'PGUP',
  'PAGE UP': 'PGUP',
  'PAGE-UP': 'PGUP',
  PAGEDOWN: 'PGDN',
  PAGE_DOWN: 'PGDN',
  'PAGE-DOWN': 'PGDN',
  DELETE: 'DEL',
  BACKSPACE: 'BKSP',
  BACKSLASH: '\\',
  QUOTE: '"',
  APOSTROPHE: "'"
};

const ARROWS = { LEFT: '←', RIGHT: '→', UP: '↑', DOWN: '↓' };
const COMMON = {
  ENTER: '↲',
  TAB: '↹',
  BKSP: '⌫',
  DEL: '⌦',
  DRAWER: '☰',
  KEYBOARD: '⌨',
  PASTE: '⎘',
  SCROLL: '⇳'
};
const PAGES = { HOME: '⇱', END: '⇲', PGUP: '⇑', PGDN: '⇓' };
const ISO = { CTRL: '⎈', ALT: '⎇', ESC: '⎋' };
const DASH = { '-': '―' };
const LABELS: Record<string, Record<string, string>> = {
  'arrows-only': ARROWS,
  'arrows-all': { ...ARROWS, ...COMMON, ...PAGES, ...DASH },
  all: { ...ARROWS, ...COMMON, ...PAGES, ...ISO, ...DASH },
  none: {},
  default: { ...ARROWS, ...COMMON, ...DASH }
};

/** Reads the forgiving JSON of Android's org.json: single quotes, bare words, `;` for `,`, comments. */
function parseLoose(text: string): unknown {
  let at = 0;
  const fail = (message: string): never => {
    throw new Error(`${message} at character ${at} of ${text}`);
  };
  const skip = (): void => {
    for (;;) {
      const blank = /^(?:\s+|\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*)/.exec(text.slice(at));
      if (!blank) return;
      at += blank[0].length;
    }
  };
  const quoted = (quote: string): string => {
    let out = '';
    for (at++; at < text.length; at++) {
      const ch = text[at];
      if (ch === quote) {
        at++;
        return out;
      }
      if (ch !== '\\') out += ch;
      else {
        const next = text[++at];
        if (next === 'u') {
          out += String.fromCharCode(parseInt(text.slice(at + 1, at + 5), 16));
          at += 4;
        } else out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[next] ?? next ?? '';
      }
    }
    return fail('Unterminated string');
  };
  const value = (): unknown => {
    skip();
    const ch = text[at];
    if (ch === undefined) return fail('End of input');
    if (ch === '"' || ch === "'") return quoted(ch);
    if (ch === '[') {
      const list: unknown[] = [];
      at++;
      for (;;) {
        skip();
        if (text[at] === undefined) return fail('Unterminated array');
        if (text[at] === ']') {
          at++;
          return list;
        }
        if (/[,;]/.test(text[at])) at++;
        else list.push(value());
      }
    }
    if (ch === '{') {
      const object: Record<string, unknown> = {};
      at++;
      for (;;) {
        skip();
        if (text[at] === undefined) return fail('Unterminated object');
        if (text[at] === '}') {
          at++;
          return object;
        }
        if (/[,;]/.test(text[at])) {
          at++;
          continue;
        }
        const name = String(value());
        skip();
        if (!/[:=]/.test(text[at] ?? '')) return fail(`Expected ':' after ${name}`);
        at += text.startsWith('=>', at) ? 2 : 1;
        object[name] = value();
      }
    }
    const [bare] = /^[^\s,;:=\]}{["'/\\#]*/.exec(text.slice(at)) ?? [''];
    if (!bare) return fail(`Unexpected '${ch}'`);
    at += bare.length;
    return bare;
  };
  const result = value();
  skip();
  return result;
}

function toKey(config: unknown, labels: Record<string, string>, upper: boolean): ExtraKey {
  const given = (typeof config === 'object' && config !== null ? config : { key: config }) as Record<
    string,
    unknown
  >;
  const name = given.key ?? given.macro;
  if (typeof name !== 'string' || (given.key !== undefined && given.macro !== undefined))
    throw new Error('A key needs either "key" or "macro"');
  const macro = given.macro !== undefined;
  const parts = (macro ? name.split(' ') : [name]).map((part) => ALIASES[part] ?? part);
  const shown =
    typeof given.display === 'string' ? given.display : parts.map((p) => labels[p] ?? p).join(' ');
  return {
    key: parts.join(' '),
    macro,
    display: upper ? shown.toUpperCase() : shown,
    ...(given.popup === undefined ? {} : { popup: toKey(given.popup, labels, upper) })
  };
}

/** Throws with a readable message when the layout is not a list of rows. */
export function parseExtraKeys(layout: string, style = 'default', upper = true): ExtraKey[][] {
  const rows = parseLoose(layout);
  if (!Array.isArray(rows) || !rows.every(Array.isArray)) throw new Error('Not a list of rows');
  const labels = LABELS[style] ?? LABELS.default;
  return (rows as unknown[][]).map((row) => row.map((key) => toKey(key, labels, upper)));
}
