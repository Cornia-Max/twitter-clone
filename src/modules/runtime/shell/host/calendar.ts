import type { Ms } from '@/contracts/common';

type Field = number[] | null;
interface CalendarSpec {
  days: Field;
  years: Field;
  months: Field;
  dates: Field;
  hours: Field;
  minutes: Field;
  seconds: Field;
}

const NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SHORT: Record<string, string> = {
  minutely: '*-*-* *:*:00',
  hourly: '*-*-* *:00:00',
  daily: '*-*-* 00:00:00',
  weekly: 'Mon *-*-* 00:00:00',
  monthly: '*-*-01 00:00:00',
  quarterly: '*-01,04,07,10-01 00:00:00',
  semiannually: '*-01,07-01 00:00:00',
  yearly: '*-01-01 00:00:00',
  annually: '*-01-01 00:00:00'
};

const range = (from: number, to: number, step = 1): number[] => {
  const out: number[] = [];
  for (let n = from; n <= to; n += step) out.push(n);
  return out;
};
/** '*', '1,3', '0/15', '1..5'; undefined when it is not one. */
function field(text: string, low: number, high: number, separator: string): Field | undefined {
  if (text === '*') return null;
  const out: number[] = [];
  for (const part of text.split(',')) {
    const [span, step] = part.split('/');
    const [a, b] = span.split(separator);
    if (step !== undefined && !/^\d+$/.test(step)) return undefined;
    if (span === '*') out.push(...range(low, high, Number(step)));
    else if (!/^\d+$/.test(a) || (b !== undefined && !/^\d+$/.test(b))) return undefined;
    else
      out.push(...range(Number(a), b !== undefined ? Number(b) : step ? high : Number(a), Number(step ?? 1)));
  }
  return out.every((n) => n >= low && n <= high) ? out : undefined;
}

/** OnCalendar= of a timer. null when systemd would not understand it. */
export function parseCalendar(text: string): CalendarSpec | null {
  let words = (SHORT[text.trim().toLowerCase()] ?? text)
    .trim()
    .replace(/\s+UTC$/i, '')
    .split(/\s+/);
  let days: Field = null;
  if (/^[A-Za-z]/.test(words[0])) {
    days = [];
    for (const part of words[0].toLowerCase().split(',')) {
      const [a, b] = part.split(/\.\.|-/).map((d) => NAMES.findIndex((n) => n && d.startsWith(n)));
      if (a < 0 || b === -1) return null;
      for (let d = a; ; d = (d + 1) % 7) {
        days.push(d);
        if (d === (b ?? a)) break;
      }
    }
    words = words.slice(1);
  }
  let [date, time] =
    words.length > 1
      ? words
      : words[0]?.includes(':')
        ? ['*-*-*', words[0]]
        : [words[0] ?? '*-*-*', '00:00:00'];
  if (words.length > 2) return null;
  if (date.split('-').length === 2) date = `*-${date}`;
  if (time.split(':').length === 2) time += ':00';
  const [y, m, d] = date.split('-');
  const [h, min, s] = time.split(':');
  const fields = [
    field(y ?? '', 1970, 2200, '..'),
    field(m ?? '', 1, 12, '..'),
    field(d ?? '', 1, 31, '..'),
    field(h ?? '', 0, 23, '..'),
    field(min ?? '', 0, 59, '..'),
    field(s ?? '', 0, 59, '..')
  ];
  if (fields.includes(undefined)) return null;
  const [years, months, dates, hours, minutes, seconds] = fields as Field[];
  return { days, years, months, dates, hours, minutes, seconds };
}

/** The first moment after `from` that fits, in UTC as servers run. */
export function nextElapse(spec: CalendarSpec, from: Ms): Ms | null {
  const has = (list: Field, n: number): boolean => !list || list.includes(n);
  const start = new Date(from);
  for (let i = 0; i < 366 * 5; i++) {
    const day = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i);
    const at = new Date(day);
    if (
      !has(spec.years, at.getUTCFullYear()) ||
      !has(spec.months, at.getUTCMonth() + 1) ||
      !has(spec.dates, at.getUTCDate()) ||
      !has(spec.days, at.getUTCDay())
    )
      continue;
    for (const h of spec.hours ?? range(0, 23)) {
      if (day + (h + 1) * 3_600_000 <= from) continue;
      for (const m of spec.minutes ?? range(0, 59))
        for (const s of spec.seconds ?? range(0, 59)) {
          const moment = day + ((h * 60 + m) * 60 + s) * 1000;
          if (moment > from) return moment;
        }
    }
  }
  return null;
}

const MONTHS = ['', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const CRON_SHORT: Record<string, string> = {
  '@hourly': '0 * * * *',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@weekly': '0 0 * * 0',
  '@monthly': '0 0 1 * *',
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *'
};

export interface CronLine {
  /** null: at every start of the machine. */
  when: { minutes: Field; hours: Field; dates: Field; months: Field; days: Field } | null;
  user: string;
  command: string;
  env: Record<string, string>;
}

/** Lines of a crontab. `system` ones name the user. Throws with the text crontab prints: 'bad minute'. */
export function parseCrontab(text: string, user: string, system = false): CronLine[] {
  const out: CronLine[] = [];
  const env: Record<string, string> = {};
  text.split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const set = /^([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line);
    if (set) {
      env[set[1]] = set[2].replace(/^(["'])(.*)\1$/, '$2');
      return;
    }
    const bad = (what: string): never => {
      throw new Error(`${i + 1}: bad ${what}`);
    };
    const named = /^(@\w+)\s+([\s\S]*)$/.exec(line);
    const full = named && CRON_SHORT[named[1]] ? `${CRON_SHORT[named[1]]} ${named[2]}` : line;
    let when: CronLine['when'] = null;
    let rest = named?.[2] ?? '';
    if (!named || CRON_SHORT[named[1]]) {
      const words = /^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+([\s\S]+)$/.exec(full);
      if (!words) return bad('minute');
      const number = (list: string[]) => (t: string) =>
        t.toLowerCase().replace(/[a-z]{3}/g, (n) => String(Math.max(0, list.indexOf(n))));
      const get = (text: string, low: number, high: number, what: string): Field =>
        field(text, low, high, '-') ?? (text === '*' ? null : bad(what));
      when = {
        minutes: get(words[1], 0, 59, 'minute'),
        hours: get(words[2], 0, 23, 'hour'),
        dates: get(words[3], 1, 31, 'day-of-month'),
        months: get(number(MONTHS)(words[4]), 1, 12, 'month'),
        days: get(number(NAMES)(words[5]), 0, 7, 'day-of-week')
      };
      rest = words[6];
    } else if (named[1] !== '@reboot') bad('time specifier');
    const as = system ? /^(\S+)\s+([\s\S]+)$/.exec(rest) : null;
    out.push({ when, user: as?.[1] ?? user, command: as?.[2] ?? rest, env: { ...env } });
  });
  return out;
}

export function cronMatches({ when }: CronLine, at: Ms): boolean {
  if (!when) return false;
  const date = new Date(at);
  const has = (list: Field, n: number): boolean => !list || list.includes(n);
  const byDate = has(when.dates, date.getUTCDate());
  const byDay = has(when.days, date.getUTCDay()) || (date.getUTCDay() === 0 && !!when.days?.includes(7));
  return (
    has(when.minutes, date.getUTCMinutes()) &&
    has(when.hours, date.getUTCHours()) &&
    has(when.months, date.getUTCMonth() + 1) &&
    // With both given, either one is enough.
    (when.dates && when.days ? byDate || byDay : byDate && byDay)
  );
}
