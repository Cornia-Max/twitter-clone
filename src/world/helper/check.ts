import { clock, DAY } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { helper } from './state';
import type { Ms } from '@/contracts/common';

/*
 * A draft may only say what somebody said or what is so. Whatever number, date or weekday in it stands nowhere else turns
 * into a gap in brackets that the player has to fill.
 */

const SCALE: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9
};
const NUMBER =
  /(US\$|[$€£¥])?\s?(?<![\w.#/@-])(\d{1,3}(?:[,\u202f ]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?:\s?(k|mm?|bn?|thousand|million|billion)\b)?(?:\s?(%|percent\b|USD\b|dollars?\b|euros?\b))?(?![\w@/-]|\.\d)/gi;
const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE = new RegExp(
  `\\b(?:(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${MONTH}))\\b(?:,? \\d{4})?`,
  'gi'
);
const WEEKDAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi;
const SHORT_DAY = /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?\b/gi;
const CLOCK = /\b\d{1,2}(?::\d{2})?\s?(?:am|pm|a\.m\.|p\.m\.)(?![a-z])|\b\d{1,2}:\d{2}\b/gi;
const LINKS = /\b(?:https?:\/\/|www\.)\S+|\S+@\S+/gi;

/** 'a 109-minute outage', 'a 14-day trial' */
const JOINED = /(?<![\w.-])(\d{1,4})(-(?:minute|hour|day|week|month|year|percent|page|person|seat)s?\b)/gi;

/** Telephone and registration numbers: digits in groups. */
const GROUPS = /\+?\(?\d[\d().\- ]{5,}\d/g;
const digits = (text: string): string => text.replace(/\D/g, '');

interface Found {
  value: number;
  money: boolean;
  percent: boolean;
}
export function numbersIn(text: string): (Found & { at: number; text: string })[] {
  return [...text.matchAll(NUMBER)].map((m) => ({
    value: Number(m[2].replace(/[,\u202f ]/g, '')) * (SCALE[m[3]?.toLowerCase() ?? ''] ?? 1),
    money: !!m[1] || /usd|dollar|euro/i.test(m[4] ?? ''),
    percent: /%|percent/i.test(m[4] ?? ''),
    at: m.index,
    text: m[0]
  }));
}

/** The largest sum of money that is named. */
export const mostMoney = (text: string): number =>
  Math.max(0, ...numbersIn(text).flatMap(({ value, money }) => (money ? [value] : [])));

const near = (a: number, b: number): boolean => Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.006);
const dayKey = (month: string, day: string | number): string =>
  `${month.slice(0, 3).toLowerCase()}${Number(day)}`;

/* ---------------------------------------------------- days and times ------------------------------------------------ */

/** Numbers that can only be an hour: 'at 4', 'between 9 and 11', '2 o'clock'. What is counted comes after them. */
const HOURS =
  /\b(?:at|by|until|till|before|after|from|between|around|about|and|to|or)\s(\d{1,2})(?=\s*(?:$|[,.;!?)\n–-]|and\b|or\b|to\b|till\b|until\b|today\b|tomorrow\b|tonight\b|on\b|in the\b|sharp\b|works\b|is\b|if\b|for\b|(?:mon|tues?|wed|thu|fri|sat|sun)))|\b(\d{1,2})\s?o.?clock\b/gim;
/** Minutes of the day. Without am or pm it can be both. */
function minutesOf(text: string): number[] {
  const m = /(\d{1,2})(?::(\d{2}))?\s?(a|p)?/i.exec(text);
  if (!m || Number(m[1]) > 24 || Number(m[2] ?? 0) > 59) return [];
  const hour = Number(m[1]);
  const rest = Number(m[2] ?? 0);
  if (m[3]) return [((hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)) * 60 + rest];
  if (hour > 12 || !hour) return [(hour % 24) * 60 + rest];
  return [(hour % 12) * 60 + rest, ((hour % 12) + 12) * 60 + rest];
}
const timesIn = (text: string): number[] => [
  ...[...text.matchAll(CLOCK)].flatMap(([time]) => minutesOf(time)),
  ...[...text.matchAll(HOURS)].flatMap((m) => minutesOf(m[1] ?? m[2])),
  ...(/\bnoon\b/i.test(text) ? [12 * 60] : []),
  ...(/\bmidnight\b/i.test(text) ? [0] : [])
];

interface Days {
  dates: Set<string>;
  weekdays: Set<string>;
}
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Every date and weekday that is named, and what follows from them: the weekday of a date, the date of a weekday. */
function daysIn(text: string, now: Ms): Days {
  const dates = new Set<string>();
  const weekdays = new Set<string>();
  // Noon keeps a day the same day, whatever the clocks do.
  const today = Date.parse(
    `${inHomeTime(now, { year: 'numeric', month: 'short', day: 'numeric' })} 12:00 UTC`
  );
  const add = (at: Ms): void => {
    const day = new Date(at);
    dates.add(dayKey(MONTHS[day.getUTCMonth()], day.getUTCDate()));
    weekdays.add(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][day.getUTCDay()]);
  };
  for (const m of text.matchAll(DATE)) {
    const [month, day] = [m[1] ?? m[4], m[2] ?? m[3]];
    dates.add(dayKey(month, day));
    const year = Number(/\b20\d\d$/.exec(m[0])?.[0]) || new Date(today).getUTCFullYear();
    const index = MONTHS.indexOf(month.slice(0, 3).toLowerCase());
    // Without a year it is the one closest to now, rather ahead than behind.
    const at = [year - 1, year, year + 1]
      .map((y) => Date.UTC(y, index, Number(day), 12))
      .toSorted((a, b) => Math.abs(a - today - 120 * DAY) - Math.abs(b - today - 120 * DAY))[0];
    const exact = /\b20\d\d$/.test(m[0]) ? Date.UTC(year, index, Number(day), 12) : at;
    add(exact);
    // Something ends on a day, so the next thing begins on the day after it.
    const next = new Date(exact + DAY);
    dates.add(dayKey(MONTHS[next.getUTCMonth()], next.getUTCDate()));
  }
  for (const [name] of text.matchAll(SHORT_DAY)) {
    const wanted = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(name.slice(0, 3).toLowerCase());
    for (let i = 0; i < 7; i++) if (new Date(today + i * DAY).getUTCDay() === wanted) add(today + i * DAY);
  }
  if (/\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i.test(text)) add(today);
  if (/\btomorrow\b/i.test(text)) add(today + DAY);
  return { dates, weekdays };
}

const TODAY = /\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i;
/** A time of today that a text still counts on although it is over: '4 today', said at half past seven. */
export function pastIn(text: string, now: Ms = clock.now()): string | undefined {
  const [hour, minute] = inHomeTime(now, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .split(':')
    .map(Number);
  for (const sentence of text.split(/(?<=[.!?])\s+|\n/)) {
    // 'You were not there at 4 today' knows that it is over.
    if (
      !TODAY.test(sentence) ||
      /\b(?:was|were|had|did|missed|passed|past|over|gone|wasn.t|weren.t|didn.t)\b/i.test(sentence)
    )
      continue;
    const said =
      sentence.match(CLOCK)?.[0] ??
      [...sentence.matchAll(HOURS)].find(([words]) => !/^(?:and|to|or|about|from)\b/i.test(words))?.[0];
    const at = said ? minutesOf(said) : [];
    if (at.length && Math.max(...at) + 10 < hour * 60 + minute) return said;
  }
  return undefined;
}

/** What asks the other side for something, right before a gap. */
const ASKS =
  /\b(?:(?:send|tell|give|share|let|know|need|confirm|show|forward|provide|text|mail|email|say|explain)(?:\s+(?:me|us|over|know|also|the|an?|your|both|exactly|please|first|now|with|to))*|(?:what|who|which|where|when|how (?:much|many|long))(?:\s+(?:is|are|was|were|would|will))?(?:\s+the)?)\s*:?\s*$/i;
/** Gaps that hold a value of the player's own, whatever stands before them. */
const VALUE =
  /^(?:the |your |my |our )?(?:amount|sum|number|percent|price|date|day|time|name|address|phone(?: number)?|email(?: address)?|link)$/i;
/** Whatever is asked of the other side is theirs to say: there the brackets go and the words stay. */
export function withoutTheirs(draft: string): string {
  let out = '';
  let from = 0;
  let open = false;
  for (const gap of draft.matchAll(/\[([^\]\n]{2,60})\](?!\()/g)) {
    const between = draft.slice(from, gap.index);
    const theirs: boolean =
      !VALUE.test(gap[1]) &&
      (ASKS.test(out + between) || (open && /^\s*(?:,|;|and|or|plus|,\s*and)?\s*$/i.test(between)));
    out += between + (theirs ? gap[1] : gap[0]);
    from = gap.index + gap[0].length;
    open = theirs;
  }
  return out + draft.slice(from);
}

/**
 * Puts gaps where a draft says a number nobody gave. `said` is the conversation and the player's own words: what can be
 * worked out from it (20% less, half, twelve months) is fine. `known` are facts, which have to stand there as they are.
 */
export function withGaps(draft: string, said: string, known: string, now: Ms = clock.now()): string {
  const all = `${said}\n${known}`;
  const given = [
    ...numbersIn(all).map(({ value }) => value),
    ...[...all.matchAll(JOINED)].map((m) => Number(m[1]))
  ];
  const spoken = numbersIn(said);
  const base = [...new Set(spoken.map(({ value }) => value))].slice(-40);
  const shares = spoken.filter(({ percent }) => percent).map(({ value }) => value / 100);
  const worked = new Set<number>();
  for (const a of base) {
    for (const p of shares) for (const v of [a * p, a * (1 - p), a * (1 + p)]) worked.add(v);
    for (const v of [a / 2, a * 2, a * 12, a / 12]) worked.add(v);
    for (const b of base) for (const v of [a * b, a + b, Math.abs(a - b)]) worked.add(v);
  }
  const fine = ({ value, money, percent }: Found): boolean =>
    given.some((v) => near(value, v)) ||
    [...worked].some((v) => near(value, v)) ||
    (!money && !percent && value < 10) ||
    // All of it or nothing of it is a way to speak.
    (percent && (value === 100 || value === 0));
  const { dates, weekdays } = daysIn(all, now);
  const times = new Set(timesIn(all));

  const kept: string[] = [];
  const keep = (text: string): string => `\u0001${kept.push(text) - 1}\u0002`;
  const done = withoutTheirs(draft)
    .replace(LINKS, (text) => {
      const [address] = /^.*[\w/]/.exec(text) ?? [text];
      const bare = address.replace(/^(?:https?:\/\/)?(?:www\.)?/i, '').toLowerCase();
      const there = all.toLowerCase().includes(bare.replace(/\/$/, ''));
      return there
        ? keep(text)
        : keep(bare.includes('@') ? '[email address]' : '[link]') + text.slice(address.length);
    })
    .replace(/\[[^\]\n]{2,60}\]/g, keep)
    .replace(GROUPS, (text) => {
      const bare = digits(text);
      if (bare.length < 7 || bare === text || /^\d{1,3}(?: \d{3})+$/.test(text)) return text;
      if (digits(all).includes(bare)) return keep(text);
      return keep(/^\d{4}-\d\d?-\d\d?$/.test(text) ? '[date]' : '[phone number]');
    })
    .replace(DATE, (text, m1, d1, d2, m2) => keep(dates.has(dayKey(m1 ?? m2, d1 ?? d2)) ? text : '[date]'))
    .replace(WEEKDAY, (text) => keep(weekdays.has(text.slice(0, 3).toLowerCase()) ? text : '[day]'))
    .replace(CLOCK, (text) => keep(minutesOf(text).some((at) => times.has(at)) ? text : '[time]'))
    .replace(JOINED, (text, n: string, unit: string) =>
      keep(
        fine({ value: Number(n), money: false, percent: /percent/i.test(unit) }) ? text : `[number]${unit}`
      )
    )
    // The number of a list is no claim, and neither is this year or the next.
    .replace(/^\s*\d{1,2}[.)] /gm, keep)
    .replace(/\b20[2-4]\d\b/g, keep);
  let out = '';
  let from = 0;
  for (const one of numbersIn(done)) {
    if (done[one.at - 1] === '\u0001' || done[one.at + one.text.length] === '\u0002') continue;
    out += done.slice(from, one.at);
    from = one.at + one.text.length;
    const lead = /^\s/.exec(one.text)?.[0] ?? '';
    out += fine(one) ? one.text : `${lead}[${one.money ? 'amount' : one.percent ? 'percent' : 'number'}]`;
  }
  return restore(out + done.slice(from), kept);
}
// What was kept may itself hold something that was kept.
function restore(text: string, kept: string[]): string {
  let now = text;
  for (let i = 0; i < 4 && now.includes('\u0001'); i++)
    now = now.replace(/\u0001(\d+)\u0002/g, (_, n: string) => kept[Number(n)]);
  return now;
}

const BRACKETS = /\[[^\]\n]{2,60}\](?!\()/g;
export const bracketsIn = (text: string): string[] => [...new Set(text.match(BRACKETS) ?? [])];
export function rememberGaps(...texts: string[]): void {
  const found = texts.flatMap(bracketsIn);
  if (!found.length) return;
  helper.set((s) => void (s.gaps = [...new Set([...s.gaps, ...found])].slice(-120)));
}

const DECISION =
  /\b(?:decision|decide|(?:you|we) (?:want|agree|accept|approve|confirm|renew|stay|leave|go ahead|would like|plan)|is on|goes ahead)\b/i;
/** A piece of a draft that only the player can know becomes a gap, and the words that stood there are its first guess. */
export function asGuess(draft: string, pieces: { words: string; gap: string }[]): string {
  const guesses: Record<string, string> = {};
  let text = draft;
  for (const { words, gap } of pieces) {
    const guess = words.trim().replace(/[.!?,;:]+$/, '');
    const name = gap
      .replace(/[[\]\n]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 58)
      .trim();
    if (guess.length < 2 || name.length < 2 || !text.includes(guess) || /^\[.*\]$/.test(guess)) continue;
    // The decision is what the answer is for. The player takes it by choosing this answer.
    if (DECISION.test(name)) continue;
    // 'Keep the date where it is' says nothing about them.
    if (inEnglish(draft) && !/\b(?:i|we|me|us|my|our|mine|ours|i.m|i.ve|i.ll|i.d)\b/i.test(guess)) continue;
    text = text.replace(guess, () => `[${name}]`);
    guesses[`[${name}]`] = guess;
  }
  if (Object.keys(guesses).length)
    helper.set((s) => {
      s.guesses = Object.fromEntries(Object.entries({ ...s.guesses, ...guesses }).slice(-120));
    });
  return text;
}

/** Gaps the helper left that are still open. Brackets the player typed are their own business. */
export function gapsIn(text: string): string[] {
  const { gaps } = helper.get();
  return bracketsIn(text).filter((one) => gaps.includes(one));
}

/** Why a text cannot be sent yet, in one sentence. For the send button of every app. */
export function openGap(text: string): string | null {
  const [first] = gapsIn(text);
  return first ? `Fill in ${first} first, or take it out.` : null;
}

const COMMON =
  /\b(?:the|and|to|you|your|is|are|of|for|a|an|in|on|it|that|we|not|no|yes|i|me|my|with|have|be|this|will|can)\b/gi;
/** Good enough to know whether somebody needs a translation. */
export function inEnglish(text: string): boolean {
  const words = text.match(/[\p{L}\p{M}']+/gu) ?? [];
  if (words.some((word) => /[^\u0000-\u024f\u2019']/.test(word))) return false;
  return words.length < 3 || (text.match(COMMON)?.length ?? 0) / words.length >= 0.16;
}

/** Cuts at the end of a sentence, never in the middle of a word. */
export function fit(text: string, max?: number): string {
  if (!max || [...text].length <= max) return text;
  const cut = [...text].slice(0, max).join('');
  const end = Math.max(
    cut.lastIndexOf('. '),
    cut.lastIndexOf('! '),
    cut.lastIndexOf('? '),
    cut.lastIndexOf('\n')
  );
  if (end > max * 0.4) return cut.slice(0, end + 1).trim();
  return cut.slice(0, cut.lastIndexOf(' ')).trim();
}
