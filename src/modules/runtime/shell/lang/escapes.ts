/**
 * Text with bytes that are no valid UTF-8 (`printf '\xff'`) keeps each of them as a lone surrogate U+DC80..U+DCFF, like
 * Python's surrogateescape; the streams turn them back into the byte.
 */
export function fromBytes(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const size =
      b < 0x80 ? 1 : b >= 0xc2 && b < 0xe0 ? 2 : b >= 0xe0 && b < 0xf0 ? 3 : b >= 0xf0 && b < 0xf5 ? 4 : 0;
    let code = size === 1 ? b : b & (0x7f >> size);
    let good = size > 0 && i + size <= bytes.length;
    for (let k = 1; good && k < size; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) good = false;
      code = (code << 6) | (bytes[i + k] & 0x3f);
    }
    if (good && !(code >= 0xd800 && code < 0xe000)) {
      out += String.fromCodePoint(code);
      i += size;
    } else {
      out += String.fromCharCode(b < 0x80 ? b : 0xdc00 + b);
      i++;
    }
  }
  return out;
}

const SINGLE: Record<string, string> = {
  n: '\n',
  t: '\t',
  r: '\r',
  a: '\x07',
  b: '\b',
  e: '\x1b',
  E: '\x1b',
  f: '\f',
  v: '\v',
  '\\': '\\',
  "'": "'",
  '"': '"',
  '?': '?'
};

/**
 * Backslash escapes, as each user of them knows them: $'...', echo -e, the format of printf and its %b.
 * `stop` says that \c ended the output.
 */
export function unescape(
  text: string,
  mode: 'ansi' | 'echo' | 'format' | 'b'
): { text: string; stop: boolean } {
  if (!text.includes('\\')) return { text, stop: false };
  let out = '';
  let bytes: number[] = [];
  const flush = (): void => {
    if (bytes.length) out += fromBytes(bytes);
    bytes = [];
  };
  const digits = (from: number, most: number, set: RegExp): string => {
    let to = from;
    while (to < from + most && to < text.length && set.test(text[to])) to++;
    return text.slice(from, to);
  };
  const HEX = /[0-9a-fA-F]/;
  const OCTAL = /[0-7]/;
  for (let i = 0; i < text.length;) {
    if (text[i] !== '\\' || i + 1 >= text.length) {
      const next = text.indexOf('\\', i + 1);
      const end = next < 0 ? text.length : next;
      flush();
      out += text.slice(i, end);
      i = end;
      continue;
    }
    const c = text[i + 1];
    if (c === 'x') {
      const braced = mode === 'ansi' && text[i + 2] === '{';
      const hex = digits(i + (braced ? 3 : 2), braced ? 8 : 2, HEX);
      if (hex) {
        bytes.push(parseInt(hex, 16) & 255);
        i += 2 + hex.length + (braced ? (text[i + 3 + hex.length] === '}' ? 2 : 1) : 0);
        continue;
      }
    } else if (c === 'u' || c === 'U') {
      const hex = digits(i + 2, c === 'u' ? 4 : 8, HEX);
      if (hex) {
        flush();
        const code = parseInt(hex, 16);
        out += code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
        i += 2 + hex.length;
        continue;
      }
    } else if (c === '0' && (mode === 'echo' || mode === 'b')) {
      const octal = digits(i + 2, 3, OCTAL);
      bytes.push(parseInt(octal || '0', 8) & 255);
      i += 2 + octal.length;
      continue;
    } else if (OCTAL.test(c) && mode !== 'echo') {
      const octal = digits(i + 1, 3, OCTAL);
      bytes.push(parseInt(octal, 8) & 255);
      i += 1 + octal.length;
      continue;
    } else if (c === 'c') {
      if (mode === 'ansi' && i + 2 < text.length) {
        flush();
        out += text[i + 2] === '?' ? '\x7f' : String.fromCharCode(text.charCodeAt(i + 2) & 0x1f);
        i += 3;
        continue;
      }
      if (mode === 'echo' || mode === 'b') {
        flush();
        return { text: out, stop: true };
      }
    } else if (c in SINGLE && !(mode === 'echo' && /['"?]/.test(c)) && !(mode === 'b' && c === '?')) {
      flush();
      out += SINGLE[c];
      i += 2;
      continue;
    }
    flush();
    out += `\\${c}`;
    i += 2;
  }
  flush();
  return { text: out, stop: false };
}

/** Escapes of $'...', awk strings and the like. */
export const unescapeAnsi = (text: string): string => unescape(text, 'b').text;

const NAMED: Record<string, string> = {
  '\x07': '\\a',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\v': '\\v',
  '\f': '\\f',
  '\r': '\\r',
  '\x1b': '\\E',
  '\\': '\\\\',
  "'": "\\'"
};
export const needsAnsi = (text: string): boolean =>
  /[\x00-\x1f\x7f\udc80-\udcff]/.test(text) && hasControls(text);
const hasControls = (text: string): boolean =>
  /[\x00-\x1f\x7f]/.test(text) || /(^|[^\ud800-\udbff])[\udc80-\udcff]/.test(text);
/** $'...' */
export const ansiQuote = (text: string): string =>
  `$'${[...text]
    .map((ch) => {
      const code = ch.codePointAt(0) as number;
      if (ch in NAMED) return NAMED[ch];
      if (code < 32 || code === 127) return `\\${code.toString(8).padStart(3, '0')}`;
      if (code >= 0xdc80 && code <= 0xdcff) return `\\${(code - 0xdc00).toString(8)}`;
      return ch;
    })
    .join('')}'`;

/** 'a b', as `set`, `alias` and xtrace write it. */
export const singleQuote = (text: string): string => `'${text.replace(/'/g, "'\\''")}'`;
/** ${x@Q} and `declare -p` of a function's arguments: always quoted. */
export const reusable = (text: string): string => (needsAnsi(text) ? ansiQuote(text) : singleQuote(text));
const METAS = /[ \t\n'"\\$`|&;()<>*?[\]!{}^]|^[~#]|[:=]~/;
/** What `set -x` prints: quoted only when a shell would read it differently. */
export function traceQuote(text: string): string {
  if (text === '') return "''";
  return METAS.test(text) ? singleQuote(text) : needsAnsi(text) ? ansiQuote(text) : text;
}
/** The values in the list of `set`: the same, but control characters come first. */
export const listQuote = (text: string): string =>
  needsAnsi(text) ? ansiQuote(text) : METAS.test(text) ? singleQuote(text) : text;
/** printf %q */
export function backslashQuote(text: string): string {
  if (text === '') return "''";
  if (needsAnsi(text)) return ansiQuote(text);
  return text.replace(/[ '"\\$`|&;()<>*?[\]!{}^,]/g, '\\$&').replace(/^[~#]|(?<=[:=])~/g, '\\$&');
}
/** "a b", as `declare -p` writes values. */
export const doubleQuote = (text: string): string =>
  needsAnsi(text) ? ansiQuote(text) : `"${text.replace(/["\\$`]/g, '\\$&')}"`;
