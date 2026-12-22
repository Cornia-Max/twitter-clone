export interface Key {
  /** 'char' for printable input, otherwise the key's name. */
  name:
    | 'char'
    | 'enter'
    | 'tab'
    | 'backspace'
    | 'escape'
    | 'up'
    | 'down'
    | 'left'
    | 'right'
    | 'home'
    | 'end'
    | 'delete'
    | 'insert'
    | 'pageup'
    | 'pagedown'
    | 'backtab'
    | 'paste'
    | 'mouse'
    | 'f1'
    | 'f2'
    | 'f3'
    | 'f4'
    | 'f5'
    | 'f6'
    | 'f7'
    | 'f8'
    | 'f9'
    | 'f10';
  /** The character, the letter of a ctrl/alt chord, or pasted text. */
  ch: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** Bytes as they arrived, to forward to a program inside tmux. */
  raw: string;
}

const CSI: Record<string, Key['name']> = {
  A: 'up',
  B: 'down',
  C: 'right',
  D: 'left',
  H: 'home',
  F: 'end',
  Z: 'backtab',
  P: 'f1',
  Q: 'f2',
  R: 'f3',
  S: 'f4',
  '1~': 'home',
  '2~': 'insert',
  '3~': 'delete',
  '4~': 'end',
  '5~': 'pageup',
  '6~': 'pagedown',
  '7~': 'home',
  '8~': 'end',
  '11~': 'f1',
  '12~': 'f2',
  '13~': 'f3',
  '14~': 'f4',
  '15~': 'f5',
  '17~': 'f6',
  '18~': 'f7',
  '19~': 'f8',
  '20~': 'f9',
  '21~': 'f10'
};

const PLAIN = /[^\x00-\x1f\x7f]+/y;
/** Ordinary text from this position on, which needs no decoding. */
export function plainRun(data: string, at: number): string {
  PLAIN.lastIndex = at;
  return PLAIN.exec(data)?.[0] ?? '';
}

/** Splits what a terminal sends into key presses. */
export function decodeKeys(data: string, most = Infinity): Key[] {
  const keys: Key[] = [];
  const add = (name: Key['name'], raw: string, extra: Partial<Key> = {}): void =>
    void keys.push({ name, ch: '', ctrl: false, alt: false, shift: false, raw, ...extra });
  let at = 0;
  while (at < data.length && keys.length < most) {
    const rest = data.slice(at);
    if (rest.startsWith('\x1b[200~')) {
      const end = rest.indexOf('\x1b[201~');
      const raw = end < 0 ? rest : rest.slice(0, end + 6);
      add('paste', raw, { ch: raw.slice(6, end < 0 ? undefined : -6).replace(/\r\n?/g, '\n') });
      at += raw.length;
      continue;
    }
    const mouse = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])/.exec(rest);
    if (mouse) {
      add('mouse', mouse[0], { ch: mouse[1] });
      at += mouse[0].length;
      continue;
    }
    const sequence = /^\x1b(?:\[|O)(?:(\d+)(?:;(\d+))?)?([A-Za-z~])/.exec(rest);
    if (sequence) {
      const [raw, number, modifier, final] = sequence;
      const name = final === '~' ? CSI[`${number}~`] : CSI[final];
      const bits = Number(modifier ?? 1) - 1;
      if (name) add(name, raw, { shift: !!(bits & 1), alt: !!(bits & 2), ctrl: !!(bits & 4) });
      at += raw.length;
      continue;
    }
    if (rest[0] === '\x1b') {
      if (rest.length === 1) {
        add('escape', '\x1b');
        at++;
        continue;
      }
      const [next] = decodeKeys(rest.slice(1), 1);
      if (next.name === 'escape') add('escape', '\x1b');
      else {
        keys.push({ ...next, alt: true, raw: `\x1b${next.raw}` });
        at += next.raw.length;
      }
      at++;
      continue;
    }
    const ch = String.fromCodePoint(rest.codePointAt(0) ?? 0);
    at += ch.length;
    const code = ch.charCodeAt(0);
    if (ch === '\r' || ch === '\n') add('enter', ch);
    else if (ch === '\t') add('tab', ch);
    else if (ch === '\x7f' || ch === '\b') add('backspace', ch);
    else if (code < 32) add('char', ch, { ctrl: true, ch: String.fromCharCode(code + 64).toLowerCase() });
    else add('char', ch, { ch });
  }
  return keys;
}

/** A key as one short string for tables and switches: 'a', '^c', 'M-x', 'up'. */
export const press = ({ name, ch, ctrl, alt }: Key): string =>
  `${alt ? 'M-' : ''}${name === 'char' ? `${ctrl ? '^' : ''}${ch}` : name}`;
