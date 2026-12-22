/** Shell patterns. A backslash makes the next character literal (quoted text arrives escaped). */
export function globToRegex(
  pattern: string,
  options: { path?: boolean; dotless?: boolean; ignoreCase?: boolean } = {}
): RegExp {
  const any = options.path ? '[^/]' : '[\\s\\S]';
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) out += escapeRegex(pattern[++i]);
    else if (c === '*' && !(pattern[i + 1] === '(' && closing(pattern, i + 1) > 0)) {
      while (pattern[i + 1] === '*') i++;
      out += `${any}*`;
    } else if (/[?*+@!]/.test(c) && pattern[i + 1] === '(' && closing(pattern, i + 1) > 0) {
      const end = closing(pattern, i + 1);
      const inner = alternatives(pattern.slice(i + 2, end)).map((a) =>
        globToRegex(a, { path: options.path }).source.slice(1, -1)
      );
      const group = `(?:${inner.join('|')})`;
      if (c === '!')
        out += `(?!${group}${globToRegex(pattern.slice(end + 1), { path: options.path }).source.slice(1)})${any}*`;
      else out += group + { '?': '?', '*': '*', '+': '+', '@': '' }[c as '?'];
      i = end;
    } else if (c === '?') out += any;
    else if (c === '[') {
      let end = i + 1;
      if (pattern[end] === '!' || pattern[end] === '^') end++;
      if (pattern[end] === ']') end++;
      while (end < pattern.length && pattern[end] !== ']')
        end += pattern.startsWith('[:', end) ? pattern.indexOf(':]', end) + 2 - end || 1 : 1;
      if (end >= pattern.length) out += '\\[';
      else {
        const body = pattern
          .slice(i + 1, end)
          .replace(/^[!^]/, '^')
          .replace(/\[:(\w+):\]/g, (_, name: string) => CLASSES[name] ?? '')
          .replace(/\\(?![\\\]dws-])/g, '')
          .replace(/^(\^?)\]/, '$1\\]')
          .replace(/\[/g, '\\[');
        out += `[${body}]`;
        i = end;
      }
    } else out += escapeRegex(c);
  }
  return new RegExp(`^${options.dotless ? '(?!\\.)' : ''}${out}$`, options.ignoreCase ? 'i' : '');
}

/** Index of the parenthesis that closes the one at `open`, or -1. */
function closing(pattern: string, open: number): number {
  for (let depth = 0, i = open; i < pattern.length; i++) {
    if (pattern[i] === '\\') i++;
    else if (pattern[i] === '(') depth++;
    else if (pattern[i] === ')' && !--depth) return i;
  }
  return -1;
}
/** a|b(c|d) as its two parts. */
function alternatives(text: string): string[] {
  const out = [''];
  for (let depth = 0, i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '|' && !depth) {
      out.push('');
      continue;
    }
    if (c === '(') depth++;
    if (c === ')') depth--;
    out[out.length - 1] += c === '\\' ? c + (text[++i] ?? '') : c;
  }
  return out;
}

export const CLASSES: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: '\\s',
  blank: ' \\t',
  punct: '!-\\/:-@\\[-`{-~',
  xdigit: '0-9a-fA-F',
  cntrl: '\\x00-\\x1f',
  print: '\\x20-\\x7e',
  graph: '\\x21-\\x7e'
};

export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export const escapeGlob = (text: string): string => text.replace(/[*?[\]\\]/g, '\\$&');
export const hasGlob = (pattern: string): boolean => /(^|[^\\])(\\\\)*([*?[]|[+@!]\()/.test(pattern);
export const unescapeGlob = (pattern: string): string => pattern.replace(/\\([\s\S])/g, '$1');
