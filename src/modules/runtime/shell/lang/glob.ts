/** Shell patterns. A backslash makes the next character literal (quoted text arrives escaped). */
export function globToRegex(
  pattern: string,
  options: { path?: boolean; dotless?: boolean; ignoreCase?: boolean } = {}
): RegExp {
  return new RegExp(
    `^${options.dotless ? '(?!\\.)' : ''}${globSource(pattern, options.path)}$`,
    options.ignoreCase ? 'iu' : 'u'
  );
}

/** The regular expression that matches what a pattern matches, without anchors. `lazy`: as little as possible. */
export function globSource(pattern: string, path = false, lazy = false): string {
  const any = path ? '[^/]' : '[\\s\\S]';
  const star = lazy ? `${any}*?` : `${any}*`;
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && i + 1 < pattern.length) out += escapeRegex(pattern[++i]);
    else if (/[?*+@!]/.test(c) && pattern[i + 1] === '(' && closing(pattern, i + 1) > 0) {
      const end = closing(pattern, i + 1);
      const inner = alternatives(pattern.slice(i + 2, end)).map((a) => globSource(a, path, lazy));
      const group = `(?:${inner.join('|')})`;
      if (c === '!') out += `(?:(?!${group}${globSource(pattern.slice(end + 1), path, lazy)}$)${star})`;
      else
        out += group + { '?': '?', '*': '*', '+': '+', '@': '' }[c as '?'] + (lazy && c !== '@' ? '?' : '');
      i = end;
    } else if (c === '*') {
      while (pattern[i + 1] === '*' && pattern[i + 2] !== '(') i++;
      out += star;
    } else if (c === '?') out += any;
    else if (c === '[') {
      const found = bracket(pattern, i);
      if (found) {
        out += found.source;
        i = found.end;
      } else out += '\\[';
    } else out += escapeRegex(c);
  }
  return out;
}

/** [a-z], [!x], [[:alpha:]_]: as a class of a regular expression; null when the bracket is never closed. */
function bracket(pattern: string, open: number): { source: string; end: number } | null {
  let i = open + 1;
  const negate = pattern[i] === '!' || pattern[i] === '^';
  if (negate) i++;
  let body = '';
  for (let first = true; ; first = false) {
    const c = pattern[i];
    if (c === undefined) return null;
    if (c === ']' && !first) break;
    const named = /^\[([:.=])(.*?)\1\]/.exec(pattern.slice(i, i + 20));
    if (named) {
      body +=
        named[1] === ':'
          ? (CLASSES[named[2]] ?? '') + (BEYOND[named[2]] ?? '')
          : named[2].replace(/[\\\]^-]/g, '\\$&');
      i += named[0].length;
      continue;
    }
    if (c === '\\') {
      const next = pattern[i + 1];
      if (next === undefined) return null;
      body += next.replace(/[\\\][^-]/, '\\$&');
      i += 2;
      continue;
    }
    const code = String.fromCodePoint(pattern.codePointAt(i) as number);
    if (code === '-') {
      const last = pattern[i + 1] === ']';
      body += first || last ? '\\-' : '-';
    } else body += code.replace(/[\\\][^]/, '\\$&');
    i += code.length;
  }
  const source = `[${negate ? '^' : ''}${body}]`;
  try {
    new RegExp(source, 'u');
    return { source: body ? source : negate ? '[\\s\\S]' : '(?!)', end: i };
  } catch {
    // [z-a] matches nothing.
    return { source: '(?!)', end: i };
  }
}

const matchers = new Map<string, RegExp>();
const cached = (key: string, make: () => RegExp): RegExp => {
  let regex = matchers.get(key);
  if (!regex) {
    if (matchers.size > 500) matchers.clear();
    matchers.set(key, (regex = make()));
  }
  regex.lastIndex = 0;
  return regex;
};
/** Whether the whole text matches: case, [[ == ]]. */
export function matches(pattern: string, text: string, ignoreCase = false): boolean {
  if (pattern === '*') return true;
  if (!ignoreCase && !/[*?[\\(]/.test(pattern)) return pattern === text;
  return cached(`${ignoreCase ? 'i' : 'm'}${pattern}`, () => globToRegex(pattern, { ignoreCase })).test(text);
}
/** ${x#pattern}, ##, % and %%: what is left. */
export function strip(value: string, op: string, pattern: string): string {
  const front = op[0] === '#';
  if (!/[*?[\\(]/.test(pattern)) {
    if (!pattern) return value;
    if (front) return value.startsWith(pattern) ? value.slice(pattern.length) : value;
    return value.endsWith(pattern) ? value.slice(0, -pattern.length) : value;
  }
  if (/[?*+@!]\(/.test(pattern)) {
    // Alternatives of different lengths: the first that fits need not be the shortest or longest.
    const whole = cached(`m${pattern}`, () => globToRegex(pattern));
    for (let i = 0; i <= value.length; i++) {
      const size = op.length === 2 ? value.length - i : i;
      if (whole.test(front ? value.slice(0, size) : value.slice(value.length - size)))
        return front ? value.slice(size) : value.slice(0, value.length - size);
    }
    return value;
  }
  const regex = cached(op + pattern, () => {
    if (front) return new RegExp(`^${globSource(pattern, false, op.length === 1)}`, 'u');
    return op.length === 2
      ? new RegExp(`${globSource(pattern)}$`, 'u')
      : new RegExp(`^([\\s\\S]*)${globSource(pattern)}$`, 'u');
  });
  const found = regex.exec(value);
  if (!found) return value;
  if (front) return value.slice(found[0].length);
  return op.length === 2 ? value.slice(0, found.index) : found[1];
}
/** The regular expression behind ${x/pattern/...}; `op` is /, //, /# or /%. */
export const replacer = (op: string, pattern: string, ignoreCase = false): RegExp =>
  cached(`${op}${ignoreCase}${pattern}`, () => {
    const source = globSource(pattern);
    return new RegExp(
      op === '/#' ? `^(?:${source})` : op === '/%' ? `(?:${source})$` : source,
      (op === '//' ? 'gu' : 'u') + (ignoreCase ? 'i' : '')
    );
  });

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
  graph: '\\x21-\\x7e',
  word: '\\w'
};

/** What the classes hold outside ASCII. */
const BEYOND: Record<string, string> = {
  alpha: '\\p{L}',
  alnum: '\\p{L}\\p{Nd}',
  upper: '\\p{Lu}',
  lower: '\\p{Ll}',
  print: '\\u00a0-\\ud7ff\\ue000-\\u{10ffff}',
  graph: '\\u00a1-\\ud7ff\\ue000-\\u{10ffff}'
};

export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export const escapeGlob = (text: string): string => text.replace(/[*?[\]\\()|!^-]/g, '\\$&');
export const hasGlob = (pattern: string): boolean => /(^|[^\\])(\\\\)*([*?]|\[[^]+\]|[+@!]\()/.test(pattern);
export const unescapeGlob = (pattern: string): string => pattern.replace(/\\([\s\S])/g, '$1');
