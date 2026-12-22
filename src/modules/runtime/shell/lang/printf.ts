import { clock } from '@/kernel/clock';
import { toBytes } from '../host/streams';
import { backslashQuote, fromBytes, unescape } from './escapes';

const isAscii = (text: string): boolean => !/[^\x00-\x7f]/.test(text);
/** Widths and precisions of %s count bytes, as in the C library. */
const byteLength = (text: string): number => (isAscii(text) ? text.length : toBytes(text).length);
const cutBytes = (text: string, count: number): string =>
  isAscii(text) ? text.slice(0, count) : fromBytes([...toBytes(text).slice(0, count)]);

export interface Printed {
  text: string;
  /** Set when the format or an argument was wrong. */
  failed: boolean;
}
/** The printf builtin. `warn` gets what goes to stderr. */
export function printf(format: string, args: string[], warn: (message: string) => void): Printed {
  let out = '';
  let at = 0;
  let failed = false;
  const problem = (message: string): void => {
    failed = true;
    warn(message);
  };
  const next = (): string | undefined => args[at++];
  const whole = (value: string | undefined): bigint => {
    if (!value) return 0n;
    if (/^['"]/.test(value)) return BigInt(value.codePointAt(1) ?? 0);
    const [, blank, sign, digits] = /^(\s*)([+-]?)(0[xX][\da-fA-F]+|0[0-7]*|[1-9]\d*|)/.exec(
      value
    ) as RegExpExecArray;
    if (blank.length + sign.length + digits.length < value.length || !digits)
      problem(
        `${value}: invalid ${/^\s*[+-]?0\d/.test(value) && !/^\s*[+-]?0[0-7]*$/.test(value) ? 'octal ' : ''}number`
      );
    let n = !digits ? 0n : /^0[0-7]/.test(digits) ? BigInt(`0o${digits.slice(1)}`) : BigInt(digits);
    if (sign === '-') n = -n;
    const [low, high] = [-(1n << 63n), (1n << 63n) - 1n];
    if (n < low || n > high) {
      problem(`warning: ${value}: Numerical result out of range`);
      failed = false;
      return n < low ? low : high;
    }
    return n;
  };
  const real = (value: string | undefined): Real => {
    if (!value) return { n: 0n, d: 1n, negative: false };
    if (/^['"]/.test(value)) return realOf(value.codePointAt(1) ?? 0);
    const found = /^\s*([+-]?)(0[xX][\da-fA-F]+|(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?)/.exec(value);
    if (/^\s*[+-]?(inf(inity)?|nan)$/i.test(value))
      return {
        n: 0n,
        d: 1n,
        negative: value.trim().startsWith('-'),
        word: /nan/i.test(value) ? 'nan' : 'inf'
      };
    if (!found || found[0].length < value.length || !found[2] || !/\d/.test(found[2]))
      problem(`${value}: invalid number`);
    if (!found || !/\d/.test(found[2])) return { n: 0n, d: 1n, negative: false };
    if (/^0[xX]/.test(found[2])) return { n: BigInt(found[2]), d: 1n, negative: found[1] === '-' };
    const [, sign, , before = '', after = '', power = '0'] = found;
    const e = Math.max(-5000, Math.min(5000, Number(power) - after.length));
    const n = BigInt(before + after || '0');
    return longDouble({
      n: e > 0 ? n * 10n ** BigInt(e) : n,
      d: e < 0 ? 10n ** BigInt(-e) : 1n,
      negative: sign === '-'
    });
  };
  do {
    const before = at;
    let i = 0;
    while (i < format.length) {
      const percent = format.indexOf('%', i);
      const slash = format.indexOf('\\', i);
      const stop = Math.min(percent < 0 ? format.length : percent, slash < 0 ? format.length : slash);
      out += format.slice(i, stop);
      i = stop;
      if (i >= format.length) break;
      if (format[i] === '\\') {
        // One escape at a time: \045 is a percent sign, not the start of a directive.
        const end = percent < 0 ? format.length : percent;
        const { text, stop: ends } = unescape(format.slice(i, end), 'format');
        out += text;
        if (ends) return { text: out, failed };
        i = end;
        continue;
      }
      const spec = /^%([-+ 0#']*)(\*|\d+)?(?:\.(\*|-?\d*))?([hlLjzt]*)(\([^)]*\)T|[\s\S])?/.exec(
        format.slice(i)
      ) as RegExpExecArray;
      let [, flags] = spec;
      const [all, , width, precision, , type] = spec;
      if (type === '%' && all === '%%') {
        out += '%';
        i += 2;
        continue;
      }
      let w = width === '*' ? Number(whole(next())) : Number(width ?? 0);
      if (w < 0) {
        flags += '-';
        w = -w;
      }
      let digits =
        precision === '*'
          ? Number(whole(next()))
          : precision === undefined
            ? undefined
            : Number(precision || 0);
      if (digits !== undefined && digits < 0) digits = undefined;
      if (type === undefined) {
        problem(`\`${format[format.length - 1]}': missing format character`);
        return { text: out, failed };
      }
      i += all.length;
      let body: string;
      let numeric = false;
      if (type === 's') body = next() ?? '';
      else if (type === 'c') {
        body = next() ?? '';
        body = body && cutBytes(body, 1);
      } else if (type === 'b') {
        const { text, stop: ends } = unescape(next() ?? '', 'b');
        body = digits === undefined ? text : cutBytes(text, digits);
        if (ends) return { text: out + body, failed };
      } else if (type === 'q' || type === 'Q') {
        let raw = next() ?? '';
        if (type === 'Q' && digits !== undefined) raw = cutBytes(raw, digits);
        body = backslashQuote(raw);
      } else if (type.length > 1) {
        const given = next();
        const seconds = given === undefined ? -1 : Number(whole(given));
        const when = seconds === -1 ? clock.now() : seconds === -2 ? started : seconds * 1000;
        body = strftime(type.slice(1, -2) || '%H:%M:%S', new Date(when));
      } else if (/[diouxX]/.test(type)) {
        numeric = digits === undefined;
        body = formatInteger(whole(next()), type, digits, flags);
      } else if (/[eEfFgGaA]/.test(type)) {
        numeric = true;
        body = formatReal(real(next()), type, digits, flags);
      } else if (type === 'n') {
        next();
        continue;
      } else {
        problem(`\`${type}': invalid format character`);
        return { text: out, failed };
      }
      if (digits !== undefined && /[sq]/.test(type)) body = cutBytes(body, digits);
      const missing = w - byteLength(body);
      if (missing > 0) {
        if (flags.includes('-')) body += ' '.repeat(missing);
        else if (flags.includes('0') && numeric && !/inf|nan/i.test(body)) {
          const sign = /^([+ -]?(0[xX])?)/.exec(body)?.[0] ?? '';
          body = sign + '0'.repeat(missing) + body.slice(sign.length);
        } else body = ' '.repeat(missing) + body;
      }
      out += body;
    }
    if (at === before) break;
  } while (at < args.length);
  return { text: out, failed };
}
const started = clock.now();

/** The same for programs that print on their own (awk, find): only the text. */
export const formatPrintf = (
  format: string,
  args: string[],
  warn: (message: string) => void = () => undefined
): string => printf(format, args, warn).text;

function formatInteger(value: bigint, type: string, digits: number | undefined, flags: string): string {
  const signed = type === 'd' || type === 'i';
  const negative = signed && value < 0n;
  const size = signed ? (negative ? -value : value) : BigInt.asUintN(64, value);
  const base = type === 'o' ? 8 : /x/i.test(type) ? 16 : 10;
  let body = size.toString(base);
  if (digits !== undefined) body = digits === 0 && size === 0n ? '' : body.padStart(digits, '0');
  if (flags.includes('#') && size !== 0n) {
    if (base === 16) body = `0x${body}`;
    if (base === 8 && !body.startsWith('0')) body = `0${body}`;
  }
  if (flags.includes("'") && base === 10) body = body.replace(/\B(?=(\d{3})+$)/g, ',');
  if (type === 'X') body = body.toUpperCase();
  if (negative) return `-${body}`;
  return signed && flags.includes('+') ? `+${body}` : signed && flags.includes(' ') ? ` ${body}` : body;
}

/** A number as a fraction, so that every digit that is printed is right. */
interface Real {
  n: bigint;
  d: bigint;
  negative: boolean;
  word?: string;
}
const realOf = (value: number): Real => {
  const negative = value < 0 || Object.is(value, -0);
  if (!Number.isFinite(value)) return { n: 0n, d: 1n, negative, word: Number.isNaN(value) ? 'nan' : 'inf' };
  let v = Math.abs(value);
  let down = 0;
  while (!Number.isInteger(v)) {
    v *= 2;
    down++;
  }
  return { n: BigInt(v), d: 1n << BigInt(down), negative };
};
const halfEven = (n: bigint, d: bigint): bigint => {
  const q = n / d;
  const twice = (n % d) * 2n;
  return twice > d || (twice === d && q & 1n) ? q + 1n : q;
};
/** Bash calculates with the 80 bit numbers of the processor: 64 binary digits. */
function longDouble(r: Real): Real {
  if (r.n === 0n || r.d === 1n) return r;
  let shift = 64 - (r.n.toString(2).length - r.d.toString(2).length);
  const scaled = (by: number): bigint =>
    by >= 0 ? halfEven(r.n << BigInt(by), r.d) : halfEven(r.n, r.d << BigInt(-by));
  let m = scaled(shift);
  while (m >= 1n << 64n) m = scaled(--shift);
  return shift >= 0 ? { ...r, n: m, d: 1n << BigInt(shift) } : { ...r, n: m << BigInt(-shift), d: 1n };
}
function fixed({ n, d }: Real, digits: number): string {
  const text = halfEven(n * 10n ** BigInt(digits), d)
    .toString()
    .padStart(digits + 1, '0');
  return digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text;
}
function scientific({ n, d }: Real, digits: number): [body: string, power: number] {
  if (n === 0n) return [`0${digits ? `.${'0'.repeat(digits)}` : ''}`, 0];
  let power = n.toString().length - d.toString().length;
  const at = (e: number): bigint => {
    const by = digits - e;
    return by >= 0 ? halfEven(n * 10n ** BigInt(by), d) : halfEven(n, d * 10n ** BigInt(-by));
  };
  if (power >= 0 ? n < d * 10n ** BigInt(power) : n * 10n ** BigInt(-power) < d) power--;
  let text = at(power).toString();
  if (text.length > digits + 1) text = at(++power).toString();
  return [digits ? `${text[0]}.${text.slice(1)}` : text, power];
}
const exponent = (power: number): string =>
  `e${power < 0 ? '-' : '+'}${String(Math.abs(power)).padStart(2, '0')}`;

function formatReal(value: Real, type: string, digits = 6, flags = ''): string {
  let body: string;
  if (value.word) body = value.word;
  else
    switch (type.toLowerCase()) {
      case 'f':
        body = fixed(value, digits);
        break;
      case 'e': {
        const [text, power] = scientific(value, digits);
        body = text + exponent(power);
        break;
      }
      default: {
        const p = digits || 1;
        const [text, power] = scientific(value, p - 1);
        const short = (t: string): string =>
          flags.includes('#') || !t.includes('.') ? t : t.replace(/\.?0+$/, '');
        body = power < -4 || power >= p ? short(text) + exponent(power) : short(fixed(value, p - 1 - power));
      }
    }
  if (type < 'a') body = body.toUpperCase();
  return value.negative
    ? `-${body}`
    : flags.includes('+')
      ? `+${body}`
      : flags.includes(' ')
        ? ` ${body}`
        : body;
}

export function formatNumber(value: number, type: string, digits: number | undefined, flags = ''): string {
  if (/[diuoxX]/.test(type)) {
    if (!Number.isFinite(value)) return formatReal(realOf(value), 'f', digits, flags);
    return formatInteger(BigInt(Math.trunc(value)), type === 'u' ? 'd' : type, digits, flags);
  }
  return formatReal(realOf(value), type, digits, flags);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

/** Servers run on UTC; the phone passes its own zone. */
export function strftime(
  format: string,
  date: Date,
  zone: { offsetMinutes: number; name: string } = { offsetMinutes: 0, name: 'UTC' }
): string {
  const d = new Date(date.getTime() + zone.offsetMinutes * 60_000);
  const two = (n: number, fill = '0'): string => String(n).padStart(2, fill);
  const hour = d.getUTCHours();
  const twelve = hour % 12 || 12;
  const start = Date.UTC(d.getUTCFullYear(), 0, 1);
  const dayOfYear =
    Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - start) / 864e5) + 1;
  const sign = zone.offsetMinutes < 0 ? '-' : '+';
  const offset = `${two(Math.floor(Math.abs(zone.offsetMinutes) / 60))}${two(Math.abs(zone.offsetMinutes) % 60)}`;
  const isoWeek = (): number => {
    const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
    t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
    return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  };
  const codes: Record<string, () => string> = {
    Y: () => String(d.getUTCFullYear()),
    C: () => two(Math.floor(d.getUTCFullYear() / 100)),
    y: () => two(d.getUTCFullYear() % 100),
    m: () => two(d.getUTCMonth() + 1),
    d: () => two(d.getUTCDate()),
    e: () => two(d.getUTCDate(), ' '),
    H: () => two(hour),
    k: () => two(hour, ' '),
    I: () => two(twelve),
    l: () => two(twelve, ' '),
    M: () => two(d.getUTCMinutes()),
    S: () => two(d.getUTCSeconds()),
    N: () =>
      String(date.getTime() % 1000).padStart(3, '0') +
      String(Math.floor(Math.random() * 1e6)).padStart(6, '0'),
    s: () => String(Math.floor(date.getTime() / 1000)),
    p: () => (hour < 12 ? 'AM' : 'PM'),
    P: () => (hour < 12 ? 'am' : 'pm'),
    a: () => DAYS[d.getUTCDay()].slice(0, 3),
    A: () => DAYS[d.getUTCDay()],
    b: () => MONTHS[d.getUTCMonth()].slice(0, 3),
    h: () => MONTHS[d.getUTCMonth()].slice(0, 3),
    B: () => MONTHS[d.getUTCMonth()],
    j: () => String(dayOfYear).padStart(3, '0'),
    u: () => String(d.getUTCDay() || 7),
    w: () => String(d.getUTCDay()),
    V: () => two(isoWeek()),
    z: () => sign + offset,
    Z: () => zone.name,
    n: () => '\n',
    t: () => '\t',
    '%': () => '%',
    F: () => strftime('%Y-%m-%d', date, zone),
    T: () => strftime('%H:%M:%S', date, zone),
    R: () => strftime('%H:%M', date, zone),
    D: () => strftime('%m/%d/%y', date, zone),
    x: () => strftime('%m/%d/%Y', date, zone),
    X: () => strftime('%I:%M:%S %p', date, zone),
    r: () => strftime('%I:%M:%S %p', date, zone),
    c: () => strftime('%a %d %b %Y %I:%M:%S %p %Z', date, zone)
  };
  return format
    .replace(/%:z/g, `${sign}${offset.slice(0, 2)}:${offset.slice(2)}`)
    .replace(/%([-_0^]?)(\d?)([A-Za-z%])/g, (all, flag: string, width: string, code: string) => {
      let value = codes[code]?.() ?? all;
      if (code === 'N' && width) value = value.slice(0, Number(width));
      if (flag === '-') value = value.replace(/^[0 ]+(?=\d)/, '');
      if (flag === '_') value = value.replace(/^0+(?=\d)/, (z) => ' '.repeat(z.length));
      return flag === '^' ? value.toUpperCase() : value;
    });
}
