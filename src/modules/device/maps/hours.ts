/** Opening hours as OpenStreetMap writes them, 'Mo-Fr 08:00-18:00; Sa 09:00-14:00', as minutes of each day. Sunday is 0. */
export type Week = [from: number, to: number][][];

const DAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const FULL = 24 * 60;

function daysOf(words: string): number[] | null {
  const days: number[] = [];
  for (const part of words.split(',')) {
    // Public and school holidays have hours of their own; the week goes on without them.
    if (/^(PH|SH)$/.test(part)) continue;
    const [first, last = first] = part.split('-').map((day) => DAYS.indexOf(day));
    if (first < 0 || last < 0) return null;
    for (let day = first; ; day = (day + 1) % 7) {
      days.push(day);
      if (day === last) break;
    }
  }
  return days;
}

/** Null for what is written in a way that is not understood: no hours are better than wrong ones. */
export function parseHours(text: string): Week | null {
  const said = text.trim();
  if (said === '24/7') return DAYS.map(() => [[0, FULL]]);
  const week: Week = DAYS.map(() => []);
  let any = false;
  for (const raw of said.split(/;|,\s+(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/)) {
    const rule = raw
      .trim()
      .replace(/\s*,\s*/g, ',')
      .replace(/\s*-\s*/g, '-');
    if (!rule) continue;
    const [, words = '', times] =
      /^((?:(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)(?:-(?:Mo|Tu|We|Th|Fr|Sa|Su))?,?)+)?\s*(.+)$/.exec(rule) ?? [];
    if (!times) return null;
    const days = words ? daysOf(words.replace(/,$/, '')) : DAYS.map((_, day) => day);
    if (!days) return null;
    const ranges: [number, number][] = [];
    if (!/^(off|closed)$/.test(times))
      for (const range of times.split(',')) {
        const [, h1, m1, h2, m2] = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(range) ?? [];
        if (!h1) return null;
        const from = Number(h1) * 60 + Number(m1);
        const to = Number(h2) * 60 + Number(m2);
        ranges.push([from, to <= from ? to + FULL : to]);
      }
    for (const day of days) week[day] = ranges;
    any = true;
  }
  return any ? week : null;
}

const clockText = (minutes: number): string => {
  const at = minutes % FULL;
  const hour = Math.floor(at / 60);
  return `${hour % 12 || 12}${at % 60 ? `:${String(at % 60).padStart(2, '0')}` : ''} ${hour < 12 ? 'AM' : 'PM'}`;
};

/** 'Open' and 'Closes 11 PM', for a day of the week and the minutes since midnight there. */
export function openAt(week: Week, day: number, minute: number): { open: boolean; then: string } {
  for (const [from, to, shift] of [
    ...week[day].map(([a, b]) => [a, b, 0]),
    // What began yesterday may go on after midnight.
    ...week[(day + 6) % 7].map(([a, b]) => [a, b, FULL])
  ])
    if (minute + shift >= from && minute + shift < to)
      return { open: true, then: to - from >= FULL ? 'Open 24 hours' : `Closes ${clockText(to)}` };
  for (let ahead = 0; ahead < 8; ahead++) {
    const on = (day + ahead) % 7;
    const next = [...week[on]].sort(([a], [b]) => a - b).find(([from]) => ahead || from > minute);
    if (next)
      return {
        open: false,
        then: `Opens ${clockText(next[0])}${ahead ? ` ${DAY_NAMES[on].slice(0, 3)}` : ''}`
      };
  }
  return { open: false, then: '' };
}

/** The week as a list, beginning with today. */
export const weekLines = (week: Week, today: number): [day: string, hours: string][] =>
  DAY_NAMES.map((_, i) => {
    const day = (today + i) % 7;
    const ranges = week[day].map(([from, to]) =>
      to - from >= FULL ? 'Open 24 hours' : `${clockText(from)}–${clockText(to)}`
    );
    return [DAY_NAMES[day], ranges.join(', ') || 'Closed'];
  });
