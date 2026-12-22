/** Shell arithmetic: integers, C operators, variables by bare name. */
export interface ArithScope {
  get(name: string): string;
  set(name: string, value: string): void;
}

export class ArithProblem extends Error {}

type Token =
  { t: 'num'; v: number } | { t: 'name'; v: string } | { t: 'op'; v: string } | { t: 'end'; v: '' };

const OPERATORS =
  /^(\*\*=?|<<=|>>=|<<|>>|<=|>=|==|!=|&&|\|\||\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|[-+*/%<>=!~&|^?:(),])/;
const BINARY: Record<string, number> = {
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
  '**': 12
};

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let rest = source.trim();
  while (rest) {
    const number = /^(?:(\d+)#([0-9a-zA-Z]+)|0[xX]([0-9a-fA-F]+)|(\d+))/.exec(rest);
    const name = /^\$?([A-Za-z_]\w*(?:\[[^\]]*\])?)/.exec(rest);
    const operator = OPERATORS.exec(rest);
    if (number) {
      const [, base, digits, hex, plain] = number;
      if (plain && /^0\d*[89]/.test(plain))
        throw new ArithProblem(`${plain}: value too great for base (error token is "${plain}")`);
      const value = base
        ? parseInt(digits, Number(base))
        : hex
          ? parseInt(hex, 16)
          : parseInt(plain, /^0\d/.test(plain) ? 8 : 10);
      if (Number.isNaN(value))
        throw new ArithProblem(`${rest}: value too great for base (error token is "${rest}")`);
      tokens.push({ t: 'num', v: value });
      rest = rest.slice(number[0].length).trimStart();
    } else if (name) {
      tokens.push({ t: 'name', v: name[1] });
      rest = rest.slice(name[0].length).trimStart();
    } else if (operator) {
      tokens.push({ t: 'op', v: operator[0] });
      rest = rest.slice(operator[0].length).trimStart();
    } else throw new ArithProblem(`${source}: syntax error: operand expected (error token is "${rest}")`);
  }
  tokens.push({ t: 'end', v: '' });
  return tokens;
}

export function evaluate(source: string, scope: ArithScope, depth = 0): number {
  const tokens = tokenize(source);
  if (tokens.length === 1) return 0;
  let at = 0;
  /** Off while skipping the untaken side of && || ?: so it has no side effects. */
  let live = true;

  const isOp = (v: string): boolean => tokens[at].t === 'op' && tokens[at].v === v;
  const fail = (): never => {
    const left = tokens
      .slice(at)
      .map((t) => t.v)
      .join(' ');
    throw new ArithProblem(`${source}: syntax error in expression (error token is "${left.trim()}")`);
  };
  const read = (name: string): number => {
    const value = scope.get(name).trim();
    if (!value) return 0;
    if (/^-?\d+$/.test(value) && !/^-?0\d/.test(value)) return Number(value);
    if (depth > 20)
      throw new ArithProblem(`${value}: expression recursion level exceeded (error token is "${value}")`);
    return evaluate(value, scope, depth + 1);
  };
  const write = (name: string, value: number): number => {
    if (live) scope.set(name, String(value));
    return value;
  };
  const apply = (op: string, a: number, b: number): number => {
    switch (op) {
      case '+':
        return a + b;
      case '-':
        return a - b;
      case '*':
        return a * b;
      case '/':
      case '%':
        if (b === 0) {
          if (!live) return 0;
          throw new ArithProblem(`${source}: division by 0 (error token is "${b}")`);
        }
        return op === '/' ? Math.trunc(a / b) : a % b;
      case '**':
        if (b < 0) throw new ArithProblem(`${source}: exponent less than 0 (error token is "${b}")`);
        return a ** b;
      case '<<':
        return Number(BigInt.asIntN(64, BigInt(a) << BigInt(b)));
      case '>>':
        return Number(BigInt(a) >> BigInt(b));
      case '&':
        return Number(BigInt(a) & BigInt(b));
      case '|':
        return Number(BigInt(a) | BigInt(b));
      case '^':
        return Number(BigInt(a) ^ BigInt(b));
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
      default:
        return +(a >= b);
    }
  };

  const primary = (): number => {
    const token = tokens[at];
    if (token.t === 'num') return (at++, token.v);
    if (token.t === 'name') {
      at++;
      const next = tokens[at];
      if (next.t === 'op') {
        if (next.v === '++' || next.v === '--') {
          at++;
          const before = read(token.v);
          write(token.v, before + (next.v === '++' ? 1 : -1));
          return before;
        }
        if (next.v === '=') return (at++, write(token.v, ternary()));
        if (/^(\*\*|<<|>>|[-+*/%&|^])=$/.test(next.v)) {
          at++;
          const value = ternary();
          return write(token.v, apply(next.v.slice(0, -1), read(token.v), value));
        }
      }
      return read(token.v);
    }
    if (isOp('(')) {
      at++;
      const value = comma();
      if (!isOp(')')) fail();
      at++;
      return value;
    }
    if (isOp('++') || isOp('--')) {
      const delta = isOp('++') ? 1 : -1;
      at++;
      const target = tokens[at++];
      if (target.t !== 'name') return fail();
      return write(target.v, read(target.v) + delta);
    }
    if (isOp('-')) return (at++, -unaryOperand());
    if (isOp('+')) return (at++, unaryOperand());
    if (isOp('!')) return (at++, +!unaryOperand());
    if (isOp('~')) return (at++, ~unaryOperand());
    return fail();
  };
  const unaryOperand = (): number => binary(11);
  const binary = (minimum: number): number => {
    let left = primary();
    for (;;) {
      const token = tokens[at];
      const power = token.t === 'op' ? BINARY[token.v] : undefined;
      if (!power || power < minimum) return left;
      const op = token.v as string;
      at++;
      if (op === '&&' || op === '||') {
        const before = live;
        const decided = op === '&&' ? !left : !!left;
        if (decided) live = false;
        const right = binary(power + 1);
        live = before;
        left = decided ? +(op === '||') : +!!right;
      } else left = apply(op, left, binary(op === '**' ? power : power + 1));
    }
  };
  const ternary = (): number => {
    const test = binary(1);
    if (!isOp('?')) return test;
    at++;
    const before = live;
    live = before && !!test;
    const yes = ternary();
    if (!isOp(':')) fail();
    at++;
    live = before && !test;
    const no = ternary();
    live = before;
    return test ? yes : no;
  };
  const comma = (): number => {
    let value = ternary();
    while (isOp(',')) {
      at++;
      value = ternary();
    }
    return value;
  };

  const result = comma();
  if (tokens[at].t !== 'end') fail();
  return result;
}
