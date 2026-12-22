import { normalizePath } from '@/kernel/vfs';
import { compareNames } from '../host/fs';
import { ArithProblem, evaluate, evaluateBig } from './arith';
import { ansiQuote, needsAnsi, reusable } from './escapes';
import { escapeGlob, globToRegex, hasGlob, replacer, matches, strip, unescapeGlob } from './glob';
import { parseSubscript, parseTemplate, wordOf } from './parser';
import type { ArithScope } from './arith';
import type { Part, Script, VarPart, Word } from './ast';
import type { Fs } from '../host/fs';

/** What expansion needs from the running shell. */
export interface Scope {
  fs: Fs;
  cwd: string;
  /** undefined when unset. Special parameters included. */
  param(name: string): string | undefined;
  /** The elements of an array; undefined when it is none. */
  array(name: string): string[] | undefined;
  /** How many elements that are. */
  count(name: string): number | undefined;
  keys(name: string): string[] | undefined;
  names(): string[];
  element(name: string, index: string): string | undefined;
  assign(name: string, value: string, index?: string): void;
  /** Whether it is an associative array. */
  keyed(name: string): boolean;
  /** Letters of its attributes: a, A, i, r, x ... */
  attributes(name: string): string;
  /** What `declare -p` prints, for ${x@A}. */
  declaration(name: string, value: string | undefined): string;
  /** The words of ${x[@]@A}. */
  listing(name: string): string[];
  /** Follows namerefs to the variable that is meant. */
  target(name: string): string;
  isRef(name: string): boolean;
  readonly arith: ArithScope;
  positional: string[];
  homeOf(user: string): string | null;
  substitute(script: Script): Promise<string>;
  /** Path of a readable (or writable) stand-in file for <(...) */
  processSubstitution(dir: '<' | '>', script: Script): Promise<string>;
  promptString(text: string): Promise<string>;
  /** Notes that are printed without failing: "warning: ..." */
  mention(message: string): void;
  flags: {
    nounset: boolean;
    noglob: boolean;
    nullglob: boolean;
    failglob: boolean;
    dotglob: boolean;
    globstar: boolean;
    nocaseglob: boolean;
    nocasematch: boolean;
    braceexpand: boolean;
    patsub: boolean;
    extglob: boolean;
  };
}

/** The command is given up; with `fatal` so is a script. */
export class ExpansionProblem extends Error {
  constructor(
    message: string,
    readonly fatal = false,
    readonly status = 1
  ) {
    super(message);
  }
}

/** A run of text; `q` protects it from splitting and globbing. */
interface Piece {
  v: string;
  q: boolean;
}
type Field = Piece[];

/** Collects the fields a word expands to. */
class Builder {
  readonly out: Field[] = [];
  private current: Field | null = null;
  /** A field was just ended by a blank, so that a colon behind it belongs to the same separator. */
  private blank = false;
  constructor(readonly ifs: string) {}

  add(v: string, q: boolean): void {
    (this.current ??= []).push({ v, q });
    this.blank = false;
  }
  next(): void {
    if (this.current) this.out.push(this.current);
    this.current = null;
  }
  /** Unquoted expansion results are split at $IFS. */
  split(value: string): void {
    const { ifs } = this;
    if (!value) return;
    if (!ifs) return this.add(value, false);
    let start = -1;
    for (let i = 0; i < value.length; i++) {
      const c = value[i];
      if (!ifs.includes(c)) {
        if (start < 0) start = i;
        continue;
      }
      if (start >= 0) {
        this.add(value.slice(start, i), false);
        start = -1;
      }
      const white = c === ' ' || c === '\t' || c === '\n';
      if (this.current) {
        this.next();
        this.blank = white;
      } else if (!white) {
        if (this.blank) this.blank = false;
        else this.out.push([{ v: '', q: true }]);
      }
    }
    if (start >= 0) this.add(value.slice(start), false);
  }
}

const ONLY_LITERAL = (word: Word): boolean => word.parts.length === 1 && word.parts[0].t === 'lit';

/** Full expansion of command words into arguments. */
export async function expandWords(words: Word[], scope: Scope): Promise<string[]> {
  const out: string[] = [];
  for (const word of words) {
    if (ONLY_LITERAL(word)) {
      const part = word.parts[0] as Extract<Part, { t: 'lit' }>;
      if (part.q || !/[*?[{~\\(=]/.test(part.v)) {
        out.push(part.v);
        continue;
      }
    }
    for (const one of scope.flags.braceexpand ? braces(word) : [word])
      for (const field of await fields(one, scope))
        for (const name of await glob(field, scope)) out.push(name);
  }
  return out;
}

const joined = (field: Field): string => (field.length === 1 ? field[0].v : field.map((p) => p.v).join(''));

/** Expansion without splitting or globbing: assignments, redirect targets, case subjects, heredocs. */
export async function expandString(word: Word, scope: Scope, assignment = false): Promise<string> {
  if (!word.parts.length) return '';
  if (ONLY_LITERAL(word)) {
    const part = word.parts[0] as Extract<Part, { t: 'lit' }>;
    if (part.q || !part.v.includes('~')) return part.v;
  }
  const builder = new Builder('');
  await expandInto(word, scope, builder, { split: false, assignment });
  builder.next();
  return builder.out.map(joined).join(' ');
}

/** Like expandString, with quoted text escaped so it matches literally in a pattern. */
export async function expandPattern(
  word: Word,
  scope: Scope,
  extended = scope.flags.extglob
): Promise<string> {
  const builder = new Builder('');
  await expandInto(word, scope, builder, { split: false });
  builder.next();
  const pattern = builder.out.map((f) => f.map((p) => (p.q ? escapeGlob(p.v) : p.v)).join('')).join(' ');
  return extended ? pattern : pattern.replace(/([?*+@!])\(/g, '$1\\(');
}

/** Right side of =~ as a POSIX extended regular expression turned into one of JavaScript. */
export async function expandRegex(word: Word, scope: Scope): Promise<string> {
  const builder = new Builder('');
  await expandInto(word, scope, builder, { split: false });
  builder.next();
  return builder.out
    .map((f) => f.map((p) => (p.q ? p.v.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') : p.v)).join(''))
    .join(' ');
}

/* ------------------------------------------------------- braces ---------------------------------------------------- */

type Token = string | Part;

/** {a,b} and {1..9}; works on the word before any other expansion, and leaves quoted braces alone. */
export function braces(word: Word): Word[] {
  if (
    !word.parts.some((p) => p.t === 'lit' && !p.q && p.v.includes('{')) ||
    !word.parts.some((p) => p.t === 'lit' && !p.q && (p.v.includes(',') || p.v.includes('..')))
  )
    return [word];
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
    const inner = tokens.slice(open + 1, close);
    let options: Token[][] | null = null;
    if (commas.length) {
      const edges = [open, ...commas, close];
      options = edges.slice(1).flatMap((edge, i) => expandTokens(tokens.slice(edges[i] + 1, edge)));
    } else if (inner.every((t) => typeof t === 'string')) options = sequence(inner.join(''));
    if (options) {
      const after = expandTokens(tokens.slice(close + 1));
      return options.flatMap((option) => after.map((rest) => [...before, ...option, ...rest]));
    }
  }
  return [tokens];
}

function sequence(text: string): Token[][] | null {
  const numbers = /^([-+]?\d+)\.\.([-+]?\d+)(?:\.\.([-+]?\d+))?$/.exec(text);
  const letters = /^([A-Za-z])\.\.([A-Za-z])(?:\.\.([-+]?\d+))?$/.exec(text);
  if (!numbers && !letters) return null;
  const [, a, b, by] = (numbers ?? letters) as RegExpExecArray;
  const from = numbers ? Number(a) : a.charCodeAt(0);
  const to = numbers ? Number(b) : b.charCodeAt(0);
  const step = Math.abs(Number(by ?? 1)) || 1;
  const width = numbers && [a, b].some((n) => /^-?0\d/.test(n)) ? Math.max(a.length, b.length) : 0;
  const out: Token[][] = [];
  for (let n = from; from <= to ? n <= to : n >= to; n += from <= to ? step : -step) {
    const digits = String(Math.abs(n)).padStart(n < 0 ? width - 1 : width, '0');
    const text = numbers ? (n < 0 ? '-' : '') + digits : n === 92 ? '' : String.fromCharCode(n);
    out.push([numbers ? text : { t: 'lit', v: text, q: false }]);
  }
  return out;
}

/* ---------------------------------------------------- parameters --------------------------------------------------- */

interface Mode {
  split: boolean;
  /** Right side of an assignment: ~ counts after every colon. */
  assignment?: boolean;
  /** The word stands inside ${x:-...}, so its bare text is split like any result. */
  nested?: boolean;
}

async function fields(word: Word, scope: Scope): Promise<Field[]> {
  const builder = new Builder(scope.param('IFS') ?? ' \t\n');
  await expandInto(word, scope, builder, { split: true });
  builder.next();
  return builder.out;
}

async function expandInto(word: Word, scope: Scope, to: Builder, mode: Mode): Promise<void> {
  const emit = (value: string, q: boolean): void => {
    if (q || !mode.split) {
      if (q || value) to.add(value, q);
    } else to.split(value);
  };
  const { parts } = word;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    switch (part.t) {
      case 'lit':
        if (part.q || !part.v.includes('~')) {
          if (mode.nested && !part.q) emit(part.v, false);
          else to.add(part.v, part.q);
        } else tilde(part.v, i, parts, scope, to, mode);
        break;
      case 'cmd': {
        const value = await scope.substitute(part.body);
        let end = value.length;
        while (end > 0 && value[end - 1] === '\n') end--;
        emit(value.slice(0, end), part.q);
        break;
      }
      case 'arith':
        emit(String(await arithmeticBig(part.expr, scope)), part.q);
        break;
      case 'proc':
        to.add(await scope.processSubstitution(part.dir, part.body), true);
        break;
      default:
        await parameter(part, scope, to, mode, emit);
    }
  }
}

/** $@ and its kin: one field each, the first and last joined to what stands around. */
function emitList(list: string[], star: boolean, q: boolean, scope: Scope, to: Builder, mode: Mode): void {
  if (q && star) return to.add(list.join((scope.param('IFS') ?? ' ')[0] ?? ''), true);
  if (!mode.split) {
    if (list.length) to.add(list.join(star ? ((scope.param('IFS') ?? ' ')[0] ?? '') : ' '), q);
    return;
  }
  // With IFS=: the elements are separated by a character that keeps empty ones apart.
  const between = to.ifs[0];
  if (!q && between && !/[ \t\n]/.test(between)) return to.split(list.join(between));
  for (let k = 0; k < list.length; k++) {
    if (k) to.next();
    if (q) to.add(list[k], true);
    else to.split(list[k]);
  }
}

export const arithmetic = async (expr: Word, scope: Scope): Promise<number> =>
  Number(await arithmeticBig(expr, scope));
export async function arithmeticBig(expr: Word, scope: Scope): Promise<number | bigint> {
  let text: string;
  if (ONLY_LITERAL(expr)) text = (expr.parts[0] as Extract<Part, { t: 'lit' }>).v;
  else text = await expandString(expr, scope);
  if (text.includes('"')) text = text.replace(/"/g, '');
  return evaluateBig(text, scope.arith);
}

/** Elements with their positions, so that slices of arrays with gaps come out right. */
function slice(
  list: { at: number; v: string }[],
  from: number,
  count: number | undefined,
  top: number
): string[] {
  const start = from < 0 ? top + from : from;
  if (start < 0) return [];
  const rest = list.filter((e) => e.at >= start);
  return (count === undefined ? rest : rest.slice(0, count)).map((e) => e.v);
}

const SPECIAL = /^[@*#?$!-]$/;

async function parameter(
  part: VarPart,
  scope: Scope,
  to: Builder,
  mode: Mode,
  emit: (value: string, q: boolean) => void
): Promise<void> {
  if (part.bad !== undefined) throw new ExpansionProblem(`${part.bad}: bad substitution`);
  let { name } = part;
  const { index: subscript } = part;
  const { op, q } = part;
  if (!op && !subscript && !part.length && !part.indirect && name !== '@' && name !== '*') {
    // By far the most common: $name
    const value = scope.param(name);
    if (value === undefined) {
      if (scope.flags.nounset) unbound(name, scope);
      if (q) to.add('', true);
    } else emit(value, q);
    return;
  }
  if (op === 'names' || op === 'names*')
    return emitList(
      scope.names().filter((n) => n.startsWith(name)),
      op === 'names*',
      q,
      scope,
      to,
      mode
    );

  const everything = subscript?.raw === '@' || subscript?.raw === '*' ? subscript.raw : null;
  if (part.indirect && !everything) {
    if (scope.isRef(name) && !subscript) {
      emit(scope.target(name), q);
      return;
    }
    const pointed = subscript
      ? scope.element(name, await subscriptOf(name, subscript, scope))
      : scope.param(name);
    if (pointed === undefined || pointed === '') {
      throw new ExpansionProblem(
        pointed === undefined ? `${name}: invalid indirect expansion` : `${pointed}: invalid variable name`,
        true
      );
    }
    const found = /^([A-Za-z_]\w*)(?:\[([\s\S]*)\])?$|^(\d+|[@*#?$!-])$/.exec(pointed);
    if (!found) throw new ExpansionProblem(`${pointed}: invalid variable name`, true);
    return parameter(
      {
        ...part,
        indirect: false,
        name: found[1] ?? found[3],
        index: found[2] === undefined ? undefined : parseSubscript(found[2])
      },
      scope,
      to,
      mode,
      emit
    );
  }

  // Lists: $@, $*, ${a[@]}
  if (name === '@' || name === '*' || everything) {
    const positional = !everything;
    const star = positional ? name === '*' : everything === '*';
    if (!positional) name = scope.target(name);
    if (part.length && !positional && !op && !part.indirect)
      return emit(String(scope.count(name) ?? (scope.param(name) === undefined ? 0 : 1)), q);
    const keys = positional ? null : (scope.keys(name) ?? null);
    const list = positional
      ? scope.positional
      : part.indirect
        ? (keys ?? (scope.param(name) === undefined ? [] : ['0']))
        : (scope.array(name) ?? (scope.param(name) === undefined ? [] : [scope.param(name) as string]));
    if (part.length) return emit(String(list.length), q);
    if (!op || part.indirect) return emitList(list, star, q, scope, to, mode);
    if (op === ':') {
      const from = await arithmetic(part.arg ?? wordOf('0'), scope);
      const count = part.arg2 ? await arithmetic(part.arg2, scope) : undefined;
      if (count !== undefined && count < 0 && list.length)
        throw new ExpansionProblem(`${part.arg2?.raw ?? count}: substring expression < 0`);
      let all: { at: number; v: string }[];
      if (positional) {
        all = list.map((v, at) => ({ at: at + 1, v }));
        if (from === 0) all.unshift({ at: 0, v: scope.param('0') ?? '' });
      } else {
        const numbered = keys && !scope.keyed(name) ? keys.map(Number) : null;
        // The keys of an associative array have no order, bash counts them from 1.
        all = list.map((v, at) => ({ at: numbered ? numbered[at] : scope.keyed(name) ? at + 1 : at, v }));
      }
      const top = all.length ? all[all.length - 1].at + 1 : 0;
      return emitList(slice(all, from, count, top), star, q, scope, to, mode);
    }
    if (/^:?[-=?+]$/.test(op)) {
      const missing =
        !list.length ||
        (op.length === 2 && list.length === 1 && list[0] === '') ||
        (op.length === 2 && star && list.join('') === '');
      if (missing && op.endsWith('+') && !star) return;
      return choose(op, missing, name, undefined, () => emitList(list, star, q, scope, to, mode));
    }
    if (op === '@A' && !positional) return emitList(scope.listing(name), star, q, scope, to, mode);
    if (op === '@A')
      return emitList(list.length ? ['set', '--', ...list.map(reusable)] : [], star, q, scope, to, mode);
    if (op === '@a' && !positional)
      return emitList(
        list.map(() => scope.attributes(name)),
        star,
        q,
        scope,
        to,
        mode
      );
    if (op === '@K' || op === '@k') {
      if (op === '@k' && keys)
        return emitList(
          keys.flatMap((k, i) => [k, list[i]]),
          star,
          q,
          scope,
          to,
          mode
        );
      if (!list.length && !star) return;
      const pairs = keys
        ? keys.map((k, i) => `${/^\w+$/.test(k) ? k : quoteKey(k)} ${quoteValue(list[i])}`).join(' ') +
          (scope.keyed(name) ? ' ' : '')
        : list.map(reusable).join(' ');
      return emit(pairs, q);
    }
    const change = await changer(part, scope);
    const results: string[] = [];
    for (const item of list) results.push(await change(item));
    return emitList(results, star, q, scope, to, mode);
  }

  let value: string | undefined;
  let index: string | undefined;
  if (subscript) {
    name = scope.target(name);
    index = await subscriptOf(name, subscript, scope);
    value = scope.element(name, index);
  } else value = scope.param(name);

  if (op && /^:?[-=?+]$/.test(op)) {
    const missing = value === undefined || (op.length === 2 && value === '');
    return choose(op, missing, name, index, () => emit(value as string, q));
  }
  if (value === undefined) {
    if (scope.flags.nounset && !SPECIAL.test(name))
      unbound(name + (subscript ? `[${subscript.raw}]` : ''), scope);
    if (op === '@a' && scope.attributes(name)) return emit(scope.attributes(name), q);
    if (part.length) return emit('0', q);
    if (op === '@A') return emit(scope.attributes(name) ? scope.declaration(name, undefined) : '', q);
    if (op?.startsWith('@') || !op) return q ? to.add('', true) : undefined;
    value = '';
  }
  if (part.length) return emit(String(/[\ud800-\udfff]/.test(value) ? [...value].length : value.length), q);
  if (!op) return emit(value, q);
  if (op === '@A') return emit(/^[A-Za-z_]/.test(name) ? scope.declaration(name, value) : '', q);
  if (op === '@a') return emit(scope.attributes(name), q);
  if (op === '@K' || op === '@k') return emit(reusable(value), q);
  return emit(await (await changer(part, scope))(value), q);

  /** ${x:-a} ${x:=a} ${x:?a} ${x:+a} */
  async function choose(
    kind: string,
    missing: boolean,
    variable: string,
    key: string | undefined,
    keep: () => void
  ): Promise<void> {
    const sign = kind.at(-1);
    const word = part.arg ?? { parts: [] };
    if (sign === '+' ? missing : !missing) {
      if (sign === '+') return q ? to.add('', true) : undefined;
      return keep();
    }
    if (sign === '-' || sign === '+') {
      if (q && !word.parts.length) return to.add('', true);
      return expandInto(word, scope, to, { ...mode, nested: true });
    }
    const text = await expandString(word, scope);
    if (sign === '?')
      throw new ExpansionProblem(
        `${variable}${key === undefined ? '' : `[${key}]`}: ${text || (kind.length === 2 ? 'parameter null or not set' : 'parameter not set')}`,
        true,
        127
      );
    if (!/^[A-Za-z_]/.test(variable))
      throw new ExpansionProblem(`$${variable}: cannot assign in this way`, true);
    scope.assign(variable, text, key);
    return emit((key === undefined ? scope.param(variable) : scope.element(variable, key)) ?? '', q);
  }
}

const quoteKey = (key: string): string =>
  needsAnsi(key) ? ansiQuote(key) : `"${key.replace(/["\\$`]/g, '\\$&')}"`;
const quoteValue = quoteKey;

function unbound(name: string, scope: Scope): never {
  if (SPECIAL.test(name) && name !== '!') return undefined as never;
  throw new ExpansionProblem(`${/^\d/.test(name) ? `$${name}` : name}: unbound variable`, true, 127);
  void scope;
}

/** The key or number between the brackets. */
export async function subscriptOf(name: string, subscript: Word, scope: Scope): Promise<string> {
  if (scope.keyed(name)) return expandString(subscript, scope);
  const text = await expandString(subscript, scope);
  if (/^\d+$/.test(text) && !/^0\d/.test(text)) return text;
  if (!text.trim() && subscript.raw !== undefined && !subscript.parts.length)
    throw new ExpansionProblem(`${name}[${subscript.raw}]: bad array subscript`);
  return String(evaluate(text, scope.arith));
}

/** One character stays one character: the German sharp s has no capital here. */
const perCharacter =
  (change: (text: string) => string) =>
  (text: string): string =>
    /[^\x00-\x7f]/.test(text)
      ? [...text].map((ch) => ([...change(ch)].length === 1 ? change(ch) : ch)).join('')
      : change(text);
export const upper = perCharacter((text) => text.toUpperCase());
export const lower = perCharacter((text) => text.toLowerCase());

/** What ${x<op>...} does to a value; the pattern is expanded once, also for a whole list. */
async function changer(part: VarPart, scope: Scope): Promise<(value: string) => string | Promise<string>> {
  const { op = '', arg = wordOf(''), arg2 } = part;
  if (op === ':') {
    const from = await arithmetic(arg, scope);
    const count = arg2 ? await arithmetic(arg2, scope) : undefined;
    return (value) => {
      const wide = /[\ud800-\udfff]/.test(value);
      const chars = wide ? [...value] : value;
      const { length } = chars;
      const start = from < 0 ? length + from : from;
      if (start < 0 || start > length) return '';
      let end = length;
      if (count !== undefined) {
        end = count < 0 ? length + count : start + count;
        if (end < start)
          throw new ExpansionProblem(`${arg2?.raw?.trim() ?? count}: substring expression < 0`);
      }
      return typeof chars === 'string' ? chars.slice(start, end) : chars.slice(start, end).join('');
    };
  }
  if (op[0] === '^' || op[0] === ',') {
    const pattern = arg.parts.length ? await expandPattern(arg, scope) : '';
    const change = op[0] === '^' ? upper : lower;
    const turn = (ch: string): string => (pattern && !matches(pattern, ch) ? ch : change(ch));
    return (value) => {
      if (op.length === 2) return pattern ? [...value].map(turn).join('') : change(value);
      const [first = ''] = value;
      return turn(first) + value.slice(first.length);
    };
  }
  switch (op) {
    case '@Q':
      return reusable;
    case '@U':
      return upper;
    case '@L':
      return lower;
    case '@u':
      return (value) => upper(value.slice(0, 1)) + value.slice(1);
    case '@E':
      return async (value) => {
        const { unescape } = await import('./escapes');
        return unescape(value, 'ansi').text;
      };
    case '@P':
      return (value) => scope.promptString(value);
  }
  const pattern = await expandPattern(arg, scope);
  if (op[0] === '#' || op[0] === '%') return (value) => strip(value, op, pattern);

  if (!pattern) {
    // An empty pattern matches only as an anchor: ${x/#/pre} ${x/%/post}
    if (op !== '/#' && op !== '/%') return (value) => value;
  }
  /** In bash 5.2 an unquoted & in the replacement stands for what matched. */
  const pieces: (string | null)[] = [];
  if (arg2) {
    const builder = new Builder('');
    await expandInto(arg2, scope, builder, { split: false });
    builder.next();
    for (const { v, q } of builder.out.flat()) {
      if (q || !scope.flags.patsub || !v.includes('&'))
        pieces.push(!q && scope.flags.patsub ? v.replace(/\\([\\&])/g, '$1') : v);
      else
        for (const bit of v.split(/(\\[\\&]|&)/))
          pieces.push(bit === '&' ? null : /^\\[\\&]$/.test(bit) ? bit[1] : bit);
    }
  }
  const ignoreCase = scope.flags.nocasematch;
  const literal =
    !ignoreCase && !/[*?[(]/.test(pattern.replace(/\\[\s\S]/g, '')) ? unescapeGlob(pattern) : null;
  const fixed = pieces.includes(null) ? null : pieces.join('');
  const replace = (found: string): string => fixed ?? pieces.map((p) => p ?? found).join('');
  return (value) => {
    if (literal !== null) {
      if (op === '//') return value.replaceAll(literal, replace);
      if (op === '/') return value.replace(literal, replace);
      if (op === '/#')
        return value.startsWith(literal) ? replace(literal) + value.slice(literal.length) : value;
      return value.endsWith(literal)
        ? value.slice(0, value.length - literal.length) + replace(literal)
        : value;
    }
    return value.replace(replacer(op, pattern, ignoreCase), (found) =>
      found === '' && op !== '/#' && op !== '/%' ? '' : replace(found)
    );
  };
}

/* ------------------------------------------------------- paths ----------------------------------------------------- */

/** Bare text with a ~ in it: at the start of a word, and in assignments behind = and every colon. */
function tilde(text: string, at: number, parts: Part[], scope: Scope, to: Builder, mode: Mode): void {
  const add = (v: string, q: boolean): void => {
    if (!v) return;
    if (mode.nested && !q) {
      if (mode.split) to.split(v);
      else to.add(v, false);
    } else to.add(v, q);
  };
  // `make DIR=~/x`: bash treats an argument that looks like an assignment like one.
  const named = mode.split && at === 0 ? (/^[A-Za-z_]\w*=/.exec(text)?.[0].length ?? 0) : 0;
  const everywhere = mode.assignment || named > 0;
  let from = 0;
  for (let i = text.indexOf('~'); i >= 0; i = text.indexOf('~', i + 1)) {
    const starts = i === 0 ? at === 0 : (everywhere && text[i - 1] === ':') || i === named;
    if (!starts || i < from) continue;
    const end = (everywhere ? /^[^/:]*/ : /^[^/]*/).exec(text.slice(i))?.[0].length as number;
    // ~$user and ~"x" stay as they are.
    if (i + end === text.length && at < parts.length - 1) continue;
    const user = text.slice(i + 1, i + end);
    const home =
      user === ''
        ? (scope.param('HOME') ?? scope.homeOf('') ?? '/')
        : user === '+'
          ? scope.cwd
          : user === '-'
            ? (scope.param('OLDPWD') ?? null)
            : scope.homeOf(user);
    if (home === null) continue;
    add(text.slice(from, i), false);
    to.add(home, true);
    from = i + end;
  }
  add(text.slice(from), false);
}

async function glob(field: Field, scope: Scope): Promise<string[]> {
  const literal = joined(field);
  if (scope.flags.noglob || field.every((p) => p.q || !/[*?[(]/.test(p.v))) return [literal];
  const pattern = field.map((p) => (p.q ? escapeGlob(p.v) : p.v)).join('');
  if (!hasGlob(pattern)) return [literal];
  const found = await matchPaths(pattern, scope.fs, scope.cwd, scope.flags);
  if (found.length) {
    const locale = scope.param('LC_ALL') || scope.param('LC_COLLATE') || scope.param('LANG') || 'C';
    const ignored = scope.param('GLOBIGNORE');
    const kept = ignored
      ? found.filter((f) => !ignored.split(':').some((p) => p && globToRegex(p).test(f)))
      : found;
    return /^(C|POSIX)\b/.test(locale)
      ? kept.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      : kept.sort(compareNames);
  }
  if (scope.flags.failglob) throw new ExpansionProblem(`no match: ${literal}`);
  return scope.flags.nullglob ? [] : [literal];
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
        if (!last) nextFound.push(base);
        else if (base && !wantsDir) nextFound.push(base.endsWith('/') ? base : `${base}/`);
        else if (base) nextFound.push(base);
        if (await fs.isDir(dir))
          for await (const { stat } of fs.walk(dir))
            if (
              ((last && !wantsDir) || stat.type === 'dir') &&
              (flags.dotglob || !/\/\./.test(stat.path.slice(dir === '/' ? 0 : dir.length)))
            )
              nextFound.push(join(stat.path.slice(dir === '/' ? 1 : dir.length + 1)));
        continue;
      }
      if (!(await fs.isDir(dir))) continue;
      const regex = globToRegex(segment, {
        path: true,
        dotless: !/^(\\)?\./.test(segment) && !flags.dotglob,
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

export { ArithProblem, parseTemplate };
