import type { Ms } from '@/contracts/common';

/* What is wrong with the dates in a paper: the first thing anybody checks who does not believe it. Laws of the calendar. */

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
const DAY_NAME = 'sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat';
const WEEKDAY = `(?:(${DAY_NAME})(?:day|sday|nesday|rsday|urday)?\\.?,?\\s+(?:the\\s+)?)?`;
const MONTH = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';
const FORMS: { re: RegExp; order: 'mdy' | 'dmy' | 'ymd' }[] = [
  {
    re: new RegExp(`\\b${WEEKDAY}${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi'),
    order: 'mdy'
  },
  {
    re: new RegExp(`\\b${WEEKDAY}(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+${MONTH},?\\s+(\\d{4})\\b`, 'gi'),
    order: 'dmy'
  },
  { re: new RegExp(`\\b${WEEKDAY}(\\d{4})-(\\d{2})-(\\d{2})(?=$|[^\\d-])`, 'gi'), order: 'ymd' }
];

/** What stands right before the date by which something was written. */
const STAMPED = /(?:^|\n)[ \t]*(?:\[|(?:date|sent|time|on)\s*:?\s*)?$/i;

const monthOf = (word: string): number =>
  MONTHS.findIndex((name) => name.toLowerCase().startsWith(word.slice(0, 3).toLowerCase()));

/** At most three things somebody finds who looks at the dates, as sentences. */
export function oddDates(text: string, now: Ms): string[] {
  const found = new Set<string>();
  for (const { re, order } of FORMS)
    for (const match of text.matchAll(re)) {
      const [, weekday, a, b, c] = match;
      const [year, month, day] =
        order === 'mdy'
          ? [Number(c), monthOf(a), Number(b)]
          : order === 'dmy'
            ? [Number(c), monthOf(b), Number(a)]
            : [Number(a), Number(b) - 1, Number(c)];
      if (year < 1900 || year > 2200) continue;
      const date = new Date(Date.UTC(year, month, day));
      const said = match[0].trim().replace(/[.,]$/, '');
      if (month < 0 || month > 11 || date.getUTCMonth() !== month || date.getUTCDate() !== day) {
        found.add(`"${said}" is a day that does not exist.`);
        continue;
      }
      const real = DAYS[date.getUTCDay()];
      if (weekday && !real.toLowerCase().startsWith(weekday.slice(0, 3).toLowerCase()))
        found.add(`"${said}": that day was a ${real}.`);
      // A contract may run until next year. What a log or a mail tells of has happened.
      else if (date.getTime() > now + 36 * 3_600_000 && STAMPED.test(text.slice(0, match.index)))
        found.add(`"${said}" has not come yet.`);
    }
  // A machine writes its lines in the order in which things happen.
  const stamps = [...text.matchAll(/^\s*\[?(\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d)?)/gm)].map(([, at]) =>
    at.replace(' ', 'T')
  );
  const back = stamps.findIndex((at, i) => i > 0 && at < stamps[i - 1]);
  if (back > 0)
    found.add(
      `The line of ${stamps[back]} stands after the one of ${stamps[back - 1]}: time runs backwards in it.`
    );
  return [...found].slice(0, 3);
}

const MONTH_WORD =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\b\\.?';
const AGO = /\b(\d{1,2}|an?|one|two|three|four|five|six|a few|several) (day|week|month|year)s? ago\b/i;
const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/** 'November', 'Nov 3', 'last year', 'two months ago' as year, month and day: the last one there was. */
function inWords(text: string, now: Ms): (string | undefined)[] {
  const today = new Date(now);
  const year = today.getUTCFullYear();
  const [, count, unit] = AGO.exec(text) ?? [];
  if (unit) {
    const n = Number(count) || COUNTS[count.toLowerCase()] || 3;
    const then = new Date(now);
    if (/day|week/i.test(unit)) then.setUTCDate(then.getUTCDate() - n * (/week/i.test(unit) ? 7 : 1));
    else {
      // 'A month ago' on the 31st is still last month.
      then.setUTCDate(1);
      then.setUTCMonth(then.getUTCMonth() - n * (/year/i.test(unit) ? 12 : 1));
    }
    const parts = then.toISOString().slice(0, 10).split('-');
    return parts.slice(0, /year/i.test(unit) ? 1 : /month/i.test(unit) ? 2 : 3);
  }
  if (/\blast year\b/i.test(text)) return [String(year - 1)];
  if (/\blast month\b/i.test(text)) return inWords('a month ago', now);
  if (/\byesterday\b/i.test(text)) return inWords('1 day ago', now);
  const [, name] = new RegExp(`\\b${MONTH_WORD}`, 'i').exec(text) ?? [];
  const saidYear = /\b(?:19|20)\d\d\b/.exec(text)?.[0];
  // 'May' is also a word: it is one only when nothing else is there.
  if (!name || (/^may$/i.test(name) && !/^\W*(?:since|from|in|early|late|mid)?\W*may\b/i.test(text)))
    return [saidYear];
  const month = monthOf(name);
  const day = new RegExp(
    `${MONTH_WORD}\\s+(\\d{1,2})(?!\\d)|(?<!\\d)(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+${MONTH_WORD}`,
    'i'
  ).exec(text);
  const dayOf = day?.[2] ?? day?.[3];
  const last =
    month > today.getUTCMonth() || (month === today.getUTCMonth() && Number(dayOf) > today.getUTCDate());
  return [saidYear ?? String(last ? year - 1 : year), String(month + 1), dayOf];
}

/** '2026-10-14', '2026-10', '2026', 'November' or 'two weeks ago' as a moment, and the way one says it. */
export function readSince(text: string, now: Ms): { at: Ms; text: string } | null {
  const numbers = /^\s*(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?(?![\d-])/.exec(text);
  const [y, m, d] = numbers ? numbers.slice(1) : inWords(text, now);
  if (!y) return null;
  const year = Number(y);
  const month = m ? Math.min(12, Math.max(1, Number(m))) - 1 : 0;
  const day = d ? Math.min(31, Math.max(1, Number(d))) : 1;
  const at = Date.UTC(year, month, day, 14);
  if (!Number.isFinite(at)) return null;
  return {
    at: Math.min(at, now),
    text: d ? `${MONTHS[month]} ${day}, ${year}` : m ? `${MONTHS[month]} ${year}` : String(year)
  };
}
