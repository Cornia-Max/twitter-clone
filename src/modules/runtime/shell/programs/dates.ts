/** `date -d` and `touch -d`: what GNU date understands, read word by word in any order. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const ORDINALS: Record<string, number> = {
  last: -1,
  this: 0,
  next: 1,
  first: 1,
  third: 3,
  fourth: 4,
  fifth: 5
};
const ZONES: Record<string, number> = {
  utc: 0,
  gmt: 0,
  z: 0,
  est: -300,
  edt: -240,
  cst: -360,
  cdt: -300,
  mst: -420,
  mdt: -360,
  pst: -480,
  pdt: -420,
  cet: 60,
  cest: 120,
  bst: 60,
  ist: 330,
  jst: 540
};
/** Milliseconds; months are counted on the calendar. */
const UNITS: Record<string, number> = {
  sec: 1e3,
  second: 1e3,
  min: 6e4,
  minute: 6e4,
  hour: 36e5,
  day: 864e5,
  week: 7 * 864e5,
  fortnight: 14 * 864e5
};

const nameIn = (list: string[], word: string): number =>
  word.length < 3 ? -1 : list.findIndex((name) => word.startsWith(name));

/** Milliseconds since 1970, or null for what is no date. `offset`: minutes the clock on the wall is ahead of UTC. */
export function parseDate(text: string, now: number, offset = 0): number | null {
  let rest = text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .trim();
  const stamp = /^@([-+]?\d+(?:\.\d+)?)$/.exec(rest);
  if (stamp) return Number(stamp[1]) * 1000;

  const here = new Date(now + offset * 60_000);
  let [year, month, day] = [here.getUTCFullYear(), here.getUTCMonth(), here.getUTCDate()];
  let time: number | null = null;
  let zone = offset;
  let hasDate = false;
  let weekday: { day: number; ordinal: number } | null = null;
  let [months, ms] = [0, 0];
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const found = pattern.exec(rest);
    if (found) rest = rest.slice(found[0].length).replace(/^[\s,]+/, '');
    return found;
  };
  const setDate = (y: string | number, m: number, d: string | number): boolean => {
    if (hasDate) return false;
    hasDate = true;
    year = Number(y);
    if (typeof y === 'string' && y.length <= 2) year += year < 69 ? 2000 : 1900;
    [month, day] = [m, Number(d)];
    return m >= 0 && m < 12 && day >= 1 && day <= new Date(Date.UTC(year, m + 1, 0)).getUTCDate();
  };
  /** A zone stands right behind the time, also as a number: '10:00 +2'. */
  const readZone = (): boolean => {
    const number = take(/^([-+])\s*(\d{1,2})(?::?(\d\d))?(?![\d:.])/);
    if (number) {
      const minutes = Number(number[2]) * 60 + Number(number[3] ?? 0);
      if (minutes > 24 * 60) return false;
      zone = number[1] === '-' ? -minutes : minutes;
    }
    return true;
  };

  while (rest) {
    let found: RegExpExecArray | null;
    if ((found = take(/^(\d{4,})-(\d{1,2})-(\d{1,2})(?:t(?=\d)|(?!\d))/))) {
      if (!setDate(Number(found[1]), Number(found[2]) - 1, found[3])) return null;
    } else if ((found = take(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?!\d)/))) {
      if (!setDate(found[1], Number(found[2]) - 1, found[3])) return null;
    } else if ((found = take(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d\d))?(?!\d)/))) {
      if (!setDate(found[3] ?? year, Number(found[1]) - 1, found[2])) return null;
    } else if (
      (found = take(/^(\d{1,2}):(\d\d)(?::(\d\d)(?:[.,](\d+))?)?\s*([ap]\.?m\.?(?![a-z]))?/)) ||
      (found = take(/^(\d{1,2})()()()\s*([ap]\.?m\.?(?![a-z]))/))
    ) {
      if (time !== null) return null;
      let hour = Number(found[1]);
      const [minute, second] = [Number(found[2] || 0), Number(found[3] || 0)];
      if (found[5]) {
        if (hour < 1 || hour > 12) return null;
        hour = (hour % 12) + (found[5][0] === 'p' ? 12 : 0);
      }
      if (hour > 23 || minute > 59 || second > 60) return null;
      time = ((hour * 60 + minute) * 60 + second) * 1000 + Math.floor(Number(`0.${found[4] || 0}`) * 1000);
      if (!found[5] && !readZone()) return null;
    } else if ((found = take(/^(\d{1,2})[\s-]*([a-z]{3,})\.?(?:[\s-]*(\d{4})(?![\d:]))?/))) {
      const at = nameIn(MONTHS, found[2]);
      if (at < 0) {
        // '3 days ago' looks the same up to here.
        if (!amount(`+${found[0]} `)) return null;
      } else if (!setDate(found[3] ?? year, at, found[1])) return null;
    } else if ((found = /^[a-z]+/.exec(rest)) && nameIn(MONTHS, found[0]) >= 0 && !(found[0] in UNITS)) {
      const at = nameIn(MONTHS, found[0]);
      found = take(/^[a-z]+\.?[\s-]*(\d{1,2})(?![\d:])(?:st|nd|rd|th)?(?:[\s,-]+(\d{4})(?![\d:]))?/);
      if (!found || !setDate(found[2] ?? year, at, found[1])) return null;
    } else if ((found = take(/^(\d{4})(\d\d)(\d\d)(?:t?(\d\d)(\d\d)(\d\d)?)?(?!\d)/))) {
      if (!setDate(Number(found[1]), Number(found[2]) - 1, found[3])) return null;
      if (found[4]) time = ((Number(found[4]) * 60 + Number(found[5])) * 60 + Number(found[6] ?? 0)) * 1000;
    } else if (hasDate && (found = take(/^(\d{4})(?!\d)/))) {
      // 'Mon Jan  1 10:00:00 UTC 2024'
      year = Number(found[1]);
    } else if ((found = take(/^(now|today|yesterday|tomorrow)(?![a-z])/))) {
      if (found[1] === 'yesterday') ms -= 864e5;
      else if (found[1] === 'tomorrow') ms += 864e5;
    } else if (time !== null && (found = /^[a-z]+/.exec(rest)) && found[0] in ZONES) {
      zone = ZONES[found[0]];
      take(/^[a-z]+/);
      const more = zone === 0 && take(/^([-+])(\d{1,2})(?::?(\d\d))?/);
      if (more) zone = Number(`${more[1]}1`) * (Number(more[2]) * 60 + Number(more[3] ?? 0));
    } else if (
      (found = take(/^(?:([-+]?\s*\d+|last|this|next|first|third|fourth|fifth)\s+)?([a-z]+)\.?(?![a-z])/)) &&
      dayOfWeek(found)
    ) {
      // done
    } else if (found) {
      rest = `${found[0]} ${rest}`.trim();
      if (!relative()) return null;
    } else if (!relative()) return null;
  }

  /** [next] monday, third friday */
  function dayOfWeek(found: RegExpExecArray): boolean {
    const at = nameIn(DAYS, found[2]);
    if (
      at < 0 ||
      weekday ||
      !/^(sun|mon|tue|tues|wed|wednes|thu|thur|thurs|fri|sat|satur)(day)?$/.test(found[2])
    )
      return false;
    const word = found[1]?.replace(/\s/g, '');
    const ordinal = word === undefined ? 0 : /\d/.test(word) ? Number(word) : (ORDINALS[word] ?? -2);
    if (ordinal < -1) return false;
    weekday = { day: at, ordinal };
    return true;
  }
  /** One '+2 days', '3 weeks ago', 'next month' or 'hour' at the start of the rest. */
  function relative(): boolean {
    return amount(rest) !== false;
  }
  function amount(from: string): boolean {
    const found = /^([-+]?\s*\d+|last|this|next)?\s*([a-z]+)\.?((?:\s+|$)ago(?![a-z]))?[\s,]*/.exec(from);
    if (!found) return false;
    const word = found[1]?.replace(/\s/g, '');
    const count =
      (word === undefined || word === 'next'
        ? 1
        : word === 'last'
          ? -1
          : word === 'this'
            ? 0
            : Number(word)) * (found[3] ? -1 : 1);
    const unit = found[2].replace(/s$/, '');
    if (unit === 'month') months += count;
    else if (unit === 'year') months += 12 * count;
    else if (unit in UNITS) ms += count * UNITS[unit];
    else return false;
    if (from === rest) rest = rest.slice(found[0].length);
    else {
      const ago = /^ago(?![a-z])[\s,]*/.exec(rest);
      if (ago) {
        if (unit === 'month') months -= 2 * count;
        else if (unit === 'year') months -= 24 * count;
        else ms -= 2 * count * UNITS[unit];
        rest = rest.slice(ago[0].length);
      }
    }
    return true;
  }

  const ofDay = time ?? (hasDate || weekday ? 0 : ((now + offset * 60_000) % 864e5) + (now < 0 ? 864e5 : 0));
  // With a date the name of the day is only decoration.
  const wanted = (hasDate ? null : weekday) as { day: number; ordinal: number } | null;
  if (wanted) {
    const today = new Date(Date.UTC(year, month, day)).getUTCDay();
    const { ordinal } = wanted;
    day += ((wanted.day - today + 7) % 7) + 7 * (ordinal - (ordinal > 0 && today !== wanted.day ? 1 : 0));
  }
  const at = Date.UTC(year, month + months, day) + ofDay + ms - zone * 60_000;
  return Number.isNaN(at) ? null : at;
}
