import { clock } from '@/kernel/clock';
import { unescapeAnsi } from './parser';

const NAMED: Record<string, string> = {
  '\x07': '\\a',
  '\b': '\\b',
  '\t': '\\t',
  '\n': '\\n',
  '\v': '\\v',
  '\f': '\\f',
  '\r': '\\r',
  '\x1b': '\\E',
  '\\': '\\\\',
  "'": "\\'"
};
const controlEscape = (ch: string): string =>
  NAMED[ch] ?? `\\${ch.charCodeAt(0).toString(8).padStart(3, '0')}`;

/** printf(1). `warn` reports bad numbers. */
export function formatPrintf(
  format: string,
  args: string[],
  warn: (message: string) => void = () => undefined
): string {
  let out = '';
  let at = 0;
  const specs = /%(?:%|([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+))?([sdiouxXfFeEgGcbq]|\([^)]*\)T))/g;
  const text = unescapeFormat(format);
  const uses = [...text.matchAll(specs)].some((m) => m[4]);
  const next = (): string | undefined => args[at++];
  const number = (value: string | undefined): number => {
    if (!value) return 0;
    if (/^['"]/.test(value)) return value.codePointAt(1) ?? 0;
    const parsed = /^[+-]?0[0-7]+$/.test(value) ? parseInt(value, 8) : Number(value);
    if (!Number.isNaN(parsed)) return parsed;
    warn(`${value}: invalid number`);
    return parseFloat(value) || 0;
  };
  do {
    let stop = false;
    out += text.replace(specs, (all, flags: string, width: string, precision: string, type: string) => {
      if (stop) return '';
      if (!type) return '%';
      const w = width === '*' ? number(next()) : Number(width ?? 0);
      const digits =
        precision === '*' ? number(next()) : precision === undefined ? undefined : Number(precision);
      let body: string;
      if (type === 's') body = (next() ?? '').slice(0, digits);
      else if (type === 'b') {
        const raw = next() ?? '';
        const end = raw.indexOf('\\c');
        if (end >= 0) stop = true;
        body = unescapeAnsi(end >= 0 ? raw.slice(0, end) : raw);
      } else if (type === 'q') {
        const raw = next() ?? '';
        body = /^[\w@%+=:,./-]+$/.test(raw)
          ? raw
          : raw === ''
            ? "''"
            : /[\x00-\x1f\x7f]/.test(raw)
              ? `$'${raw.replace(/[\x00-\x1f\x7f\\']/g, controlEscape)}'`
              : raw.replace(/([^\w@%+=:,./-])/g, '\\$1');
      } else if (type === 'c') body = [...(next() ?? '')][0] ?? '';
      else if (type.endsWith('T')) {
        const at = number(next() ?? '-1');
        body = strftime(type.slice(1, -2) || '%H:%M:%S', new Date(at < 0 ? clock.now() : at * 1000));
      } else body = formatNumber(number(next()), type, digits, flags);
      if (flags.includes('-')) return body.padEnd(w);
      if (
        flags.includes('0') &&
        /[dioxXufFeEgG]/.test(type) &&
        (digits === undefined || /[fFeEgG]/.test(type))
      ) {
        const sign = /^[+-]/.exec(body)?.[0] ?? '';
        return sign + body.slice(sign.length).padStart(w - sign.length, '0');
      }
      return body.padStart(w);
    });
    if (stop) break;
  } while (uses && at < args.length);
  return out;
}

const unescapeFormat = (text: string): string => unescapeAnsi(text.replace(/\\c[\s\S]*$/, ''));

export function formatNumber(value: number, type: string, digits: number | undefined, flags = ''): string {
  let body: string;
  switch (type) {
    case 'd':
    case 'i':
    case 'u':
      body = Math.trunc(value).toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 0 });
      if (digits !== undefined) body = body.replace(/\d+/, (d) => d.padStart(digits, '0'));
      break;
    case 'o':
      body = Math.trunc(value).toString(8);
      break;
    case 'x':
    case 'X':
      body = (flags.includes('#') ? '0x' : '') + Math.trunc(value).toString(16);
      if (type === 'X') body = body.toUpperCase();
      break;
    case 'f':
    case 'F':
      body = value.toFixed(Math.min(100, digits ?? 6));
      break;
    case 'e':
    case 'E':
      body = value.toExponential(digits ?? 6).replace(/e([+-])(\d)$/, 'e$10$2');
      if (type === 'E') body = body.toUpperCase();
      break;
    default: {
      const p = digits === 0 ? 1 : (digits ?? 6);
      const exponent = value === 0 ? 0 : Math.floor(Math.log10(Math.abs(value)));
      if (exponent < -4 || exponent >= p)
        body = value
          .toExponential(p - 1)
          .replace(/\.?0+e/, 'e')
          .replace(/e([+-])(\d)$/, 'e$10$2');
      else body = String(Number(value.toPrecision(p)));
      if (type === 'G') body = body.toUpperCase();
    }
  }
  if (value >= 0 && flags.includes('+')) return `+${body}`;
  if (value >= 0 && flags.includes(' ')) return ` ${body}`;
  return body;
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
