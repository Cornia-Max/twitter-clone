import { basename, dirname } from '@/kernel/vfs';
import { reason } from '../host/errors';
import { Fatal, options } from '../host/proc';
import { toBytes, toText } from '../host/streams';
import { escapeRegex, globToRegex } from '../lang/glob';
import { isBinaryContent, modeString, stamp } from './util';
import type { Stat } from '../host/fs';
import type { Proc, Program } from '../host/proc';

/** POSIX basic/extended regular expression to JavaScript. */
export function toRegex(pattern: string, kind: 'basic' | 'extended' | 'perl' | 'fixed', flags = ''): RegExp {
  if (kind === 'fixed') return new RegExp(escapeRegex(pattern), flags);
  let source = pattern
    .replace(/\[\[:(\w+):\]\]/g, (_, n: string) => `[${POSIX_CLASS[n] ?? ''}]`)
    .replace(/\[:(\w+):\]/g, (_, n: string) => POSIX_CLASS[n] ?? '');
  if (kind === 'basic') {
    let out = '';
    for (let i = 0; i < source.length; i++) {
      const c = source[i];
      if (c === '\\') {
        const next = source[++i] ?? '';
        out += /[(){}+?|]/.test(next) ? next : `\\${next}`;
      } else if (c === '[') {
        let end = source.indexOf(']', i + (source[i + 1] === '^' ? 3 : 2));
        if (end < 0) end = source.length;
        out += source.slice(i, end + 1).replace(/\\/g, '\\\\');
        i = end;
      } else if (/[(){}+?|]/.test(c)) out += `\\${c}`;
      else if (c === '*' && (out === '' || out === '^')) out += '\\*';
      else out += c;
    }
    source = out;
  }
  if (kind === 'perl' && source.startsWith('(?i)')) {
    source = source.slice(4);
    if (!flags.includes('i')) flags += 'i';
  }
  source = kind === 'perl' ? fromPerl(source) : source.replace(/\\[<>]/g, '\\b').replace(/^\*/, '\\*');
  try {
    return new RegExp(source, flags);
  } catch (error) {
    throw new Fatal(
      reason(error).includes('Unterminated character class')
        ? 'Unmatched [, [^, [:, [., or [='
        : /group|parenth/i.test(reason(error))
          ? 'Unmatched ( or \\('
          : 'Invalid regular expression',
      2
    );
  }
}
/** What Perl's expressions have and JavaScript's do not. */
function fromPerl(source: string): string {
  source = source
    .replace(/\\Q([\s\S]*?)(\\E|$)/g, (_, text: string) => escapeRegex(text))
    .replace(/\(\?P?<(?=[A-Za-z_])/g, '(?<')
    .replace(/\(\?P=(\w+)\)/g, '\\k<$1>')
    .replace(/\\x\{([0-9a-fA-F]+)\}/g, (_, hex: string) =>
      escapeRegex(String.fromCodePoint(parseInt(hex, 16)))
    );
  // Alternatives of the whole expression, and what stands before \K in each: it has to be there, but is not part of the find.
  const found: string[] = [];
  let [out, kept, depth, list] = ['', '', 0, false];
  const end = (): void => void found.push(kept ? `(?<=${kept})(?:${out})` : out);
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      const next = source[++i] ?? '';
      if (next === 'K' && !depth && !list) [kept, out] = [kept + out, ''];
      else if (next === 'h') out += list ? ' \\t' : '[ \\t]';
      else if (next === 'A' && !list) out += '^';
      else if (/[zZ]/.test(next) && !list) out += '$';
      else if (next === 'R' && !list) out += '(?:\\r\\n|\\n|\\r)';
      else out += c + next;
      continue;
    }
    if (list) list = c !== ']';
    else if (c === '[') {
      list = true;
      out += c;
      if (source[i + 1] === '^') out += source[++i];
      if (source[i + 1] === ']') out += `\\${source[++i]}`;
      continue;
    } else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === '|' && !depth) {
      end();
      [out, kept] = ['', ''];
      continue;
    } else if (c === '+' && /[+*?}]/.test(source[i - 1] ?? '') && source[i - 2] !== '\\') continue;
    out += c;
  }
  end();
  return found.join('|');
}
const POSIX_CLASS: Record<string, string> = {
  alpha: 'a-zA-Z',
  digit: '0-9',
  alnum: 'a-zA-Z0-9',
  upper: 'A-Z',
  lower: 'a-z',
  space: '\\s',
  blank: ' \\t',
  punct: '!-/:-@\\[-`{-~',
  xdigit: '0-9a-fA-F'
};

interface SearchOptions {
  regexes: RegExp[];
  invert: boolean;
  only: boolean;
  count: boolean;
  list: 'with' | 'without' | null;
  quiet: boolean;
  numbers: boolean;
  /** -b: the byte a line or match starts at. */
  bytes?: boolean;
  names: boolean;
  before: number;
  after: number;
  max: number;
  color: boolean;
  /** ripgrep groups matches under file headings. */
  heading: boolean;
}

const PURPLE = '\x1b[35m';
const GREEN = '\x1b[32m';
const CYAN = '\x1b[36m';
const RED = '\x1b[01;31m';
const OFF = '\x1b[0m';

function searchText(
  p: Proc,
  name: string,
  lines: string[],
  o: SearchOptions,
  startGroup: () => void,
  offset = 0
): number {
  const matches = (line: string): boolean =>
    o.regexes.some((r) => ((r.lastIndex = 0), r.test(line))) !== o.invert;
  const paint = (line: string): string => {
    if (!o.color || o.invert) return line;
    let out = line;
    for (const r of o.regexes)
      out = out.replace(r, (m) => (m ? `${o.heading ? '\x1b[1m\x1b[31m' : RED}${m}${OFF}` : m));
    return out;
  };
  // Where the lines start, counted only as far as somebody asks.
  const starts = [0];
  const startOf = (line: number): number => {
    while (starts.length <= line)
      starts.push((starts.at(-1) ?? 0) + toBytes(lines[starts.length - 1]).length + 1);
    return starts[line];
  };
  const prefix = (number: number, separator: string, column = 0): string => {
    const at = o.bytes ? startOf(number - 1) + column : 0;
    const sep = o.color && !o.heading ? `${CYAN}${separator}${OFF}` : separator;
    number += offset;
    return `${o.names && !o.heading ? `${o.color ? PURPLE + name + OFF : name}${sep}` : ''}${o.numbers ? `${o.color ? GREEN + String(number) + OFF : number}${sep}` : ''}${o.bytes ? `${o.color ? GREEN + String(at) + OFF : at}${sep}` : ''}`;
  };
  let found = 0;
  let printed = -1;
  let pending = 0;
  for (const [i, line] of lines.entries()) {
    if (!matches(line)) {
      if (pending > 0 && !o.count && !o.list && !o.quiet) {
        p.line(prefix(i + 1, '-') + line);
        printed = i;
        pending--;
      }
      continue;
    }
    found++;
    if (o.quiet || o.list) return found;
    if (!o.count) {
      if (found === 1) startGroup();
      const from = Math.max(printed + 1, i - o.before);
      if ((o.before || o.after) && printed >= 0 && from > printed + 1)
        p.line(o.color ? `${CYAN}--${OFF}` : '--');
      for (let k = from; k < i; k++) p.line(prefix(k + 1, '-') + lines[k]);
      if (o.only && !o.invert) {
        for (const r of o.regexes)
          for (const m of line.matchAll(new RegExp(r)))
            if (m[0])
              p.line(
                prefix(i + 1, ':', o.bytes ? toBytes(line.slice(0, m.index)).length : 0) +
                  (o.color ? `${RED}${m[0]}${OFF}` : m[0])
              );
      } else p.line(prefix(i + 1, ':') + paint(line));
      printed = i;
      pending = o.after;
    }
    if (found >= o.max) break;
  }
  return found;
}

export const grep: Program = async (p) => {
  const { opts, all, rest } = options(
    p,
    'inrRvEFPGolLcqshHwxe:f:A:B:C:m:zaIbU',
    {
      'ignore-case': 'i',
      'line-number': 'n',
      recursive: 'r',
      'invert-match': 'v',
      'extended-regexp': 'E',
      'fixed-strings': 'F',
      'perl-regexp': 'P',
      'only-matching': 'o',
      'files-with-matches': 'l',
      'files-without-match': 'L',
      count: 'c',
      quiet: 'q',
      silent: 'q',
      'no-messages': 's',
      'no-filename': 'h',
      'with-filename': 'H',
      'word-regexp': 'w',
      'line-regexp': 'x',
      'regexp:': 'e',
      'file:': 'f',
      'after-context:': 'A',
      'before-context:': 'B',
      'context:': 'C',
      'max-count:': 'm',
      'color?': 'color',
      'colour?': 'color',
      'include:': 'include',
      'exclude:': 'exclude',
      'exclude-dir:': 'excludeDir',
      'line-buffered': 'buffered',
      text: 'a',
      'byte-offset': 'b'
    },
    { status: 2, numeric: 'C' }
  );
  if (p.name === 'rgrep') opts.r = true;
  const files = [...rest];
  const patterns = [...(all.e ?? [])];
  if (typeof opts.f === 'string') patterns.push(...(await p.textOf(opts.f)).replace(/\n$/, '').split('\n'));
  if (!patterns.length) {
    const pattern = files.shift();
    if (pattern === undefined)
      throw new Fatal(
        "Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.",
        2,
        false
      );
    patterns.push(...pattern.split('\n'));
  }
  const kind =
    opts.F || p.name === 'fgrep'
      ? 'fixed'
      : opts.P
        ? 'perl'
        : opts.E || p.name === 'egrep'
          ? 'extended'
          : 'basic';
  const regexes = patterns.map((text) => {
    const { source: base, flags } = toRegex(text, kind);
    return new RegExp(
      opts.x ? `^(?:${base})$` : opts.w ? `(?<!\\w)(?:${base})(?!\\w)` : base,
      opts.i || flags.includes('i') ? 'gi' : 'g'
    );
  });
  const deep = !!(opts.r || opts.R);
  const context = Number(opts.C ?? 0);
  const o: SearchOptions = {
    regexes,
    invert: !!opts.v,
    only: !!opts.o,
    count: !!opts.c,
    list: opts.l ? 'with' : opts.L ? 'without' : null,
    quiet: !!opts.q,
    numbers: !!opts.n,
    bytes: !!opts.b,
    names: opts.h ? false : !!opts.H || deep || files.length > 1,
    before: Number(opts.B ?? context),
    after: Number(opts.A ?? context),
    max: Number(opts.m ?? Infinity),
    color: opts.color === 'always' || ((opts.color === 'auto' || opts.color === true) && p.isTty),
    heading: false
  };
  const [include, exclude, excludeDir] = ['include', 'exclude', 'excludeDir'].map((k) =>
    (all[k] ?? []).map((g) => globToRegex(g))
  );
  let any = false;
  let failed = false;
  const one = (name: string, bytes: Uint8Array | null, text = ''): void => {
    const binary = bytes && isBinaryContent(bytes) && !opts.a;
    const content = bytes ? toText(bytes) : text;
    const lines = content.split('\n');
    if (lines.at(-1) === '') lines.pop();
    const found = searchText(p, name, lines, binary ? { ...o, quiet: true } : o, () => undefined);
    if (found) any = true;
    if (o.quiet) return;
    const shown = o.color ? `${PURPLE}${name}${OFF}` : name;
    if (o.list) {
      if ((o.list === 'with') === found > 0) p.line(shown);
    } else if (o.count) p.line(`${o.names ? `${shown}${o.color ? `${CYAN}:${OFF}` : ':'}` : ''}${found}`);
    else if (binary && found) p.line(`grep: ${name}: binary file matches`);
  };
  if (!files.length && !deep) {
    if (o.count || o.list || o.before || !p.stdin.isTty) {
      // Line by line, so that `tail -f x | grep y` shows matches as they come.
      if (!o.count && !o.list && !o.before && !o.after) {
        let number = 0;
        for await (const line of p.stdin.lines()) {
          p.job.check();
          if (!searchText(p, '(standard input)', [line], o, () => undefined, number++)) continue;
          any = true;
          if (o.quiet || --o.max <= 0) break;
        }
        p.stdin.cancel();
        return any ? 0 : 1;
      }
      one('(standard input)', null, await p.race(p.stdin.text()));
      return any ? 0 : 1;
    }
    for await (const line of p.stdin.lines())
      if (searchText(p, '(standard input)', [line], o, () => undefined)) any = true;
    return any ? 0 : 1;
  }
  for (const name of files.length ? files : ['.']) {
    if (name === '-') {
      one('(standard input)', null, await p.stdin.text());
      continue;
    }
    const stat = await p.fs.stat(p.path(name));
    if (!stat) {
      if (!opts.s) p.err(`grep: ${name}: No such file or directory\n`);
      failed = true;
    } else if (stat.type !== 'dir') one(name, await p.fs.read(p.path(name)));
    else if (!deep) p.err(`grep: ${name}: Is a directory\n`);
    else {
      const base = files.length ? `${name.replace(/\/$/, '')}/` : '';
      const visit = async (dir: string, shown: string): Promise<void> => {
        for (const child of await p.fs.list(dir)) {
          p.job.check();
          if (child.type === 'dir') {
            if (!excludeDir.some((g) => g.test(child.name)))
              await visit(child.path, `${shown}${child.name}/`);
          } else if (
            child.type === 'file' &&
            !(include.length && !include.some((g) => g.test(child.name))) &&
            !exclude.some((g) => g.test(child.name))
          )
            one(shown + child.name, await p.fs.read(child.path));
        }
        await p.drain();
      };
      await visit(p.path(name), base);
    }
  }
  return failed ? 2 : any ? 0 : 1;
};

export const rg: Program = async (p) => {
  if (p.args[0] === '--version' || p.args[0] === '-V') return p.line('ripgrep 14.1.0');
  const { opts, all, rest } = options(
    p,
    'inNvFowcle:g:t:A:B:C:SsuUHIm:L.p',
    {
      hidden: '.',
      'ignore-case': 'i',
      'line-number': 'n',
      'no-line-number': 'N',
      'invert-match': 'v',
      'fixed-strings': 'F',
      'files-with-matches': 'l',
      count: 'c',
      'glob:': 'g',
      'type:': 't',
      files: 'files',
      'smart-case': 'S',
      'no-ignore': 'u',
      'no-heading': 'flat',
      'color:': 'color',
      'word-regexp': 'w',
      'only-matching': 'o'
    },
    { status: 2 }
  );
  const paths = [...rest];
  const pattern = opts.files ? '' : (all.e?.[0] ?? paths.shift());
  if (pattern === undefined)
    throw new Fatal(
      'error: The following required arguments were not provided:\n    <PATTERN>\n\nUSAGE:\n    rg [OPTIONS] PATTERN [PATH ...]',
      2,
      false
    );
  const insensitive = opts.i || (opts.S && pattern === pattern.toLowerCase());
  const base = toRegex(pattern, opts.F ? 'fixed' : 'perl').source;
  const types: Record<string, RegExp> = {
    py: /\.pyi?$/,
    js: /\.[cm]?jsx?$/,
    ts: /\.tsx?$/,
    json: /\.jsonl?$/,
    md: /\.(md|markdown)$/,
    sh: /\.(sh|bash)$/,
    html: /\.html?$/,
    css: /\.css$/,
    yaml: /\.ya?ml$/,
    rust: /\.rs$/,
    go: /\.go$/
  };
  const type = typeof opts.t === 'string' ? types[opts.t] : null;
  const globs = (all.g ?? []).map((g) => ({
    not: g.startsWith('!'),
    regex: globToRegex(g.replace(/^!/, '').replace(/^.*\//, ''))
  }));
  const color = p.isTty && opts.color !== 'never';
  const heading = p.isTty && !opts.flat && !opts.l && !opts.c;
  const o: SearchOptions = {
    regexes: [new RegExp(opts.w ? `\\b(?:${base})\\b` : base, insensitive ? 'gi' : 'g')],
    invert: !!opts.v,
    only: !!opts.o,
    count: !!opts.c,
    list: opts.l ? 'with' : null,
    quiet: false,
    numbers: !!opts.n || (p.isTty && !opts.N),
    names: true,
    before: Number(opts.B ?? opts.C ?? 0),
    after: Number(opts.A ?? opts.C ?? 0),
    max: Number(opts.m ?? Infinity),
    color,
    heading
  };
  let any = false;
  if (!paths.length && !p.stdin.isTty && !opts.files) {
    const lines = (await p.stdin.text()).replace(/\n$/, '').split('\n');
    return searchText(
      p,
      '<stdin>',
      lines,
      { ...o, names: false, numbers: !!opts.n, heading: false },
      () => undefined
    )
      ? 0
      : 1;
  }
  const ignored = opts.u ? [] : await ignoreRules(p);
  const one = async (path: string, shown: string): Promise<void> => {
    if (opts.files) {
      p.line(color ? `${PURPLE}${shown}${OFF}` : shown);
      any = true;
      return;
    }
    const bytes = await p.fs.read(path);
    if (isBinaryContent(bytes)) return;
    const lines = toText(bytes).replace(/\n$/, '').split('\n');
    const single = paths.length === 1 && !(await p.fs.isDir(p.path(paths[0])));
    const found = searchText(p, shown, lines, { ...o, names: !single, heading: heading && !single }, () => {
      if (heading && !single) p.line(`${any ? '\n' : ''}${color ? `${PURPLE}${shown}${OFF}` : shown}`);
    });
    if (!found) return;
    any = true;
    if (o.list) p.line(color ? `${PURPLE}${shown}${OFF}` : shown);
    else if (o.count) p.line(`${shown}:${found}`);
  };
  const visit = async (dir: string, shown: string): Promise<void> => {
    for (const child of await p.fs.list(dir)) {
      p.job.check();
      if ((!opts['.'] && child.name.startsWith('.')) || ignored.some((r) => r.test(child.name))) continue;
      if (child.type === 'dir') await visit(child.path, `${shown}${child.name}/`);
      else if (
        child.type === 'file' &&
        (!type || type.test(child.name)) &&
        globs.every((g) => g.regex.test(child.name) !== g.not)
      )
        await one(child.path, shown + child.name);
    }
    await p.drain();
  };
  for (const name of paths.length ? paths : ['.']) {
    const stat = await p.fs.stat(p.path(name));
    if (!stat) {
      p.err(`rg: ${name}: No such file or directory (os error 2)\n`);
      return 2;
    }
    if (stat.type === 'dir') await visit(stat.path, paths.length ? `${name.replace(/\/$/, '')}/` : '');
    else await one(stat.path, name);
  }
  return any ? 0 : 1;
};
async function ignoreRules(p: Proc): Promise<RegExp[]> {
  const text = await p.fs.readText(p.path('.gitignore')).catch(() => '');
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('!'))
    .map((l) => globToRegex(l.replace(/\/$/, '').replace(/^.*\//, '')));
}

/* -------------------------------------------------------- find ----------------------------------------------------- */

type Test = (stat: Stat, shown: string, depth: number) => boolean | Promise<boolean>;

export const find: Program = async (p) => {
  const args = [...p.args];
  const roots: string[] = [];
  while (args.length && !/^(-|\(|!)/.test(args[0])) roots.push(args.shift() as string);
  let maxDepth = Infinity;
  let minDepth = 0;
  let acts = false;
  let depthFirst = false;
  const batches: { command: string[]; paths: string[] }[] = [];
  const pruned = new Set<string>();
  const now = p.fs.now();

  const take = (flag: string): string => {
    const value = args.shift();
    if (value === undefined) throw new Fatal(`missing argument to \`${flag}'`);
    return value;
  };
  const amount = (text: string): ((n: number) => boolean) => {
    const n = Number(text.replace(/^[+-]/, ''));
    return text.startsWith('+') ? (v) => v > n : text.startsWith('-') ? (v) => v < n : (v) => v === n;
  };
  const or = (): Test => {
    let left = and();
    while (args[0] === '-o' || args[0] === '-or') {
      args.shift();
      const [a, b] = [left, and()];
      left = async (...x) => (await a(...x)) || b(...x);
    }
    return left;
  };
  const and = (): Test => {
    let left = primary();
    while (args.length && args[0] !== '-o' && args[0] !== '-or' && args[0] !== ')') {
      if (args[0] === '-a' || args[0] === '-and') args.shift();
      const [a, b] = [left, primary()];
      left = async (...x) => (await a(...x)) && b(...x);
    }
    return left;
  };
  const primary = (): Test => {
    const flag = args.shift() ?? '';
    switch (flag) {
      case '!':
      case '-not': {
        const inner = primary();
        return async (...x) => !(await inner(...x));
      }
      case '(': {
        const inner = or();
        if (args.shift() !== ')')
          throw new Fatal("invalid expression; expected to find a ')' but didn't see one.");
        return inner;
      }
      case '-name':
      case '-iname': {
        const regex = globToRegex(take(flag), { ignoreCase: flag === '-iname' });
        return (s, shown) => regex.test(basename(shown.replace(/\/$/, '')) || s.name);
      }
      case '-path':
      case '-wholename':
      case '-ipath': {
        const regex = globToRegex(take(flag), { ignoreCase: flag === '-ipath' });
        return (_, shown) => regex.test(shown);
      }
      case '-regex': {
        const regex = new RegExp(`^(?:${toRegex(take(flag), 'extended').source})$`);
        return (_, shown) => regex.test(shown);
      }
      case '-type': {
        const kinds = take(flag).split(',');
        return (s) =>
          kinds.includes({ file: 'f', dir: 'd', link: 'l', char: 'c', block: 'b', fifo: 'p' }[s.type]);
      }
      case '-size': {
        const value = take(flag);
        const [, sign, digits, unit = 'b'] = /^([+-]?)(\d+)([bckMGw]?)$/.exec(value) ?? [];
        if (!digits) throw new Fatal(`Invalid argument \`${value}' to -size`);
        const size = { b: 512, '': 512, c: 1, w: 2, k: 1024, M: 1048576, G: 1073741824 }[unit] ?? 512;
        const test = amount(sign + digits);
        return (s) => test(Math.ceil(s.size / size));
      }
      case '-empty':
        return async (s) =>
          s.type === 'dir' ? (await p.fs.list(s.path)).length === 0 : s.type === 'file' && s.size === 0;
      case '-mtime':
      case '-ctime':
      case '-atime': {
        const test = amount(take(flag));
        return (s) => test(Math.floor((now - s.mtime) / 864e5));
      }
      case '-mmin': {
        const test = amount(take(flag));
        return (s) => test(Math.floor((now - s.mtime) / 6e4));
      }
      case '-newer': {
        const reference = p.fs.stat(p.path(take(flag)));
        return async (s) => s.mtime > ((await reference)?.mtime ?? 0);
      }
      case '-perm': {
        const text = take(flag);
        const mode = parseInt(text.replace(/^[-/]/, ''), 8);
        return (s) =>
          text.startsWith('-')
            ? (s.mode & mode) === mode
            : text.startsWith('/')
              ? (s.mode & mode) !== 0
              : (s.mode & 0o777) === mode;
      }
      case '-user':
      case '-group': {
        const name = take(flag);
        return (s) => s.owner === name;
      }
      case '-executable':
        return (s) => (s.mode & 0o111) !== 0;
      case '-readable':
      case '-writable':
      case '-true':
        return () => true;
      case '-false':
        return () => false;
      case '-maxdepth':
        maxDepth = Number(take(flag));
        return () => true;
      case '-mindepth':
        minDepth = Number(take(flag));
        return () => true;
      case '-depth':
      case '-mount':
      case '-xdev':
        depthFirst ||= flag === '-depth';
        return () => true;
      case '-prune':
        return (s) => {
          pruned.add(s.path);
          return true;
        };
      case '-print':
        acts = true;
        return (_, shown) => (p.line(shown), true);
      case '-print0':
        acts = true;
        return (_, shown) => (p.out(`${shown}\0`), true);
      case '-ls':
        acts = true;
        return (s, shown) => (
          p.line(
            `${String(Math.ceil(s.size / 4096) * 4).padStart(9)} ${modeString(s.mode, s.type)}   1 ${s.owner} ${s.group} ${String(s.size).padStart(8)} ${stamp(p.host, '%b %e %H:%M', s.mtime)} ${shown}`
          ),
          true
        );
      case '-printf': {
        acts = true;
        const format = take(flag);
        return (s, shown, depth) => {
          p.out(
            format
              .replace(/%(?:T@|[a-zA-Z%])/g, (code) => {
                const map: Record<string, string> = {
                  '%p': shown,
                  '%f': basename(shown),
                  '%h':
                    dirname(shown) === '/' && !shown.startsWith('/')
                      ? '.'
                      : shown.slice(0, Math.max(0, shown.lastIndexOf('/'))) || '.',
                  '%P': shown.replace(/^[^/]*\/?/, ''),
                  '%s': String(s.size),
                  '%k': String(Math.ceil(s.size / 1024)),
                  '%m': (s.mode & 0o7777).toString(8),
                  '%M': modeString(s.mode, s.type),
                  '%u': s.owner,
                  '%g': s.group,
                  '%d': String(depth),
                  '%y': { file: 'f', dir: 'd', link: 'l', char: 'c', block: 'b', fifo: 'p' }[s.type],
                  '%t': stamp(p.host, '%a %b %e %H:%M:%S.%N %Y', s.mtime),
                  '%T@': (s.mtime / 1000).toFixed(10),
                  '%%': '%'
                };
                return map[code] ?? code;
              })
              .replace(
                /\\([nt0\\])/g,
                (_, c: string) => ({ n: '\n', t: '\t', '0': '\0', '\\': '\\' })[c] ?? c
              )
          );
          return true;
        };
      }
      case '-delete':
        acts = true;
        depthFirst = true;
        return async (s, shown) => {
          try {
            await p.fs.rm(s.path);
          } catch (error) {
            p.warn(`cannot delete '${shown}': ${reason(error)}`);
            p.failed = true;
          }
          return true;
        };
      case '-quit':
        return () => {
          throw new Fatal('', 0);
        };
      case '-exec':
      case '-execdir':
      case '-ok': {
        acts = true;
        const command: string[] = [];
        while (args.length && args[0] !== ';' && !(args[0] === '+' && command.at(-1) === '{}'))
          command.push(args.shift() as string);
        const end = args.shift();
        if (!end) throw new Fatal(`missing argument to \`${flag}'`);
        if (end === '+') {
          const batch = { command: command.slice(0, -1), paths: [] as string[] };
          batches.push(batch);
          return (_, shown) => batch.paths.push(shown) > 0;
        }
        return async (_, shown) => (await p.exec(command.map((c) => c.replaceAll('{}', shown)))) === 0;
      }
      default:
        throw new Fatal(
          flag.startsWith('-') ? `unknown predicate \`${flag}'` : `paths must precede expression: \`${flag}'`
        );
    }
  };

  const test = args.length ? or() : (): boolean => true;
  if (args.length) throw new Fatal(`paths must precede expression: \`${args[0]}'`);
  const visit = async (stat: Stat, shown: string, depth: number): Promise<void> => {
    p.job.check();
    const check = async (): Promise<void> => {
      if (depth >= minDepth && (await test(stat, shown, depth)) && !acts) p.line(shown);
    };
    if (!depthFirst) await check();
    if (stat.type === 'dir' && depth < maxDepth && !pruned.has(stat.path)) {
      for (const child of await p.fs.list(stat.path))
        await visit(child, `${shown.replace(/\/$/, '')}/${child.name}`, depth + 1);
      if (depth < 3) await p.drain();
    }
    if (depthFirst) await check();
  };
  for (const root of roots.length ? roots : ['.']) {
    const stat = await p.fs.stat(p.path(root));
    if (stat) await visit(stat, root, 0);
    else {
      p.err(`find: '${root}': No such file or directory\n`);
      p.failed = true;
    }
  }
  for (const { command, paths } of batches)
    if (paths.length && (await p.exec([...command, ...paths]))) p.failed = true;
};

export const xargs: Program = async (p) => {
  const { opts, rest } = options(
    p,
    '0rtn:I:P:L:d:i',
    {
      null: '0',
      'no-run-if-empty': 'r',
      verbose: 't',
      'max-args:': 'n',
      'replace?': 'I',
      'max-procs:': 'P',
      'delimiter:': 'd'
    },
    { stopAtFirst: true }
  );
  const text = await p.race(p.stdin.text());
  const replace = typeof opts.I === 'string' ? opts.I : opts.I || opts.i ? '{}' : null;
  let items: string[];
  if (opts['0']) items = text.split('\0').filter(Boolean);
  else if (typeof opts.d === 'string')
    items = text.replace(/\n$/, '').split(opts.d === '\\n' ? '\n' : opts.d);
  else if (replace || opts.L)
    items = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
  else
    items = [...text.matchAll(/"([^"]*)"|'([^']*)'|((?:\\.|[^\s'"])+)/g)].map(
      (m) => m[1] ?? m[2] ?? m[3].replace(/\\(.)/g, '$1')
    );
  if (!items.length && opts.r) return 0;
  const command = rest.length ? rest : ['echo'];
  const size = replace ? 1 : Number(opts.n ?? opts.L ?? 5000);
  const groups: string[][] = [];
  for (let i = 0; i < items.length || i === 0; i += size) groups.push(items.slice(i, i + size));
  let status = 0;
  const run = async (group: string[]): Promise<void> => {
    if (replace && !group.length) return;
    const argv = replace
      ? command.map((c) => c.replaceAll(replace, group[0]))
      : [...command, ...group.flatMap((g) => (opts.L ? g.split(/\s+/) : [g]))];
    if (opts.t) p.err(`${argv.join(' ')}\n`);
    const code = await p.exec(argv);
    if (code === 127 || code === 126) status = code;
    else if (code) status = 123;
  };
  const workers = Math.max(1, Number(opts.P ?? 1) || 8);
  await Promise.all(
    Array.from({ length: Math.min(workers, groups.length) }, async () => {
      for (let group = groups.shift(); group; group = groups.shift()) await run(group);
    })
  );
  return status;
};
