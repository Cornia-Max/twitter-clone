import { normalizePath } from '@/kernel/vfs';
import { evaluate } from './arith';
import { escapeGlob, globToRegex, hasGlob, unescapeGlob } from './glob';
import { wordOf } from './parser';
import type { Part, Script, Word } from './ast';
import type { Fs } from '../host/fs';

/** What expansion needs from the running shell. */
export interface Scope {
  fs: Fs;
  cwd: string;
  /** undefined when unset. Special parameters included. */
  param(name: string): string | undefined;
  array(name: string): string[] | undefined;
  keys(name: string): string[] | undefined;
  names(): string[];
  element(name: string, index: string): string | undefined;
  assign(name: string, value: string, index?: string): void;
  positional: string[];
  homeOf(user: string): string | null;
  substitute(script: Script): Promise<string>;
  /** Path of a readable (or writable) stand-in file for <(...) */
  processSubstitution(dir: '<' | '>', script: Script): Promise<string>;
  flags: {
    nounset: boolean;
    noglob: boolean;
    nullglob: boolean;
    dotglob: boolean;
    globstar: boolean;
    nocaseglob: boolean;
  };
}

export class ExpansionProblem extends Error {}

/** A run of text; `q` protects it from splitting and globbing. */
interface Piece {
  v: string;
  q: boolean;
}
type Field = Piece[];

const IFS_DEFAULT = ' \t\n';

/** Full expansion of command words into arguments. */
export async function expandWords(words: Word[], scope: Scope): Promise<string[]> {
  const out: string[] = [];
  for (const word of words)
    for (const one of braces(word))
      for (const field of await fields(one, scope)) out.push(...(await glob(field, scope)));
  return out;
}

/** Expansion without splitting or globbing: assignments, redirect targets, case subjects, heredocs. */
export async function expandString(word: Word, scope: Scope): Promise<string> {
  return (await fields(word, scope, false)).map((f) => f.map((p) => p.v).join('')).join(' ');
}

/** Like expandString, with quoted text escaped so it matches literally in a pattern. */
export async function expandPattern(word: Word, scope: Scope): Promise<string> {
  return (await fields(word, scope, false))
    .map((f) => f.map((p) => (p.q ? escapeGlob(p.v) : p.v)).join(''))
    .join(' ');
}

/* ------------------------------------------------------- braces ---------------------------------------------------- */

type Token = string | Part;

/** {a,b} and {1..9}; works on the word before any other expansion, and leaves quoted braces alone. */
export function braces(word: Word): Word[] {
  if (!word.parts.some((p) => p.t === 'lit' && !p.q && p.v.includes('{'))) return [word];
  const tokens: Token[] = word.parts.flatMap((p): Token[] => (p.t === 'lit' && !p.q ? [...p.v] : [p]));
  return expandTokens(tokens).map((list) => {
    const parts: Part[] = [];
    for (const token of list) {
      const last = parts.at(-1);
      if (typeof token !== 'string') parts.push(token);
      else if (last?.t === 'lit' && !last.q) parts[parts.length - 1] = { ...last, v: last.v + token };
      else parts.push({ t: 'lit', v: token, q: false });
    }
    return { parts };
  });
}

function expandTokens(tokens: Token[]): Token[][] {
  for (let open = 0; open < tokens.length; open++) {
    if (tokens[open] !== '{') continue;
    let depth = 0;
    const commas: number[] = [];
    let close = -1;
    for (let i = open; i < tokens.length; i++) {
      if (tokens[i] === '{') depth++;
      else if (tokens[i] === '}' && --depth === 0) {
        close = i;
        break;
      } else if (tokens[i] === ',' && depth === 1) commas.push(i);
    }
    if (close < 0) continue;
    const before = tokens.slice(0, open);
    const after = expandTokens(tokens.slice(close + 1));
    const inner = tokens.slice(open + 1, close);
    let options: Token[][] | null = null;
    if (commas.length) {
      const edges = [open, ...commas, close];
      options = edges.slice(1).flatMap((edge, i) => expandTokens(tokens.slice(edges[i] + 1, edge)));
    } else if (inner.every((t) => typeof t === 'string')) options = sequence(inner.join(''));
    if (options) return options.flatMap((option) => after.map((rest) => [...before, ...option, ...rest]));
  }
  return [tokens];
}

function sequence(text: string): Token[][] | null {
  const numbers = /^(-?\d+)\.\.(-?\d+)(?:\.\.(-?\d+))?$/.exec(text);
  const letters = /^([A-Za-z])\.\.([A-Za-z])(?:\.\.(-?\d+))?$/.exec(text);
  if (!numbers && !letters) return null;
  const [, a, b, by] = (numbers ?? letters) as RegExpExecArray;
  const from = numbers ? Number(a) : a.charCodeAt(0);
  const to = numbers ? Number(b) : b.charCodeAt(0);
  const step = Math.abs(Number(by ?? 1)) || 1;
  const width = numbers && [a, b].some((n) => /^-?0\d/.test(n)) ? Math.max(a.length, b.length) : 0;
  const out: Token[][] = [];
  for (let n = from; from <= to ? n <= to : n >= to; n += from <= to ? step : -step) {
    if (out.length > 100_000) break;
    const digits = String(Math.abs(n)).padStart(n < 0 ? width - 1 : width, '0');
    out.push([...(numbers ? (n < 0 ? '-' : '') + digits : String.fromCharCode(n))]);
  }
  return out;
}

/* ---------------------------------------------------- parameters --------------------------------------------------- */

async function fields(word: Word, scope: Scope, split = true): Promise<Field[]> {
  const out: Field[] = [];
  let current: Field | null = null;
  const add = (piece: Piece): void => void (current ??= []).push(piece);
  const next = (): void => {
    if (current) out.push(current);
    current = null;
  };
  /** Unquoted expansion results are split at $IFS. */
  const addSplit = (value: string): void => {
    if (!split) return add({ v: value, q: false });
    const ifs = scope.param('IFS') ?? IFS_DEFAULT;
    if (!ifs) return value ? add({ v: value, q: false }) : undefined;
    let text = '';
    let started = false;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (!ifs.includes(c)) {
        text += c;
        started = true;
        continue;
      }
      if (started) add({ v: text, q: false });
      else if (!/\s/.test(c)) add({ v: '', q: false });
      if (started || current) next();
      text = '';
      started = false;
    }
    if (started) add({ v: text, q: false });
  };

  for (const [i, part] of word.parts.entries()) {
    if (part.t === 'lit') {
      let text = part.v;
      if (!part.q && (i === 0 || !split)) text = tilde(text, scope, word.parts.length === 1, !split && i > 0);
      add({ v: text, q: part.q || text !== part.v });
    } else if (part.t === 'cmd') {
      const value = (await scope.substitute(part.body)).replace(/\n+$/, '');
      if (part.q) add({ v: value, q: true });
      else addSplit(value);
    } else if (part.t === 'arith') {
      add({ v: String(await arithmetic(part.expr, scope)), q: true });
    } else if (part.t === 'proc') {
      add({ v: await scope.processSubstitution(part.dir, part.body), q: true });
    } else {
      const value = await parameter(part, scope);
      if (typeof value === 'string') {
        if (part.q) add({ v: value, q: true });
        else addSplit(value);
      } else {
        const joined = part.name === '*' || value.star;
        if (part.q && joined) add({ v: value.list.join((scope.param('IFS') ?? ' ')[0] ?? ''), q: true });
        else if (!split) add({ v: value.list.join(' '), q: part.q });
        else
          for (const [k, item] of value.list.entries()) {
            if (k) next();
            if (part.q) add({ v: item, q: true });
            else addSplit(item);
          }
      }
    }
  }
  next();
  return out;
}

export async function arithmetic(expr: Word, scope: Scope): Promise<number> {
  const text = await expandString(expr, scope);
  const locate = (name: string): [string, string | undefined] => {
    const match = /^(\w+)\[(.*)\]$/.exec(name);
    return match ? [match[1], match[2]] : [name, undefined];
  };
  const arithScope = {
    get: (name: string): string => {
      const [base, index] = locate(name);
      if (index === undefined) return scope.param(base) ?? '';
      const key =
        scope.keys(base) && !scope.array(base)?.length ? index : String(evaluate(index, arithScope));
      return scope.element(base, key) ?? scope.element(base, index) ?? '';
    },
    set: (name: string, value: string): void => {
      const [base, index] = locate(name);
      scope.assign(base, value, index === undefined ? undefined : String(evaluate(index, arithScope)));
    }
  };
  return evaluate(text, arithScope);
}

type VarPart = Extract<Part, { t: 'var' }>;

async function parameter(part: VarPart, scope: Scope): Promise<string | { list: string[]; star: boolean }> {
  let { name } = part;
  if (part.op === 'names') return { list: scope.names().filter((n) => n.startsWith(name)), star: false };
  if (part.indirect && !part.index) {
    name = scope.param(name) ?? '';
    if (!/^\w+$/.test(name)) throw new ExpansionProblem(`${name}: invalid variable name`);
  }

  // Lists: $@, $*, ${a[@]}
  let list: string[] | undefined;
  let star = false;
  if (name === '@' || name === '*') {
    list = scope.positional.slice();
    star = name === '*';
  } else if (part.index) {
    const index = await expandString(part.index, scope);
    if (index === '@' || index === '*') {
      star = index === '*';
      list = part.indirect
        ? (scope.keys(name) ?? [])
        : (scope.array(name) ?? (scope.param(name) !== undefined ? [scope.param(name) as string] : []));
    }
  }
  if (list) {
    if (part.length) return String(list.length);
    if (part.op === ':') {
      const from = await arithmetic(part.arg ?? wordOf('0'), scope);
      const count = part.arg2 ? await arithmetic(part.arg2, scope) : undefined;
      const base = name === '@' || name === '*' ? [scope.param('0') ?? '', ...list] : list;
      const start = from < 0 ? base.length + from : from;
      return { list: base.slice(start, count === undefined ? undefined : start + count), star };
    }
    if (part.op && /^[-=?+:]/.test(part.op)) {
      const empty = !list.length || (part.op.startsWith(':') && list.join('') === '');
      if (part.op.endsWith('+')) return empty ? '' : expandString(part.arg ?? wordOf(''), scope);
      return empty ? expandString(part.arg ?? wordOf(''), scope) : { list, star };
    }
    if (part.op) {
      const results = [];
      for (const item of list) results.push(await transform(item, part, scope));
      return { list: results, star };
    }
    return { list, star };
  }

  let value: string | undefined;
  let index: string | undefined;
  if (part.index) {
    index = await expandString(part.index, scope);
    if (scope.array(name) && !(scope.keys(name) ?? []).includes(index))
      index = String(await arithmetic(part.index, scope).catch(() => index));
    value = scope.element(name, index);
  } else value = scope.param(name);

  const { op } = part;
  if (op && /^:?[-=?+]$/.test(op)) {
    const missing = value === undefined || (op.startsWith(':') && value === '');
    const kind = op.at(-1);
    if (kind === '+') return missing ? '' : expandString(part.arg ?? wordOf(''), scope);
    if (!missing) return value as string;
    const fallback = await expandString(part.arg ?? wordOf(''), scope);
    if (kind === '=') scope.assign(name, fallback, index);
    if (kind === '?') throw new ExpansionProblem(`${name}: ${fallback || 'parameter null or not set'}`);
    return fallback;
  }
  if (value === undefined) {
    if (scope.flags.nounset && !/^[@*#?$!-]$/.test(name))
      throw new ExpansionProblem(`${name}: unbound variable`);
    value = '';
  }
  if (part.length) return String([...value].length);
  return op ? transform(value, part, scope) : value;
}

async function transform(value: string, part: VarPart, scope: Scope): Promise<string> {
  const { op = '', arg = wordOf(''), arg2 } = part;
  if (op === ':') {
    const chars = [...value];
    const from = await arithmetic(arg, scope);
    const start = from < 0 ? Math.max(0, chars.length + from) : from;
    if (!arg2) return chars.slice(start).join('');
    const count = await arithmetic(arg2, scope);
    return chars.slice(start, count < 0 ? chars.length + count : start + count).join('');
  }
  if (op === '^^') return value.toUpperCase();
  if (op === ',,') return value.toLowerCase();
  if (op === '^') return value.slice(0, 1).toUpperCase() + value.slice(1);
  if (op === ',') return value.slice(0, 1).toLowerCase() + value.slice(1);
  if (op === '@Q') return `'${value.replace(/'/g, "'\\''")}'`;
  if (op === '@U') return value.toUpperCase();
  if (op === '@L') return value.toLowerCase();
  if (op === '@u') return value.slice(0, 1).toUpperCase() + value.slice(1);

  const pattern = await expandPattern(arg, scope);
  const source = globToRegex(pattern).source.slice(1, -1);
  if (op === '#' || op === '##' || op === '%' || op === '%%') {
    const whole = new RegExp(`^(?:${source})$`);
    const fromStart = op.startsWith('#');
    const longest = op.length === 2;
    for (let i = 0; i <= value.length; i++) {
      const size = longest ? value.length - i : i;
      const piece = fromStart ? value.slice(0, size) : value.slice(value.length - size);
      if (whole.test(piece)) return fromStart ? value.slice(size) : value.slice(0, value.length - size);
    }
    return value;
  }
  if (!pattern) return value;
  const replacement = arg2 ? await expandString(arg2, scope) : '';
  const regex =
    op === '//'
      ? new RegExp(source, 'g')
      : new RegExp(op === '/#' ? `^(?:${source})` : op === '/%' ? `(?:${source})$` : source);
  return value.replace(regex, () => replacement);
}

/* ------------------------------------------------------- paths ----------------------------------------------------- */

function tilde(text: string, scope: Scope, _whole: boolean, afterAssign: boolean): string {
  if (afterAssign || !text.startsWith('~')) return text;
  const slash = text.indexOf('/');
  const user = text.slice(1, slash < 0 ? undefined : slash);
  const rest = slash < 0 ? '' : text.slice(slash);
  const home =
    user === ''
      ? (scope.param('HOME') ?? '/')
      : user === '+'
        ? scope.cwd
        : user === '-'
          ? (scope.param('OLDPWD') ?? null)
          : scope.homeOf(user);
  return home === null ? text : home + rest;
}

async function glob(field: Field, scope: Scope): Promise<string[]> {
  const literal = field.map((p) => p.v).join('');
  if (scope.flags.noglob) return [literal];
  const pattern = field.map((p) => (p.q ? escapeGlob(p.v) : p.v)).join('');
  if (!hasGlob(pattern)) return [literal];
  const found = await matchPaths(pattern, scope.fs, scope.cwd, scope.flags);
  return found.length ? found : scope.flags.nullglob ? [] : [literal];
}

/** Paths matching a pattern, relative ones staying relative, sorted. */
export async function matchPaths(
  pattern: string,
  fs: Fs,
  cwd: string,
  flags: { dotglob?: boolean; globstar?: boolean; nocaseglob?: boolean } = {}
): Promise<string[]> {
  const absolute = pattern.startsWith('/');
  const segments = pattern.split('/').filter((s, i, all) => s || i === all.length - 1);
  const wantsDir = segments.at(-1) === '' && segments.length > 1;
  if (wantsDir || segments.at(-1) === '') segments.pop();
  let found = [absolute ? '/' : ''];
  for (const [i, segment] of segments.entries()) {
    const last = i === segments.length - 1;
    const nextFound: string[] = [];
    for (const base of found) {
      const dir = normalizePath(base || '.', cwd);
      const join = (name: string): string =>
        base === '' ? name : base.endsWith('/') ? base + name : `${base}/${name}`;
      if (!hasGlob(segment)) {
        const name = unescapeGlob(segment);
        if (!last || (await fs.stat(normalizePath(name, dir), { follow: false }))) nextFound.push(join(name));
        continue;
      }
      if (segment === '**' && flags.globstar) {
        nextFound.push(...(last ? [] : [base]));
        if (await fs.isDir(dir))
          for await (const { stat } of fs.walk(dir))
            if ((last || stat.type === 'dir') && !/\/\./.test(stat.path.slice(dir.length)))
              nextFound.push(join(stat.path.slice(dir === '/' ? 1 : dir.length + 1)));
        continue;
      }
      if (!(await fs.isDir(dir))) continue;
      const regex = globToRegex(segment, {
        path: true,
        dotless: !segment.startsWith('.') && !flags.dotglob,
        ignoreCase: flags.nocaseglob
      });
      for (const entry of await fs.list(dir)) {
        if (!regex.test(entry.name)) continue;
        if ((!last || wantsDir) && entry.type !== 'dir' && !(await fs.isDir(entry.path))) continue;
        nextFound.push(join(entry.name));
      }
    }
    found = nextFound;
  }
  return found.filter(Boolean).map((p) => (wantsDir ? `${p}/` : p));
}
