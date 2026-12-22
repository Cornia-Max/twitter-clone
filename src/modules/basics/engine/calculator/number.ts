/* Exact numbers for the calculator: fractions of whole numbers of any size, so 0.1 + 0.2 is 0.3 and 1 ÷ 3 × 3 is 1.
   What no fraction can say (π, most roots) is kept to 80 digits and marked as inexact. */

export interface Num {
  n: bigint;
  /** Always positive. */
  d: bigint;
  exact: boolean;
}

export type Problem = 'zero' | 'real' | 'format' | 'large';
export class CalcError extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

const DIGITS = 80;
const ONE = 10n ** BigInt(DIGITS);
const abs = (n: bigint): bigint => (n < 0n ? -n : n);

function gcd(a: bigint, b: bigint): bigint {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** Bits a number may grow to before the calculator gives up. */
const LIMIT = 10n ** 9000n;

export function num(n: bigint, d = 1n, exact = true): Num {
  if (d === 0n) throw new CalcError('zero');
  if (d < 0n) [n, d] = [-n, -d];
  if (abs(n) > LIMIT * d) throw new CalcError('large');
  if (!exact) return { n: (n * ONE) / d, d: ONE, exact };
  const common = gcd(abs(n), d);
  return common > 1n ? { n: n / common, d: d / common, exact } : { n, d, exact };
}

export function parseNum(text: string): Num {
  const [, whole, part = '', power = '0'] = /^(\d*)\.?(\d*)(?:E([+−-]?\d+))?$/.exec(text) ?? [];
  if (whole === undefined || !(whole + part)) throw new CalcError('format');
  const shift = Number(power.replace('−', '-')) - part.length;
  if (Math.abs(shift) > 9000) throw new CalcError('large');
  const digits = BigInt(whole + part);
  return shift < 0 ? num(digits, 10n ** BigInt(-shift)) : num(digits * 10n ** BigInt(shift));
}

export const add = (a: Num, b: Num): Num => tidy(num(a.n * b.d + b.n * a.d, a.d * b.d, a.exact && b.exact));
export const negate = (a: Num): Num => ({ ...a, n: -a.n });
export const subtract = (a: Num, b: Num): Num => add(a, negate(b));
export const multiply = (a: Num, b: Num): Num => tidy(num(a.n * b.n, a.d * b.d, a.exact && b.exact));
export const divide = (a: Num, b: Num): Num => tidy(num(a.n * b.d, a.d * b.n, a.exact && b.exact));

const fixed = (a: Num): bigint => (a.n * ONE) / a.d;
const real = (x: bigint): Num => tidy({ n: x, d: ONE, exact: false });

/** An inexact value within a hair of a short decimal is that decimal: √2 × √2 is 2. */
function tidy(a: Num): Num {
  if (a.exact) return a;
  const x = fixed(a);
  const unit = 10n ** BigInt(DIGITS - 12);
  const hair = 10n ** BigInt(DIGITS - 50) + abs(x) / 10n ** 55n;
  const near = ((x + (x < 0n ? -unit / 2n : unit / 2n)) / unit) * unit;
  if (abs(x - near) > hair) return { n: x, d: ONE, exact: false };
  // Nothing but an exact zero may turn into zero.
  return near === 0n && x !== 0n && abs(x) > 10n ** 12n ? { n: x, d: ONE, exact: false } : num(near, ONE);
}

/* --------------------------------------------------- functions --------------------------------------------------- */

const times = (a: bigint, b: bigint): bigint => (a * b) / ONE;

function root(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << (BigInt(n.toString(2).length + 1) / 2n);
  for (;;) {
    const next = (x + n / x) >> 1n;
    if (next >= x) return x;
    x = next;
  }
}

/** arctan(1/n), for π. */
function arccot(n: bigint): bigint {
  let term = ONE / n;
  let sum = term;
  for (let k = 3n, sign = -1n; term; k += 2n, sign = -sign) {
    term /= n * n;
    sum += (sign * term) / k;
  }
  return sum;
}
export const PI: Num = { n: 4n * (4n * arccot(5n) - arccot(239n)), d: ONE, exact: false };
const pi = PI.n;

function expFixed(x: bigint): bigint {
  if (x < 0n) return (ONE * ONE) / expFixed(-x);
  if (x > 20_000n * ONE) throw new CalcError('large');
  // Halved until the series is short, then squared back. Guard digits make up for the squaring.
  const guard = 10n ** 30n;
  const unit = ONE * guard;
  const halvings = Math.max(0, (x / ONE).toString(2).length + 8);
  const small = (x * guard) / (1n << BigInt(halvings));
  let term = unit;
  let sum = unit;
  for (let k = 1n; term; k++) {
    term = (term * small) / unit / k;
    sum += term;
  }
  for (let i = 0; i < halvings; i++) sum = (sum * sum) / unit;
  return sum / guard;
}
export const E: Num = { n: expFixed(ONE), d: ONE, exact: false };

function lnFixed(x: bigint): bigint {
  if (x <= 0n) throw new CalcError('real');
  // x = 2^k · m with m near 1, and ln m as a series in (m − 1) / (m + 1).
  let k = 0n;
  while (x > (3n * ONE) / 2n) {
    x /= 2n;
    k++;
  }
  while (x < (3n * ONE) / 4n) {
    x *= 2n;
    k--;
  }
  const series = (m: bigint): bigint => {
    const y = ((m - ONE) * ONE) / (m + ONE);
    const square = times(y, y);
    let term = y;
    let sum = y;
    for (let i = 3n; term; i += 2n) {
      term = times(term, square);
      sum += term / i;
    }
    return 2n * sum;
  };
  return series(x) + (k ? k * series(2n * ONE) : 0n);
}

function sinFixed(x: bigint): bigint {
  x %= 2n * pi;
  if (x > pi) x -= 2n * pi;
  if (x < -pi) x += 2n * pi;
  if (x > pi / 2n) x = pi - x;
  if (x < -pi / 2n) x = -pi - x;
  const square = times(x, x);
  let term = x;
  let sum = x;
  for (let k = 2n; term; k += 2n) {
    term = -times(term, square) / (k * (k + 1n));
    sum += term;
  }
  return sum;
}

function atanFixed(x: bigint): bigint {
  if (x < 0n) return -atanFixed(-x);
  if (x > ONE) return pi / 2n - atanFixed((ONE * ONE) / x);
  // Halving the angle twice makes the series converge quickly.
  for (let i = 0; i < 2; i++) x = (x * ONE) / (ONE + root((ONE + times(x, x)) * ONE));
  const square = times(x, x);
  let term = x;
  let sum = x;
  for (let k = 3n; term; k += 2n) {
    term = -times(term, square);
    sum += term / k;
  }
  return 4n * sum;
}

export function sqrt(a: Num): Num {
  if (a.n < 0n) throw new CalcError('real');
  if (a.exact) {
    const n = root(a.n);
    const d = root(a.d);
    if (n * n === a.n && d * d === a.d) return num(n, d);
  }
  return real(root((a.n * ONE * ONE) / a.d));
}

export type Angle = 'deg' | 'rad';
const toRadians = (a: Num, angle: Angle): bigint =>
  angle === 'deg' ? fixed(num(a.n * pi, a.d * 180n * ONE, false)) : fixed(a);
const fromRadians = (x: bigint, angle: Angle): Num => real(angle === 'deg' ? (x * 180n * ONE) / pi : x);

export const sin = (a: Num, angle: Angle): Num => real(sinFixed(toRadians(a, angle)));
export const cos = (a: Num, angle: Angle): Num => real(sinFixed(toRadians(a, angle) + pi / 2n));
export function tan(a: Num, angle: Angle): Num {
  const below = cos(a, angle);
  if (below.n === 0n) throw new CalcError('real');
  return divide(sin(a, angle), below);
}
export const atan = (a: Num, angle: Angle): Num => fromRadians(atanFixed(fixed(a)), angle);
export function asin(a: Num, angle: Angle): Num {
  const x = fixed(a);
  if (abs(x) > ONE) throw new CalcError('real');
  if (abs(x) === ONE) return fromRadians(x > 0n ? pi / 2n : -pi / 2n, angle);
  return fromRadians(atanFixed((x * ONE) / root((ONE - times(x, x)) * ONE)), angle);
}
export const acos = (a: Num, angle: Angle): Num => subtract(fromRadians(pi / 2n, angle), asin(a, angle));

export function ln(a: Num): Num {
  if (a.n <= 0n) throw new CalcError('real');
  // Numbers far from 1 keep their digits when numerator and denominator are taken apart.
  const size = a.n.toString().length - a.d.toString().length;
  if (Math.abs(size) < 20) return real(lnFixed(fixed(a)));
  const scaled =
    size > 0 ? num(a.n, a.d * 10n ** BigInt(size), a.exact) : num(a.n * 10n ** BigInt(-size), a.d, a.exact);
  return real(lnFixed(fixed(scaled)) + BigInt(size) * lnFixed(10n * ONE));
}
export function log10(a: Num): Num {
  if (a.exact && a.n > 0n) {
    const [n, d] = [a.n.toString(), a.d.toString()];
    if (/^10*$/.test(n) && /^10*$/.test(d)) return num(BigInt(n.length - d.length));
  }
  return divide(ln(a), real(lnFixed(10n * ONE)));
}
export const exp = (a: Num): Num => real(expFixed(fixed(a)));

export function power(a: Num, b: Num): Num {
  if (b.d === 1n && (a.exact || abs(b.n) < 1000n)) {
    if (a.n === 0n && b.n < 0n) throw new CalcError('zero');
    if (a.n === 0n && b.n === 0n) return num(1n);
    const size = abs(a.n) > a.d ? abs(a.n) : a.d;
    if (size > 1n && abs(b.n) * BigInt(size.toString(2).length - 1) > 29_000n) throw new CalcError('large');
    if (size === 1n) return num(a.n < 0n && b.n % 2n ? -1n : a.n * a.n);
    const e = abs(b.n);
    const raised = num(a.n ** e, a.d ** e, a.exact);
    return tidy(b.n < 0n ? divide(num(1n), raised) : raised);
  }
  if (a.n === 0n) {
    if (b.n < 0n) throw new CalcError('zero');
    return num(0n);
  }
  if (a.n < 0n) {
    // The cube root of −8 is real; the square root is not.
    if (!b.exact || b.d % 2n === 0n) throw new CalcError('real');
    const positive = power(negate(a), b);
    return b.n % 2n ? negate(positive) : positive;
  }
  if (b.exact && b.d === 2n && abs(b.n) < 200n) return power(sqrt(a), num(b.n));
  return exp(multiply(b, ln(a)));
}

export function factorial(a: Num): Num {
  if (a.d !== 1n || a.n < 0n) throw new CalcError('real');
  if (a.n > 2500n) throw new CalcError('large');
  let product = 1n;
  for (let i = 2n; i <= a.n; i++) product *= i;
  return num(product, 1n, a.exact);
}

export const percent = (a: Num): Num => num(a.n, a.d * 100n, a.exact);
export const isZero = (a: Num): boolean => a.n === 0n;

/* ------------------------------------------------------ digits ---------------------------------------------------- */

const MINUS = '−';

/** Whether `places` decimals say all there is. */
const terminates = (a: Num, places: number): boolean =>
  a.exact && (abs(a.n) * 10n ** BigInt(places)) % a.d === 0n;

/** The number in at most `room` digits; more exact than fits is cut off, not rounded up to something it is not. */
export function format(a: Num, room = 12): string {
  if (a.n === 0n) return '0';
  const sign = a.n < 0n ? MINUS : '';
  const n = abs(a.n);
  const whole = (n / a.d).toString();
  if (n >= a.d ? whole.length > room : n * 10n ** BigInt(Math.max(4, room - 6)) < a.d)
    return sign + scientific(n, a, room);
  const places = Math.max(0, room - (whole === '0' ? 1 : whole.length));
  let digits = 0;
  while (digits < places && !terminates(a, digits)) digits++;
  const scaled = (n * 10n ** BigInt(digits)) / a.d;
  const text = scaled.toString().padStart(digits + 1, '0');
  if (!digits) return sign + text;
  const part = terminates(a, digits) ? text.slice(-digits).replace(/0+$/, '') : text.slice(-digits);
  return `${sign}${text.slice(0, -digits)}${part && `.${part}`}`;
}

function scientific(n: bigint, a: Num, room: number): string {
  let power = n.toString().length - a.d.toString().length;
  const shifted = (p: number): [bigint, bigint] =>
    p < 0 ? [n * 10n ** BigInt(-p), a.d] : [n, a.d * 10n ** BigInt(p)];
  if (shifted(power)[0] < shifted(power)[1]) power--;
  const keep = Math.max(1, room - 3 - String(Math.abs(power)).length);
  const [top, below] = shifted(power);
  const digits = ((top * 10n ** BigInt(keep)) / below).toString();
  const part = digits.slice(1).replace(/0+$/, '');
  return `${digits[0]}${part && `.${part}`}E${power < 0 ? MINUS : ''}${Math.abs(power)}`;
}

/** Whether there is more to see than `format(a, room)` shows. */
export const hasMore = (a: Num, room: number): boolean => {
  const whole = (abs(a.n) / a.d).toString();
  return whole.length > room || !terminates(a, Math.max(0, room - whole.length));
};
