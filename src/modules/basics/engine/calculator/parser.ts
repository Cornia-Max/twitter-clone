import {
  acos,
  add,
  asin,
  atan,
  CalcError,
  cos,
  divide,
  E,
  factorial,
  ln,
  log10,
  multiply,
  negate,
  parseNum,
  percent,
  PI,
  power,
  sin,
  sqrt,
  subtract,
  tan
} from './number';
import type { Angle, Num } from './number';

/* The expression is the text on the display: 2×(3+4)÷sin(30)−5%. Every key adds one token. */

export const FUNCTIONS = ['sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(', 'sin(', 'cos(', 'tan(', 'ln(', 'log('] as const;
const TOKEN =
  /\d*\.?\d+(?:E[+−-]?\d+)?\.?|\d+\.?|\.|sin⁻¹\(|cos⁻¹\(|tan⁻¹\(|sin\(|cos\(|tan\(|ln\(|log\(|[+−×÷^!%²√πe()]/gy;
const OPERATORS = '+−×÷^';

export const isNumberToken = (token: string): boolean => /^[\d.]/.test(token);

/** What people paste and type, in the calculator's own signs. */
export const fromKeyboard = (text: string): string =>
  text
    .replace(/\s|,(?=\d{3})/g, '')
    .replace(/\*/g, '×')
    .replace(/\//g, '÷')
    .replace(/[-–]/g, '−')
    .replace(/pi/gi, 'π')
    .replace(/sqrt/gi, '√')
    .replace(/asin\(/g, 'sin⁻¹(')
    .replace(/acos\(/g, 'cos⁻¹(')
    .replace(/atan\(/g, 'tan⁻¹(');

export function tokens(text: string): string[] {
  const found: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const match = TOKEN.exec(text);
    if (!match) throw new CalcError('format');
    found.push(match[0]);
  }
  return found;
}

interface Context {
  list: string[];
  at: number;
  angle: Angle;
}

/** The value of an expression. Brackets still open at the end are closed. */
export function evaluate(text: string, angle: Angle = 'deg'): Num {
  const context: Context = { list: tokens(text), at: 0, angle };
  if (!context.list.length) throw new CalcError('format');
  const value = sum(context);
  if (context.at < context.list.length) throw new CalcError('format');
  return value;
}

const next = (c: Context): string | undefined => c.list[c.at];

function sum(c: Context): Num {
  let value = product(c);
  while (next(c) === '+' || next(c) === '−') {
    const minus = c.list[c.at++] === '−';
    const from = c.at;
    let term = product(c);
    // 200 + 10% adds a tenth of the 200.
    if (isPercentage(c, from)) term = multiply(value, term);
    value = minus ? subtract(value, term) : add(value, term);
  }
  return value;
}

/** The term is nothing but "number %". */
const isPercentage = ({ list, at }: Context, from: number): boolean => {
  if (list[at - 1] !== '%') return false;
  const inner = list.slice(from, at - 1);
  if (inner.length === 1) return true;
  let depth = 0;
  return (
    inner[0] === '(' &&
    inner.at(-1) === ')' &&
    inner.every(
      (token, i) => (depth += token.endsWith('(') ? 1 : token === ')' ? -1 : 0) > 0 || i === inner.length - 1
    )
  );
};

const startsValue = (token: string | undefined): boolean =>
  !!token && !OPERATORS.includes(token) && !')!%²'.includes(token);

function product(c: Context): Num {
  let value = signed(c);
  for (;;) {
    const token = next(c);
    if (token === '×' || token === '÷') {
      c.at++;
      const factor = signed(c);
      value = token === '×' ? multiply(value, factor) : divide(value, factor);
    } else if (startsValue(token)) value = multiply(value, signed(c));
    else return value;
  }
}

function signed(c: Context): Num {
  if (next(c) === '−') {
    c.at++;
    return negate(signed(c));
  }
  const base = suffixed(c);
  if (next(c) !== '^') return base;
  c.at++;
  return power(base, signed(c));
}

function suffixed(c: Context): Num {
  let value = single(c);
  for (;;) {
    const token = next(c);
    if (token === '!') value = factorial(value);
    else if (token === '%') value = percent(value);
    else if (token === '²') value = multiply(value, value);
    else return value;
    c.at++;
  }
}

function single(c: Context): Num {
  const token = c.list[c.at++];
  if (!token) throw new CalcError('format');
  if (isNumberToken(token)) return parseNum(token);
  if (token === 'π') return PI;
  if (token === 'e') return E;
  if (token === '√') return sqrt(next(c) === '−' ? signed(c) : single(c));
  if (!token.endsWith('(')) throw new CalcError('format');
  const inner = sum(c);
  if (next(c) === ')') c.at++;
  else if (c.at < c.list.length) throw new CalcError('format');
  switch (token) {
    case 'sin(':
      return sin(inner, c.angle);
    case 'cos(':
      return cos(inner, c.angle);
    case 'tan(':
      return tan(inner, c.angle);
    case 'sin⁻¹(':
      return asin(inner, c.angle);
    case 'cos⁻¹(':
      return acos(inner, c.angle);
    case 'tan⁻¹(':
      return atan(inner, c.angle);
    case 'ln(':
      return ln(inner);
    case 'log(':
      return log10(inner);
    default:
      return inner;
  }
}

/** The value while somebody is still typing: what is unfinished at the end does not count yet. */
export function preview(text: string, angle: Angle): Num | null {
  let list = tokens(text);
  if (list.length < 2) return null;
  while (list.length && (OPERATORS.includes(list.at(-1) as string) || /[(√]$/.test(list.at(-1) as string)))
    list = list.slice(0, -1);
  // A number alone, or a number in brackets, is its own result.
  if (list.filter((token) => !/^[()]$/.test(token)).length < (list.some((t) => 'πe'.includes(t)) ? 1 : 2))
    return null;
  try {
    return evaluate(list.join(''), angle);
  } catch (error) {
    if (error instanceof CalcError) return null;
    throw error;
  }
}

/* ------------------------------------------------------ typing ---------------------------------------------------- */

/**
 * What the display says after a key: an operator replaces the one before it, a second point in a number does nothing,
 * brackets open or close by what makes sense there.
 */
export function press(text: string, key: string, at = text.length): { text: string; at: number } {
  const before = text.slice(0, at);
  const after = text.slice(at);
  const last = before.at(-1) ?? '';
  const put = (insert: string, cut = 0): { text: string; at: number } => ({
    text: before.slice(0, before.length - cut) + insert + after,
    at: at - cut + insert.length
  });
  const number = /[\d.]*$/.exec(before)?.[0] ?? '';
  if (key === '()') {
    const open = (before.match(/\(/g)?.length ?? 0) - (before.match(/\)/g)?.length ?? 0);
    return put(open > 0 && last && !'(+−×÷^√'.includes(last) ? ')' : '(');
  }
  if (/^\d$/.test(key)) return number === '0' && !/^[.\d]/.test(after) ? put(key, 1) : put(key);
  if (key === '.')
    return (number + (/^[\d.]*/.exec(after)?.[0] ?? '')).includes('.')
      ? { text, at }
      : put(number ? '.' : '0.');
  if (OPERATORS.includes(key)) {
    // A minus may follow × and ÷ as a sign, and begin a bracket or the whole expression.
    if (key === '−' && (!last || '(×÷^√'.includes(last))) return put(key);
    if (!last || last === '(' || last === '√') return { text, at };
    if (OPERATORS.includes(last)) {
      const cut = /[×÷^]−$/.test(before) ? 2 : 1;
      return before.length === cut ? { text, at } : put(key, cut);
    }
    return put(key);
  }
  if ('!%²'.includes(key)) return !last || '(+−×÷^√'.includes(last) ? { text, at } : put(key);
  return put(key);
}

/** Takes back one key, so that "sin(" goes in one piece. */
export function erase(text: string, at = text.length): { text: string; at: number } {
  const before = text.slice(0, at);
  const cut = FUNCTIONS.find((name) => before.endsWith(name))?.length ?? 1;
  return at ? { text: before.slice(0, -cut) + text.slice(at), at: Math.max(0, at - cut) } : { text, at };
}

/** With separators for thousands, for the display only. */
export const grouped = (text: string): string =>
  text.replace(/\d+(?:\.\d*)?(E[+−]?\d+)?/g, (found) => {
    const [whole, ...rest] = found.split(/(?=[.E])/);
    return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + rest.join('');
  });

/** Where position `at` of the plain text is in the grouped one, and back. */
export const toGrouped = (text: string, at: number): number => {
  const shown = grouped(text);
  let i = 0;
  for (let plain = 0; plain < at; i++) if (shown[i] !== ',') plain++;
  return i;
};
export const fromGrouped = (shown: string, at: number): number => shown.slice(0, at).replace(/,/g, '').length;
