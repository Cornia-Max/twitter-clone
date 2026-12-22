/** Shell arithmetic: 64-bit integers, C operators, variables by bare name. */
export interface ArithScope {
  get(name: string, index?: string): string;
  set(name: string, value: string, index?: string): void;
  /** Whether a subscript is a key of an associative array, and so no expression. */
  keyed(name: string): boolean;
}

export class ArithProblem extends Error {}

/** A plain number while it is exact, a BigInt beyond 2^53. */
type Int = number | bigint;

type Node =
  | { t: 'num'; v: Int }
  | { t: 'var'; name: string; index?: string; node?: Node | null }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node; right: string }
  | { t: 'and' | 'or'; a: Node; b: Node }
  | { t: 'if'; a: Node; b: Node; c: Node }
  | { t: 'set'; op: string; to: Extract<Node, { t: 'var' }>; b: Node; right: string }
  | { t: 'step'; to: Extract<Node, { t: 'var' }>; by: 1 | -1; before: boolean };

const narrow = (v: bigint): Int => {
  const n = BigInt.asIntN(64, v);
  return n >= -9007199254740991n && n <= 9007199254740991n ? Number(n) : n;
};
const OPERATOR = /\*\*|<<=|>>=|<<|>>|<=|>=|==|!=|&&|\|\||\+\+|--|[-+*/%&|^]=|[-+*/%<>=!~&|^?:(),]/y;
const NUMBER = /[0-9][0-9A-Za-z#@_]*/y;
const NAME = /[A-Za-z_][A-Za-z0-9_]*/y;
const BLANK = /[ \t\n\r]*/y;
const LEVEL: Record<string, number> = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '>': 7,
  '<=': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
  '**': 11
};

/** 077, 0x1f, 2#101, 36#zz */
function numeral(text: string, fail: (message: string, token: string) => never): Int {
  let base = 10;
  let digits = text;
  const hash = text.indexOf('#');
  if (hash > 0) {
    base = Number(text.slice(0, hash));
    digits = text.slice(hash + 1);
    if (!/^\d+$/.test(text.slice(0, hash)) || base < 2 || base > 64) fail('invalid arithmetic base', text);
    if (!digits) fail('invalid integer constant', text);
  } else if (/^0[xX]/.test(text)) {
    base = 16;
    digits = text.slice(2);
  } else if (/^0./.test(text)) {
    base = 8;
    digits = text.slice(1);
  }
  let total = 0n;
  let small = 0;
  const big = digits.length > 10;
  for (const ch of digits) {
    const code = ch.charCodeAt(0);
    const digit =
      code >= 48 && code <= 57
        ? code - 48
        : code >= 97 && code <= 122
          ? code - 87
          : code >= 65 && code <= 90
            ? code - (base <= 36 ? 55 : 29)
            : ch === '@'
              ? 62
              : ch === '_'
                ? 63
                : 99;
    if (digit >= base)
      fail(
        hash > 0 || (digit < 36 && base !== 10) || digit < 10
          ? 'value too great for base'
          : 'value too great for base',
        text
      );
    if (big) total = total * BigInt(base) + BigInt(digit);
    else small = small * base + digit;
  }
  return big ? narrow(total) : small;
}

function compile(source: string): Node | null {
  let at = 0;
  /** Where the current token starts, for "error token is". */
  let last = 0;
  let token = '';
  let kind: 'num' | 'name' | 'op' | 'end' = 'end';
  const fail = (message: string, rest = source.slice(last)): never => {
    throw new ArithProblem(`${source.trimStart()}: ${message} (error token is "${rest}")`);
  };
  const next = (): void => {
    BLANK.lastIndex = at;
    BLANK.exec(source);
    at = BLANK.lastIndex;
    last = at;
    if (at >= source.length) {
      kind = 'end';
      token = '';
      return;
    }
    for (const [regex, as] of [
      [NUMBER, 'num'],
      [NAME, 'name'],
      [OPERATOR, 'op']
    ] as const) {
      regex.lastIndex = at;
      const found = regex.exec(source);
      if (!found) continue;
      [token] = found;
      kind = as;
      at += token.length;
      return;
    }
    kind = 'op';
    token = source[at];
    at++;
    if (!/[{}[\].;@#$\\'"`]/.test(token)) return;
    fail(
      last === source.search(/\S/) || expecting
        ? 'syntax error: operand expected'
        : 'syntax error: invalid arithmetic operator'
    );
  };
  let expecting = true;
  const is = (op: string): boolean => kind === 'op' && token === op;

  const variable = (): Extract<Node, { t: 'var' }> => {
    const name = token;
    let index: string | undefined;
    if (source[at] === '[') {
      let depth = 0;
      let end = at;
      for (; end < source.length; end++) {
        if (source[end] === '[') depth++;
        else if (source[end] === ']' && !--depth) break;
      }
      if (end >= source.length) {
        last = at - name.length;
        fail('bad array subscript', source.slice(last));
      }
      index = source.slice(at + 1, end);
      at = end + 1;
    }
    expecting = false;
    next();
    return { t: 'var', name, index };
  };
  const primary = (): Node => {
    expecting = true;
    if (kind === 'num') {
      const v = numeral(token, (message, text) => fail(message, text));
      expecting = false;
      next();
      return { t: 'num', v };
    }
    if (kind === 'name') {
      const node = variable();
      if (is('++') || is('--')) {
        const by = is('++') ? 1 : -1;
        next();
        return { t: 'step', to: node, by, before: true };
      }
      return node;
    }
    if (is('(')) {
      next();
      const node = comma();
      if (!is(')')) fail("missing `)'");
      expecting = false;
      next();
      return node;
    }
    if (is('++') || is('--')) {
      const op = token;
      const by = op === '++' ? 1 : -1;
      next();
      if ((kind as string) === 'name') return { t: 'step', to: variable(), by, before: false };
      // --5 is -(-5)
      const inner = unary();
      return { t: 'un', op: op[0], a: { t: 'un', op: op[0], a: inner } };
    }
    if (is('-') || is('+') || is('!') || is('~')) {
      const op = token;
      next();
      return { t: 'un', op, a: unary() };
    }
    return fail('syntax error: operand expected', source.slice(last) || source.slice(lastOperator));
  };
  let lastOperator = 0;
  const unary = (): Node => primary();
  const binary = (minimum: number): Node => {
    let left = primary();
    for (;;) {
      const level = kind === 'op' ? LEVEL[token] : undefined;
      if (!level || level < minimum) return left;
      const op = token;
      lastOperator = last;
      next();
      const from = last;
      // Unary operators bind tighter than **, which groups to the right.
      const right = binary(op === '**' ? level : level + 1);
      const text = source.slice(from);
      left =
        op === '&&' || op === '||'
          ? { t: op === '&&' ? 'and' : 'or', a: left, b: right }
          : { t: 'bin', op, a: left, b: right, right: text };
    }
  };
  const ternary = (): Node => {
    const test = binary(1);
    if (is('?')) {
      lastOperator = last;
      next();
      if (is(':')) fail('expression expected');
      const yes = comma();
      if (!is(':')) fail("`:' expected for conditional expression");
      lastOperator = last;
      next();
      if ((kind as string) === 'end') fail('expression expected', source.slice(lastOperator));
      return { t: 'if', a: test, b: yes, c: assignment() };
    }
    return test;
  };
  const assignment = (): Node => {
    const left = ternary();
    if (kind === 'op' && /^([-+*/%&|^]|<<|>>)?=$/.test(token)) {
      if (left.t !== 'var') return fail('attempted assignment to non-variable');
      const op = token.slice(0, -1);
      lastOperator = last;
      next();
      const from = last;
      const b = assignment();
      return { t: 'set', op, to: left, b, right: source.slice(from) };
    }
    return left;
  };
  const comma = (): Node => {
    let node = assignment();
    while (is(',')) {
      lastOperator = last;
      next();
      const b = assignment();
      node = { t: 'bin', op: ',', a: node, b, right: '' };
    }
    return node;
  };

  next();
  if ((kind as string) === 'end') return null;
  const node = comma();
  if ((kind as string) !== 'end')
    fail(
      (kind as string) === 'op' && !/[()?:,=]/.test(token)
        ? 'syntax error: invalid arithmetic operator'
        : 'syntax error in expression'
    );
  return node;
}

const compiled = new Map<string, Node | null>();
function compiledOf(source: string): Node | null {
  let node = compiled.get(source);
  if (node === undefined) {
    node = compile(source);
    if (compiled.size > 2000) compiled.clear();
    if (source.length < 500) compiled.set(source, node);
  }
  return node;
}

export function evaluateBig(source: string, scope: ArithScope, depth = 0): Int {
  const root = compiledOf(source);
  if (!root) return 0;

  const subscript = (node: Extract<Node, { t: 'var' }>): string | undefined => {
    if (node.index === undefined) return undefined;
    if (scope.keyed(node.name)) return node.index.replace(/^(["'])(.*)\1$/s, '$2');
    return String(evaluateBig(node.index, scope, depth));
  };
  const read = (name: string, index: string | undefined): Int => {
    const value = scope.get(name, index);
    if (!value) return 0;
    if (/^(?:0|-?[1-9][0-9]{0,14})$/.test(value)) return +value;
    if (depth > 1000)
      throw new ArithProblem(`${value}: expression recursion level exceeded (error token is "${value}")`);
    return evaluateBig(value, scope, depth + 1);
  };
  const apply = (op: string, a: Int, b: Int, right: string): Int => {
    if (typeof a === 'number' && typeof b === 'number') {
      switch (op) {
        case '+':
        case '-':
        case '*': {
          const v = op === '+' ? a + b : op === '-' ? a - b : a * b;
          if (v <= 9007199254740991 && v >= -9007199254740991) return v + 0;
          break;
        }
        case '/':
        case '%':
          if (b === 0)
            throw new ArithProblem(`${source.trimStart()}: division by 0 (error token is "${right}")`);
          return (op === '/' ? Math.trunc(a / b) : a % b) + 0;
        case '==':
          return +(a === b);
        case '!=':
          return +(a !== b);
        case '<':
          return +(a < b);
        case '>':
          return +(a > b);
        case '<=':
          return +(a <= b);
        case '>=':
          return +(a >= b);
        case ',':
          return b;
      }
    }
    const [x, y] = [BigInt(a), BigInt(b)];
    switch (op) {
      case '+':
        return narrow(x + y);
      case '-':
        return narrow(x - y);
      case '*':
        return narrow(x * y);
      case '/':
      case '%':
        if (y === 0n)
          throw new ArithProblem(`${source.trimStart()}: division by 0 (error token is "${right}")`);
        return narrow(op === '/' ? x / y : x % y);
      case '**': {
        if (y < 0n)
          throw new ArithProblem(`${source.trimStart()}: exponent less than 0 (error token is "${right}")`);
        let result = 1n;
        for (let base = x, n = y; n > 0n; n >>= 1n) {
          if (n & 1n) result = BigInt.asIntN(64, result * base);
          base = BigInt.asIntN(64, base * base);
        }
        return narrow(result);
      }
      case '<<':
        return narrow(x << (y & 63n));
      case '>>':
        return narrow(x >> (y & 63n));
      case '&':
        return narrow(x & y);
      case '|':
        return narrow(x | y);
      case '^':
        return narrow(x ^ y);
      case '==':
        return +(x === y);
      case '!=':
        return +(x !== y);
      case '<':
        return +(x < y);
      case '>':
        return +(x > y);
      case '<=':
        return +(x <= y);
      case '>=':
        return +(x >= y);
      default:
        return b;
    }
  };
  const run = (node: Node): Int => {
    switch (node.t) {
      case 'num':
        return node.v;
      case 'var':
        return read(node.name, subscript(node));
      case 'bin': {
        const a = run(node.a);
        return apply(node.op, a, run(node.b), node.right);
      }
      case 'and':
        return +(run(node.a) != 0 && run(node.b) != 0);
      case 'or':
        return +(run(node.a) != 0 || run(node.b) != 0);
      case 'if':
        return run(node.a) != 0 ? run(node.b) : run(node.c);
      case 'un': {
        const a = run(node.a);
        if (node.op === '!') return +(a == 0);
        if (node.op === '+') return a;
        if (node.op === '-') return apply('-', 0, a, '');
        return narrow(~BigInt(a));
      }
      case 'set': {
        const index = subscript(node.to);
        let value = run(node.b);
        if (node.op) value = apply(node.op, read(node.to.name, index), value, node.right);
        scope.set(node.to.name, String(value), index);
        return value;
      }
      case 'step': {
        const index = subscript(node.to);
        const before = read(node.to.name, index);
        const after = apply('+', before, node.by, '');
        scope.set(node.to.name, String(after), index);
        return node.before ? before : after;
      }
    }
  };
  return run(root);
}

/** The value as a plain number, for offsets and conditions; exact up to 2^53. */
export const evaluate = (source: string, scope: ArithScope): number => Number(evaluateBig(source, scope));
