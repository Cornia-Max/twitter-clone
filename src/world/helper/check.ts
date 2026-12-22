import { helper } from './state';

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
const dayKey = (month: string, day: string): string => `${month.slice(0, 3).toLowerCase()}${Number(day)}`;
const clockKey = (text: string): string => text.toLowerCase().replace(/[\s.]/g, '').replace(/:00/, '');

/**
 * Puts gaps where a draft says a number nobody gave. `said` is the conversation and the player's own words: what can be
 * worked out from it (20% less, half, twelve months) is fine. `known` are facts, which have to stand there as they are.
 */
export function withGaps(draft: string, said: string, known: string): string {
  const all = `${said}\n${known}`;
  const given = numbersIn(all).map(({ value }) => value);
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
    (!money && !percent && value < 10);
  const days = new Set([...all.matchAll(DATE)].map((m) => dayKey(m[1] ?? m[4], m[2] ?? m[3])));
  const weekdays = new Set([...all.matchAll(SHORT_DAY)].map(([day]) => day.slice(0, 3).toLowerCase()));
  const clocks = new Set([...all.matchAll(CLOCK)].map(([time]) => clockKey(time)));

  const kept: string[] = [];
  const keep = (text: string): string => `\u0001${kept.push(text) - 1}\u0002`;
  const done = draft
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
    .replace(DATE, (text, m1, d1, d2, m2) => keep(days.has(dayKey(m1 ?? m2, d1 ?? d2)) ? text : '[date]'))
    .replace(WEEKDAY, (text) => keep(weekdays.has(text.slice(0, 3).toLowerCase()) ? text : '[day]'))
    .replace(CLOCK, (text) => keep(clocks.has(clockKey(text)) ? text : '[time]'))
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
