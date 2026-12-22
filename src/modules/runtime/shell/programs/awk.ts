import { clock } from '@/kernel/clock';
import { Fatal, options } from '../host/proc';
import { Capture } from '../host/streams';
import { unescapeAnsi } from '../lang/parser';
import { formatPrintf } from '../lang/printf';
import type { Program, Proc } from '../host/proc';
import type { Writer } from '../host/streams';

/* ------------------------------------------------------- grammar --------------------------------------------------- */

type Expr =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'regex'; v: RegExp }
  | { t: 'var'; name: string }
  | { t: 'field'; index: Expr }
  | { t: 'index'; name: string; keys: Expr[] }
  | { t: 'in'; keys: Expr[]; name: string }
  | { t: 'assign'; op: string; target: Expr; value: Expr }
  | { t: 'step'; target: Expr; by: 1 | -1; prefix: boolean }
  | { t: 'unary'; op: string; a: Expr }
  | { t: 'binary'; op: string; a: Expr; b: Expr }
  | { t: 'match'; a: Expr; b: Expr; not: boolean }
  | { t: 'cond'; test: Expr; yes: Expr; no: Expr }
  | { t: 'call'; name: string; args: Expr[] }
  | { t: 'getline'; target?: Expr; file?: Expr; command?: Expr };

type Stmt =
  | { t: 'print'; args: Expr[]; format: boolean; to?: { op: '>' | '>>' | '|'; target: Expr } }
  | { t: 'expr'; e: Expr }
  | { t: 'if'; test: Expr; yes: Stmt; no?: Stmt }
  | { t: 'while'; test: Expr; body: Stmt; first: boolean }
  | { t: 'for'; init?: Stmt; test?: Expr; step?: Stmt; body: Stmt }
  | { t: 'forin'; name: string; array: string; body: Stmt }
  | { t: 'block'; body: Stmt[] }
  | { t: 'delete'; name: string; keys?: Expr[] }
  | { t: 'next' | 'break' | 'continue' | 'nextfile' }
  | { t: 'exit' | 'return'; value?: Expr };

interface Rule {
  kind: 'BEGIN' | 'END' | 'main';
  test?: Expr;
  until?: Expr;
  body?: Stmt;
  active?: boolean;
}
interface Fn {
  params: string[];
  body: Stmt;
}

interface Token {
  t: 'num' | 'str' | 'regex' | 'name' | 'func' | 'op' | 'nl' | 'end';
  v: string;
}
const KEYWORDS = new Set(
  'BEGIN END function func if else while for do break continue next nextfile exit return delete in getline print printf'.split(
    ' '
  )
);

function lex(source: string): Token[] {
  const tokens: Token[] = [];
  let at = 0;
  const regexAllowed = (): boolean => {
    const last = tokens.at(-1);
    return (
      !last ||
      last.t === 'nl' ||
      (last.t === 'op' && !/^[)\]$]$/.test(last.v) && last.v !== '++' && last.v !== '--') ||
      (last.t === 'name' && /^(return|print|printf|in|case)$/.test(last.v))
    );
  };
  while (at < source.length) {
    const rest = source.slice(at);
    const space = /^(?:[ \t\r]+|\\\r?\n|#[^\n]*)+/.exec(rest);
    if (space) {
      at += space[0].length;
      continue;
    }
    if (rest[0] === '\n') {
      tokens.push({ t: 'nl', v: '\n' });
      at++;
    } else if (/^(\d+\.?\d*|\.\d+)/.test(rest)) {
      const number = /^(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?)/.exec(rest)?.[0] ?? '';
      tokens.push({ t: 'num', v: number });
      at += number.length;
    } else if (rest[0] === '"') {
      const text = /^"((?:[^"\\]|\\[\s\S])*)"/.exec(rest);
      if (!text) throw new Fatal('cmd. line:1: ^ unterminated string', 1);
      tokens.push({ t: 'str', v: unescapeAnsi(text[1].replace(/\\\//g, '/')) });
      at += text[0].length;
    } else if (rest[0] === '/' && regexAllowed()) {
      const text = /^\/((?:[^/\\\n[]|\\.|\[(?:\^?\]?)(?:[^\]\\]|\\.)*\])+)\//.exec(rest);
      if (!text) throw new Fatal('cmd. line:1: ^ unterminated regexp', 1);
      tokens.push({ t: 'regex', v: text[1] });
      at += text[0].length;
    } else if (/^[A-Za-z_]/.test(rest)) {
      const name = /^\w+/.exec(rest)?.[0] ?? '';
      at += name.length;
      tokens.push({ t: !KEYWORDS.has(name) && source[at] === '(' ? 'func' : 'name', v: name });
    } else {
      const op =
        /^(\*\*=|\*\*|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|\^=|==|<=|>=|!=|!~|>>|[-+*/%^!<>|?:~$=,;(){}[\]])/.exec(
          rest
        )?.[0];
      if (!op) throw new Fatal(`cmd. line:1: ${source.trim()}\ncmd. line:1: ^ syntax error`, 1);
      tokens.push({ t: 'op', v: op });
      at += op.length;
    }
  }
  tokens.push({ t: 'end', v: '' });
  return tokens;
}

const awkRegex = (source: string): RegExp =>
  new RegExp(
    source
      .replace(
        /\[:(\w+):\]/g,
        (_, n: string) =>
          ({
            alpha: 'a-zA-Z',
            digit: '0-9',
            alnum: 'a-zA-Z0-9',
            space: '\\s',
            upper: 'A-Z',
            lower: 'a-z',
            blank: ' \\t',
            punct: '!-/:-@\\[-`{-~'
          })[n] ?? ''
      )
      .replace(/^\*/, '\\*')
  );

function parseAwk(source: string): { rules: Rule[]; functions: Map<string, Fn> } {
  const tokens = lex(source);
  let at = 0;
  const is = (v: string): boolean => tokens[at].v === v && tokens[at].t !== 'str' && tokens[at].t !== 'regex';
  const fail = (): never => {
    throw new Fatal(
      `cmd. line:1: ${source.trim().split('\n')[0]}\ncmd. line:1: ${' '.repeat(Math.min(60, at))}^ syntax error`,
      1
    );
  };
  const eat = (v: string): void => {
    if (!is(v)) fail();
    at++;
  };
  const newlines = (): void => {
    while (tokens[at].t === 'nl' || is(';')) at++;
  };
  const skipNl = (): void => {
    while (tokens[at].t === 'nl') at++;
  };
  /** Off inside `print a > b`, where > redirects. */
  let compareAllowed = true;
  let inAllowed = true;

  const expr = (): Expr => ternary();
  const ternary = (): Expr => {
    const test = or();
    if (is('?')) {
      at++;
      skipNl();
      const yes = ternary();
      skipNl();
      eat(':');
      skipNl();
      return { t: 'cond', test, yes, no: ternary() };
    }
    if (
      /^([-+*/%^]|\*\*)?=$/.test(tokens[at].v) &&
      tokens[at].t === 'op' &&
      /^(var|field|index)$/.test(test.t)
    ) {
      const op = tokens[at++].v;
      skipNl();
      return { t: 'assign', op: op.slice(0, -1).replace('**', '^'), target: test, value: ternary() };
    }
    return test;
  };
  const left = (next: () => Expr, ops: string[]): (() => Expr) => {
    return () => {
      let a = next();
      while (tokens[at].t === 'op' && ops.includes(tokens[at].v)) {
        const op = tokens[at++].v;
        skipNl();
        a = { t: 'binary', op, a, b: next() };
      }
      return a;
    };
  };
  const membership = (): Expr => {
    let a = matching();
    while (inAllowed && is('in')) {
      at++;
      a = { t: 'in', keys: [a], name: tokens[at++].v };
    }
    return a;
  };
  const matching = (): Expr => {
    let a = comparison();
    while (is('~') || is('!~')) {
      const not = tokens[at++].v === '!~';
      a = { t: 'match', a, b: comparison(), not };
    }
    return a;
  };
  const comparison = (): Expr => {
    const a = concatenation();
    if (tokens[at].t === 'op' && /^(<|<=|==|!=|>=)$/.test(tokens[at].v)) {
      const op = tokens[at++].v;
      return { t: 'binary', op, a, b: concatenation() };
    }
    if (compareAllowed && is('>')) {
      at++;
      return { t: 'binary', op: '>', a, b: concatenation() };
    }
    if (is('|') && tokens[at + 1].v === 'getline') {
      at += 2;
      return { t: 'getline', command: a, target: lvalueNext() };
    }
    return a;
  };
  const lvalueNext = (): Expr | undefined =>
    is('$') || (tokens[at].t === 'name' && !KEYWORDS.has(tokens[at].v)) ? primary() : undefined;
  const startsOperand = (): boolean => {
    const { t, v } = tokens[at];
    return (
      t === 'num' ||
      t === 'str' ||
      t === 'func' ||
      (t === 'name' && !KEYWORDS.has(v)) ||
      (t === 'op' && /^(\$|!|\(|-|\+|\+\+|--)$/.test(v))
    );
  };
  const concatenation = (): Expr => {
    let a = additive();
    while (startsOperand() && !is('-') && !is('+')) a = { t: 'binary', op: '', a, b: additive() };
    return a;
  };
  const unary = (): Expr => {
    if (is('!') || is('-') || is('+')) {
      const op = tokens[at++].v;
      return { t: 'unary', op, a: unary() };
    }
    return power();
  };
  const power = (): Expr => {
    const a = postfix();
    if (is('^') || is('**')) {
      at++;
      return { t: 'binary', op: '^', a, b: unary() };
    }
    return a;
  };
  const multiplicative = left(unary, ['*', '/', '%']);
  const additive = left(multiplicative, ['+', '-']);
  const and = left(membership, ['&&']);
  const or = left(and, ['||']);
  const postfix = (): Expr => {
    if (is('++') || is('--')) {
      const by = tokens[at++].v === '++' ? 1 : -1;
      return { t: 'step', target: primary(), by, prefix: true };
    }
    const a = primary();
    if ((is('++') || is('--')) && /^(var|field|index)$/.test(a.t))
      return { t: 'step', target: a, by: tokens[at++].v === '++' ? 1 : -1, prefix: false };
    return a;
  };
  const args = (close: string): Expr[] => {
    const list: Expr[] = [];
    const [c, i] = [compareAllowed, inAllowed];
    compareAllowed = inAllowed = true;
    skipNl();
    while (!is(close)) {
      list.push(expr());
      skipNl();
      if (is(',')) at++;
      else if (!is(close)) fail();
      skipNl();
    }
    at++;
    [compareAllowed, inAllowed] = [c, i];
    return list;
  };
  const primary = (): Expr => {
    const token = tokens[at];
    switch (token.t) {
      case 'num':
        at++;
        return { t: 'num', v: Number(token.v) };
      case 'str':
        at++;
        return { t: 'str', v: token.v };
      case 'regex':
        at++;
        return { t: 'regex', v: awkRegex(token.v) };
      case 'func':
        at += 2;
        return { t: 'call', name: token.v, args: args(')') };
      case 'name': {
        if (token.v === 'getline') {
          at++;
          const target = lvalueNext();
          if (!is('<')) return { t: 'getline', target };
          at++;
          return { t: 'getline', target, file: primary() };
        }
        if (KEYWORDS.has(token.v)) return fail();
        at++;
        if (is('[')) {
          at++;
          return { t: 'index', name: token.v, keys: args(']') };
        }
        if (token.v === 'length') return { t: 'call', name: 'length', args: [] };
        return { t: 'var', name: token.v };
      }
    }
    if (is('$')) {
      at++;
      return { t: 'field', index: is('++') || is('--') ? postfix() : is('-') ? unary() : primary() };
    }
    if (is('(')) {
      at++;
      const list = args(')');
      if (list.length > 1) {
        eat('in');
        return { t: 'in', keys: list, name: tokens[at++].v };
      }
      return list[0] ?? fail();
    }
    if (is('-') || is('!') || is('+')) return unary();
    return fail();
  };

  const endOfSimple = (): void => {
    if (is(';') || tokens[at].t === 'nl') newlines();
    else if (!is('}') && tokens[at].t !== 'end') fail();
  };
  const block = (): Stmt => {
    eat('{');
    const body: Stmt[] = [];
    newlines();
    while (!is('}')) {
      if (tokens[at].t === 'end') fail();
      body.push(statement());
      newlines();
    }
    at++;
    return { t: 'block', body };
  };
  const simple = (): Stmt => {
    if (is('print') || is('printf')) {
      const format = tokens[at++].v === 'printf';
      compareAllowed = false;
      let list: Expr[] = [];
      if (is('(')) {
        // print (a, b) > "file"  versus  print (a)(b)
        const start = at;
        at++;
        list = args(')');
        if (!(
          is(';') ||
          is('}') ||
          is('>') ||
          is('>>') ||
          is('|') ||
          tokens[at].t === 'nl' ||
          tokens[at].t === 'end'
        )) {
          at = start;
          list = [];
        } else if (list.length === 0) fail();
      }
      if (!list.length)
        while (!(
          is(';') ||
          is('}') ||
          is('>') ||
          is('>>') ||
          is('|') ||
          tokens[at].t === 'nl' ||
          tokens[at].t === 'end'
        )) {
          list.push(expr());
          if (!is(',')) break;
          at++;
          skipNl();
        }
      let to: Extract<Stmt, { t: 'print' }>['to'];
      if (is('>') || is('>>') || is('|')) to = { op: tokens[at++].v as '>', target: concatenation() };
      compareAllowed = true;
      return { t: 'print', args: list, format, to };
    }
    if (is('delete')) {
      at++;
      const name = tokens[at++].v;
      if (!is('[')) return { t: 'delete', name };
      at++;
      return { t: 'delete', name, keys: args(']') };
    }
    return { t: 'expr', e: expr() };
  };
  const statement = (): Stmt => {
    skipNl();
    if (is('{')) return block();
    if (is(';')) {
      at++;
      return { t: 'block', body: [] };
    }
    if (is('if')) {
      at++;
      eat('(');
      const test = expr();
      eat(')');
      const yes = statement();
      const mark = at;
      newlines();
      if (is('else')) {
        at++;
        return { t: 'if', test, yes, no: statement() };
      }
      at = mark;
      return { t: 'if', test, yes };
    }
    if (is('while')) {
      at++;
      eat('(');
      const test = expr();
      eat(')');
      return { t: 'while', test, body: statement(), first: false };
    }
    if (is('do')) {
      at++;
      const body = statement();
      newlines();
      eat('while');
      eat('(');
      const test = expr();
      eat(')');
      endOfSimple();
      return { t: 'while', test, body, first: true };
    }
    if (is('for')) {
      at++;
      eat('(');
      if (tokens[at].t === 'name' && tokens[at + 1].v === 'in' && tokens[at + 3].v === ')') {
        const name = tokens[at].v;
        const array = tokens[at + 2].v;
        at += 4;
        return { t: 'forin', name, array, body: statement() };
      }
      const init = is(';') ? undefined : simple();
      eat(';');
      skipNl();
      const test = is(';') ? undefined : expr();
      eat(';');
      skipNl();
      const step = is(')') ? undefined : simple();
      eat(')');
      return { t: 'for', init, test, step, body: statement() };
    }
    let out: Stmt;
    if (is('next') || is('break') || is('continue') || is('nextfile')) out = { t: tokens[at++].v as 'next' };
    else if (is('exit') || is('return')) {
      const t = tokens[at++].v as 'exit';
      out = {
        t,
        value: is(';') || is('}') || tokens[at].t === 'nl' || tokens[at].t === 'end' ? undefined : expr()
      };
    } else out = simple();
    endOfSimple();
    return out;
  };

  const rules: Rule[] = [];
  const functions = new Map<string, Fn>();
  for (newlines(); tokens[at].t !== 'end'; newlines()) {
    if (is('function') || is('func')) {
      at++;
      const name = tokens[at++].v;
      eat('(');
      const params: string[] = [];
      while (!is(')')) {
        params.push(tokens[at++].v);
        if (is(',')) at++;
        skipNl();
      }
      at++;
      skipNl();
      functions.set(name, { params, body: block() });
    } else if (is('BEGIN') || is('END')) {
      const kind = tokens[at++].v as 'BEGIN';
      rules.push({ kind, body: block() });
    } else if (is('{')) rules.push({ kind: 'main', body: block() });
    else {
      const test = expr();
      let until: Expr | undefined;
      if (is(',')) {
        at++;
        skipNl();
        until = expr();
      }
      rules.push({ kind: 'main', test, until, body: is('{') ? block() : undefined });
    }
  }
  return { rules, functions };
}

/* ------------------------------------------------------ evaluation ------------------------------------------------- */

/** Input that looks like a number compares like one ("strnum"). */
class NumericText {
  constructor(readonly text: string) {}
}
type Value = number | string | NumericText | undefined;
type Cell = Value | Map<string, Value>;

class Signal extends Error {
  constructor(
    readonly kind: 'next' | 'break' | 'continue' | 'exit' | 'return' | 'nextfile',
    readonly value?: Value
  ) {
    super(kind);
  }
}

const looksNumeric = (text: string): boolean => /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(text);
const toNumber = (v: Value): number =>
  typeof v === 'number' ? v : v === undefined ? 0 : parseFloat(typeof v === 'string' ? v : v.text) || 0;
const input = (text: string): Value => (looksNumeric(text) ? new NumericText(text) : text);

class Machine {
  readonly globals = new Map<string, Cell>();
  private frames: Map<string, Cell>[] = [];
  private fields: string[] = [''];
  private outputs = new Map<string, { writer: Writer; command?: string; capture?: Capture }>();
  private inputs = new Map<string, string[]>();
  private random = 0.237788;
  private steps = 0;

  constructor(
    private readonly p: Proc,
    private readonly functions: Map<string, Fn>,
    private readonly nextRecord: () => Promise<string | null>
  ) {
    for (const [name, value] of Object.entries({
      FS: ' ',
      OFS: ' ',
      ORS: '\n',
      RS: '\n',
      SUBSEP: '\x1c',
      CONVFMT: '%.6g',
      OFMT: '%.6g',
      NR: 0,
      NF: 0,
      FNR: 0,
      FILENAME: '',
      RSTART: 0,
      RLENGTH: -1
    }))
      this.globals.set(name, value);
    this.globals.set('ENVIRON', new Map(Object.entries(p.env)));
  }

  private scopeOf(name: string): Map<string, Cell> {
    const frame = this.frames.at(-1);
    return frame?.has(name) ? frame : this.globals;
  }
  get(name: string): Value {
    const value = this.scopeOf(name).get(name);
    if (value instanceof Map) throw new Fatal(`attempt to use array \`${name}' in a scalar context`, 2);
    return value;
  }
  set(name: string, value: Value): void {
    this.scopeOf(name).set(name, value);
    if (name === 'NF') {
      this.fields.length = Math.max(1, toNumber(value) + 1);
      for (let i = 1; i < this.fields.length; i++) this.fields[i] ??= '';
      this.join();
    }
  }
  private table(name: string): Map<string, Value> {
    const scope = this.scopeOf(name);
    let table = scope.get(name);
    if (!(table instanceof Map)) {
      table = new Map();
      scope.set(name, table);
    }
    return table;
  }
  text(v: Value, format = 'CONVFMT'): string {
    if (v === undefined) return '';
    if (typeof v === 'string') return v;
    if (v instanceof NumericText) return v.text;
    return Number.isInteger(v) && Math.abs(v) < 1e16
      ? String(v)
      : formatPrintf(String(this.globals.get(format)), [String(v)]);
  }

  setRecord(line: string): void {
    this.fields = [line, ...splitFields(line, this.text(this.get('FS')))];
    this.globals.set('NF', this.fields.length - 1);
  }
  private join(): void {
    this.fields[0] = this.fields.slice(1).join(this.text(this.get('OFS')));
  }
  private setField(index: number, value: string): void {
    if (index === 0) return this.setRecord(value);
    for (let i = this.fields.length; i <= index; i++) this.fields[i] = '';
    this.fields[index] = value;
    this.globals.set('NF', this.fields.length - 1);
    this.join();
  }

  private async key(keys: Expr[]): Promise<string> {
    const parts = [];
    for (const k of keys) parts.push(this.text(await this.eval(k)));
    return parts.join(this.text(this.get('SUBSEP')));
  }
  private async store(target: Expr, value: Value): Promise<Value> {
    if (target.t === 'var') this.set(target.name, value);
    else if (target.t === 'field') this.setField(toNumber(await this.eval(target.index)), this.text(value));
    else if (target.t === 'index') this.table(target.name).set(await this.key(target.keys), value);
    else throw new Fatal('assignment to something that is not a variable', 2);
    return value;
  }

  truthy(v: Value): boolean {
    if (v instanceof NumericText) return toNumber(v) !== 0;
    return typeof v === 'number' ? v !== 0 : !!v;
  }
  private compare(op: string, a: Value, b: Value): boolean {
    const numeric = typeof a !== 'string' && typeof b !== 'string';
    const [x, y] = numeric ? [toNumber(a), toNumber(b)] : [this.text(a), this.text(b)];
    switch (op) {
      case '<':
        return x < y;
      case '<=':
        return x <= y;
      case '==':
        return x === y;
      case '!=':
        return x !== y;
      case '>':
        return x > y;
      default:
        return x >= y;
    }
  }
  private arithmetic(op: string, a: number, b: number): number {
    switch (op) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '^':
        return a ** b;
      default:
        if (b === 0)
          throw new Fatal(
            `cmd. line:1: (FILENAME=${this.text(this.get('FILENAME')) || '-'} FNR=${this.text(this.get('FNR'))}) fatal: division by zero attempted`,
            2
          );
        return op === '/' ? a / b : a % b;
    }
  }
  private async regex(e: Expr): Promise<RegExp> {
    return e.t === 'regex' ? e.v : awkRegex(this.text(await this.eval(e)));
  }

  async eval(e: Expr): Promise<Value> {
    switch (e.t) {
      case 'num':
      case 'str':
        return e.v;
      case 'regex':
        return +e.v.test(this.fields[0]);
      case 'var':
        return this.get(e.name);
      case 'field': {
        const index = toNumber(await this.eval(e.index));
        if (index < 0) throw new Fatal(`attempt to access field ${index}`, 2);
        const text = this.fields[index];
        return text === undefined ? undefined : input(text);
      }
      case 'index': {
        const table = this.table(e.name);
        const key = await this.key(e.keys);
        if (!table.has(key)) table.set(key, undefined);
        return table.get(key);
      }
      case 'in':
        return +this.table(e.name).has(await this.key(e.keys));
      case 'assign': {
        const value = await this.eval(e.value);
        return this.store(
          e.target,
          e.op ? this.arithmetic(e.op, toNumber(await this.eval(e.target)), toNumber(value)) : value
        );
      }
      case 'step': {
        const before = toNumber(await this.eval(e.target));
        await this.store(e.target, before + e.by);
        return e.prefix ? before + e.by : before;
      }
      case 'unary': {
        const a = await this.eval(e.a);
        return e.op === '!' ? +!this.truthy(a) : e.op === '-' ? -toNumber(a) : toNumber(a);
      }
      case 'match':
        return +((await this.regex(e.b)).test(this.text(await this.eval(e.a))) !== e.not);
      case 'cond':
        return this.eval(this.truthy(await this.eval(e.test)) ? e.yes : e.no);
      case 'binary': {
        const a = await this.eval(e.a);
        if (e.op === '&&') return +(this.truthy(a) && this.truthy(await this.eval(e.b)));
        if (e.op === '||') return +(this.truthy(a) || this.truthy(await this.eval(e.b)));
        const b = await this.eval(e.b);
        if (e.op === '') return this.text(a) + this.text(b);
        return /^[-+*/%^]$/.test(e.op)
          ? this.arithmetic(e.op, toNumber(a), toNumber(b))
          : +this.compare(e.op, a, b);
      }
      case 'call':
        return this.call(e.name, e.args);
      case 'getline': {
        let line: string | null | undefined;
        if (e.file || e.command) {
          const key = this.text(await this.eval((e.file ?? e.command) as Expr));
          let lines = this.inputs.get(key);
          if (!lines) {
            let text: string | null;
            if (e.file) text = await this.p.fs.readText(this.p.path(key)).catch(() => null);
            else {
              const capture = new Capture();
              await this.p.exec(['sh', '-c', key], { stdout: capture });
              ({ text } = capture);
            }
            if (text === null) return -1;
            lines = text.replace(/\n$/, '').split('\n');
            if (text === '') lines = [];
            this.inputs.set(key, lines);
          }
          line = lines.shift();
        } else line = await this.nextRecord();
        if (line === null || line === undefined) return 0;
        if (e.target) await this.store(e.target, input(line));
        else this.setRecord(line);
        return 1;
      }
    }
  }

  private async call(name: string, args: Expr[]): Promise<Value> {
    const fn = this.functions.get(name);
    if (fn) {
      const frame = new Map<string, Cell>();
      for (const [i, param] of fn.params.entries()) {
        const arg = args[i];
        const table = arg?.t === 'var' ? this.scopeOf(arg.name).get(arg.name) : undefined;
        if (table instanceof Map) frame.set(param, table);
        else {
          const value = arg ? await this.eval(arg) : undefined;
          // An untouched variable passed on may turn out to be an array inside.
          if (value === undefined && arg?.t === 'var')
            frame.set(param, this.table(arg.name).size ? undefined : this.table(arg.name));
          else frame.set(param, value);
        }
      }
      if (this.frames.length > 400) throw new Fatal('function call nesting too deep', 2);
      this.frames.push(frame);
      try {
        await this.run(fn.body);
      } catch (error) {
        if (error instanceof Signal && error.kind === 'return') return error.value;
        throw error;
      } finally {
        this.frames.pop();
      }
      return undefined;
    }
    const value = async (i: number): Promise<Value> => (args[i] ? this.eval(args[i]) : undefined);
    const str = async (i: number): Promise<string> => this.text(await value(i));
    const num = async (i: number): Promise<number> => toNumber(await value(i));
    switch (name) {
      case 'length': {
        const [a] = args;
        if (a?.t === 'var') {
          const table = this.scopeOf(a.name).get(a.name);
          if (table instanceof Map) return table.size;
        }
        return [...(a ? await str(0) : this.fields[0])].length;
      }
      case 'substr': {
        const chars = [...(await str(0))];
        const from = Math.round(await num(1));
        const end = args[2] ? from + Math.round(await num(2)) : Infinity;
        return chars.slice(Math.max(0, from - 1), Math.max(0, end - 1)).join('');
      }
      case 'index':
        return (await str(0)).indexOf(await str(1)) + 1;
      case 'split': {
        const text = await str(0);
        const table = this.table((args[1] as { name: string }).name);
        table.clear();
        const separator = args[2]
          ? args[2].t === 'regex'
            ? args[2].v
            : await str(2)
          : this.text(this.get('FS'));
        const parts = splitFields(text, separator);
        parts.forEach((part, i) => table.set(String(i + 1), input(part)));
        return parts.length;
      }
      case 'sub':
      case 'gsub':
      case 'gensub': {
        const regex = await this.regex(args[0]);
        const by = await str(1);
        const how = name === 'gensub' ? await str(2) : '';
        const target: Expr = args[name === 'gensub' ? 3 : 2] ?? { t: 'field', index: { t: 'num', v: 0 } };
        const text = this.text(await this.eval(target));
        const nth = Number(how) || 0;
        let count = 0;
        const result = text.replace(new RegExp(regex.source, 'g'), (...m: unknown[]) => {
          count++;
          if ((name === 'sub' && count > 1) || (nth && count !== nth)) return m[0] as string;
          return by.replace(/\\\\|\\&|\\(\d)|&/g, (c, d?: string) =>
            c === '&'
              ? (m[0] as string)
              : c === '\\&'
                ? '&'
                : d && name === 'gensub'
                  ? String(m[Number(d)] ?? '')
                  : c === '\\\\'
                    ? '\\'
                    : c
          );
        });
        if (name === 'gensub') return result;
        if (count) await this.store(target, result);
        return name === 'sub' ? Math.min(1, count) : count;
      }
      case 'match': {
        const match = (await this.regex(args[1])).exec(await str(0));
        this.set('RSTART', match ? match.index + 1 : 0);
        this.set('RLENGTH', match ? match[0].length : -1);
        if (match && args[2]?.t === 'var') {
          const table = this.table(args[2].name);
          table.clear();
          match.forEach((m, i) => table.set(String(i), m ?? ''));
        }
        return match ? match.index + 1 : 0;
      }
      case 'sprintf': {
        const list = [];
        for (const arg of args) list.push(this.text(await this.eval(arg)));
        return formatPrintf(list[0] ?? '', list.slice(1));
      }
      case 'toupper':
        return (await str(0)).toUpperCase();
      case 'tolower':
        return (await str(0)).toLowerCase();
      case 'int':
        return Math.trunc(await num(0));
      case 'sqrt':
        return Math.sqrt(await num(0));
      case 'exp':
        return Math.exp(await num(0));
      case 'log':
        return Math.log(await num(0));
      case 'sin':
        return Math.sin(await num(0));
      case 'cos':
        return Math.cos(await num(0));
      case 'atan2':
        return Math.atan2(await num(0), await num(1));
      case 'rand':
        this.random = (this.random * 16807 + 0.1234567) % 1;
        return this.random;
      case 'srand': {
        const seed = args[0] ? await num(0) : clock.now() / 1000;
        this.random = ((seed * 0.6180339887) % 1) + 1e-6;
        return seed;
      }
      case 'systime':
        return Math.floor(this.p.fs.now() / 1000);
      case 'strftime': {
        const { strftime } = await import('../lang/printf');
        return strftime(
          (await str(0)) || '%a %b %e %H:%M:%S %Z %Y',
          new Date(args[1] ? (await num(1)) * 1000 : this.p.fs.now()),
          this.p.host.zone
        );
      }
      case 'system':
        await this.closeAll();
        return this.p.exec(['sh', '-c', await str(0)]);
      case 'close': {
        const key = await str(0);
        await this.closeOne(key);
        this.inputs.delete(key);
        return 0;
      }
      case 'fflush':
        return 0;
      default:
        throw new Fatal(`cmd. line:1: fatal: function \`${name}' not defined`, 2);
    }
  }

  private async closeOne(key: string): Promise<void> {
    const output = this.outputs.get(key);
    if (!output) return;
    this.outputs.delete(key);
    await output.writer.close();
    if (output.command && output.capture) {
      const { TextReader } = await import('../host/streams');
      await this.p.exec(['sh', '-c', output.command], { stdin: new TextReader(output.capture.text) });
    }
  }
  async closeAll(): Promise<void> {
    for (const key of [...this.outputs.keys()]) await this.closeOne(key);
  }

  async run(s: Stmt): Promise<void> {
    if (++this.steps % 2000 === 0) {
      this.p.job.check();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    switch (s.t) {
      case 'block':
        for (const inner of s.body) await this.run(inner);
        return;
      case 'expr':
        await this.eval(s.e);
        return;
      case 'print': {
        const values = [];
        for (const arg of s.args) values.push(this.text(await this.eval(arg), s.format ? 'CONVFMT' : 'OFMT'));
        const text = s.format
          ? formatPrintf(values[0] ?? '', values.slice(1))
          : (s.args.length ? values.join(this.text(this.get('OFS'))) : this.fields[0]) +
            this.text(this.get('ORS'));
        if (!s.to) return this.p.out(text);
        const target = this.text(await this.eval(s.to.target));
        let output = this.outputs.get(target);
        if (!output) {
          if (s.to.op === '|') {
            const capture = new Capture();
            output = { writer: capture, command: target, capture };
          } else if (target === '/dev/stderr') output = { writer: this.p.stderr };
          else output = { writer: await this.p.shell.openFile(this.p.path(target), s.to.op === '>>') };
          this.outputs.set(target, output);
        }
        output.writer.write(text);
        return;
      }
      case 'if':
        if (this.truthy(await this.eval(s.test))) await this.run(s.yes);
        else if (s.no) await this.run(s.no);
        return;
      case 'while':
        if (s.first && !(await this.loopBody(s.body))) return;
        while (this.truthy(await this.eval(s.test))) if (!(await this.loopBody(s.body))) return;
        return;
      case 'for':
        if (s.init) await this.run(s.init);
        while (!s.test || this.truthy(await this.eval(s.test))) {
          if (!(await this.loopBody(s.body))) return;
          if (s.step) await this.run(s.step);
        }
        return;
      case 'forin':
        for (const key of [...this.table(s.array).keys()]) {
          this.set(s.name, input(key));
          if (!(await this.loopBody(s.body))) return;
        }
        return;
      case 'delete':
        if (s.keys) this.table(s.name).delete(await this.key(s.keys));
        else this.table(s.name).clear();
        return;
      case 'next':
      case 'break':
      case 'continue':
      case 'nextfile':
        throw new Signal(s.t);
      case 'exit':
      case 'return':
        throw new Signal(s.t, s.value ? await this.eval(s.value) : undefined);
    }
  }
  private async loopBody(body: Stmt): Promise<boolean> {
    try {
      await this.run(body);
    } catch (error) {
      if (error instanceof Signal && error.kind === 'break') return false;
      if (!(error instanceof Signal && error.kind === 'continue')) throw error;
    }
    return true;
  }
}

function splitFields(text: string, separator: string | RegExp): string[] {
  if (separator === ' ') return text.trim() ? text.trim().split(/[ \t\n]+/) : [];
  if (text === '') return [];
  if (separator === '') return [...text];
  if (separator instanceof RegExp)
    return text.split(new RegExp(separator.source.replace(/\((?!\?)/g, '(?:')));
  return separator.length === 1 && separator !== '\\'
    ? text.split(separator)
    : text.split(new RegExp(awkRegex(separator).source.replace(/\((?!\?)/g, '(?:')));
}

export const awk: Program = async (p) => {
  const { all, opts, rest } = options(
    p,
    'F:v:f:',
    { 'field-separator:': 'F', 'assign:': 'v', 'file:': 'f' },
    { stopAtFirst: true, status: 2 }
  );
  const files = [...rest];
  const source = typeof opts.f === 'string' ? await p.textOf(opts.f) : files.shift();
  if (source === undefined)
    throw new Fatal(
      "Usage: awk [POSIX or GNU style options] -f progfile [--] file ...\nUsage: awk [POSIX or GNU style options] [--] 'program' file ...",
      1,
      false
    );
  const { rules, functions } = parseAwk(source);

  let lines: AsyncGenerator<string> | null = null;
  let left = files.length ? files : ['-'];
  const nextRecord = async (): Promise<string | null> => {
    for (;;) {
      if (!lines) {
        const name = left[0];
        if (name === undefined) return null;
        left = left.slice(1);
        const assign = /^([A-Za-z_]\w*)=(.*)$/.exec(name);
        if (assign) {
          machine.set(assign[1], input(unescapeAnsi(assign[2])));
          if (!left.length && files.every((f) => /^[A-Za-z_]\w*=/.test(f))) left = ['-'];
          continue;
        }
        machine.globals.set('FILENAME', name === '-' ? '' : name);
        machine.globals.set('FNR', 0);
        const inputs = p.inputs([name]);
        const first = await inputs.next();
        if (first.done) {
          p.failed = true;
          continue;
        }
        const separator = machine.text(machine.get('RS'));
        lines =
          separator === '\n'
            ? first.value.reader.lines()
            : records(await first.value.reader.text(), separator);
      }
      const { value, done } = await p.race(lines.next());
      if (done) {
        lines = null;
        continue;
      }
      machine.globals.set('NR', toNumber(machine.get('NR')) + 1);
      machine.globals.set('FNR', toNumber(machine.get('FNR')) + 1);
      return value;
    }
  };
  const machine = new Machine(p, functions, nextRecord);
  if (typeof opts.F === 'string') machine.set('FS', opts.F === 't' ? '\t' : unescapeAnsi(opts.F));
  for (const item of all.v ?? []) {
    const at = item.indexOf('=');
    machine.set(item.slice(0, at), input(unescapeAnsi(item.slice(at + 1))));
  }
  machine.globals.set('ARGC', files.length + 1);
  machine.globals.set('ARGV', new Map(['awk', ...files].map((f, i) => [String(i), f])));

  let status = 0;
  let exiting = false;
  const guard = async (work: () => Promise<void>): Promise<'next' | 'nextfile' | undefined> => {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof Signal)) throw error;
      if (error.kind === 'exit') {
        exiting = true;
        if (error.value !== undefined) status = toNumber(error.value);
      } else if (error.kind === 'next' || error.kind === 'nextfile') return error.kind;
    }
    return undefined;
  };
  const print: Stmt = { t: 'print', args: [], format: false };
  for (const rule of rules)
    if (rule.kind === 'BEGIN' && !exiting) await guard(() => machine.run(rule.body as Stmt));
  const main = rules.filter((r) => r.kind === 'main');
  if (!exiting && (main.length || rules.some((r) => r.kind === 'END')))
    for (let record = await nextRecord(); record !== null && !exiting; record = await nextRecord()) {
      machine.setRecord(record);
      const outcome = await guard(async () => {
        for (const rule of main) {
          if (rule.until) {
            if (!rule.active && !machine.truthy(await machine.eval(rule.test as Expr))) continue;
            rule.active = !machine.truthy(await machine.eval(rule.until));
          } else if (rule.test && !machine.truthy(await machine.eval(rule.test))) continue;
          await machine.run(rule.body ?? print);
        }
      });
      if (outcome === 'nextfile') lines = null;
      if (exiting) break;
    }
  const skipEnd = exiting && !rules.some((r) => r.kind === 'END');
  exiting = false;
  if (!skipEnd)
    for (const rule of rules)
      if (rule.kind === 'END' && !exiting) await guard(() => machine.run(rule.body as Stmt));
  await machine.closeAll();
  return status;
};

async function* records(text: string, separator: string): AsyncGenerator<string> {
  const parts =
    separator === ''
      ? text.trim().split(/\n{2,}/)
      : text.replace(/\n$/, '').split(separator.length === 1 ? separator : new RegExp(separator));
  yield* parts;
}
