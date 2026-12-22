import { looksLikeRealCard } from '../money';

/*
 * Numbers of bank accounts end in check digits, and that is what keeps this world and the real one apart: what people
 * here hand out always fails its check, so no real bank could take it. Whatever passes and is not from here came from the
 * player's own papers and has no business in a game.
 */

/** The checksum of American routing numbers. */
export function passesAba(text: string): boolean {
  if (!/^\d{9}$/.test(text)) return false;
  const d = [...text].map(Number);
  return (3 * (d[0] + d[3] + d[6]) + 7 * (d[1] + d[4] + d[7]) + d[2] + d[5] + d[8]) % 10 === 0;
}

/** ISO 7064, as every IBAN carries it. */
export function passesIban(text: string): boolean {
  const iban = text.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  let rest = 0;
  for (const letter of iban.slice(4) + iban.slice(0, 4))
    for (const digit of String(parseInt(letter, 36))) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

const nextDigit = (digit: string): string => String((Number(digit) + 1) % 10);

/** The same number, wrong by one digit if it would have been right. */
export const failingAba = (text: string): string =>
  passesAba(text) ? text.slice(0, 8) + nextDigit(text[8]) : text;
export const failingIban = (text: string): string =>
  passesIban(text) ? text.slice(0, 2) + nextDigit(text[2]) + text.slice(3) : text;

/** How long an IBAN is, by country. A longer or shorter run of letters is something else. */
const IBAN_LENGTHS: Record<string, number> = Object.fromEntries(
  `AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 EE20 EG29 ES24 FI18 FO18
FR27 GB22 GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 LI21 LT20 LU20 LV21 LY25
MC27 MD24 ME22 MK19 MR27 MT31 MU30 NL18 NO15 PK24 PL28 PS29 PT25 QA29 RO24 RS22 SA24 SC31 SE24 SI19 SK24 SM27 ST25 SV28
TL23 TN24 TR26 UA29 VA22 VG24 XK20`
    .split(/\s+/)
    .map((entry) => [entry.slice(0, 2), Number(entry.slice(2))])
);
const IBAN_START = /(?<![a-z\d])([a-z]{2})\d{2}/gi;
/** People group long numbers with blanks, dots or dashes. */
const GAP = /[ .\u00a0\u2010-\u2013-]/;

/** Every stretch that has as many letters and digits as an IBAN of its country, however it is grouped. */
function* ibansIn(text: string): Generator<string> {
  for (const { index, 1: country } of text.matchAll(IBAN_START)) {
    const wanted = IBAN_LENGTHS[country.toUpperCase()];
    let end = index;
    for (let count = 0; count < (wanted ?? 0); end++) {
      if (/[a-z\d]/i.test(text[end] ?? '')) count++;
      else if (!GAP.test(text[end] ?? '') || GAP.test(text[end - 1])) {
        end = 0;
        break;
      }
    }
    if (end > index && !/[a-z\d]/i.test(text[end] ?? '')) yield text.slice(index, end);
  }
}

const LONG = /\d(?:[ .\u00a0\u2010-\u2013-]?\d){13,}/g;
/** What the numbers of real cards begin with, and how long they are then. An order number that passes the sum is none. */
const CARDS: [start: RegExp, lengths: number[]][] = [
  [/^4/, [16]],
  [/^(5[1-5]|2(22[1-9]|2[3-9]|[3-6]|7[01]|720))/, [16]],
  [/^3[47]/, [15]],
  [/^(6011|64[4-9]|65)/, [16]],
  [/^3(0[0-5]|[68])/, [14]],
  [/^35(2[89]|[3-8])/, [16]],
  [/^62/, [16, 19]]
];
/** Card numbers in a row of digits. The date and the three digits from the back may stand right behind one. */
function* cardsIn(text: string): Generator<string> {
  for (const { 0: row, index } of text.matchAll(LONG)) {
    if (/[\d-]/.test(text[index - 1] ?? '')) continue;
    for (const { index: from } of row.matchAll(/(?<!\d)\d/g)) {
      let digits = '';
      let end = from;
      for (; end < row.length && digits.length < 20; end++) {
        if (!/\d/.test(row[end])) continue;
        digits += row[end];
        if (/\d/.test(row[end + 1] ?? '')) continue;
        const { length } = digits;
        if (CARDS.some(([start, lengths]) => start.test(digits) && lengths.includes(length)))
          if (looksLikeRealCard(digits)) yield row.slice(from, end + 1);
      }
    }
  }
}

/** Nine digits, also written 0210-0002-1 or 021 000 021. Grouped like a tax number or a ZIP code they are something else. */
const NINE = /(?<![\d-])(?:\d{9}|\d{3}([ .-])\d{3}\1\d{3}|\d{4}([ .-])\d{4}\2\d)(?![\d-])/g;
/** The first two digits name the district of the Federal Reserve. */
const DISTRICT = /^(0\d|1[0-2]|2[1-9]|3[0-2]|6[1-9]|7[0-2]|80)/;
const ABOUT_BANKS =
  /\b(routing|aba|rtn|direct deposit|wire|ach|bank|chase|wells fargo|acct|account (?:number|no)|checking|savings)\b/i;
/** 021000021 / 1234567890: a routing number with the account behind it needs no word. */
const BESIDE_AN_ACCOUNT = /^[\s,;:/|&-]*(?:and|acct|account)?[\s#:]*\d{8,17}(?!\d)/i;

/** Addresses of pages are full of long numbers that mean a post, an order or a chat. */
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b(?:[a-z\d-]+\.)+[a-z]{2,}\/\S+/gi;

export type RealNumber = { kind: 'card' | 'iban' | 'routing'; text: string };

/** Numbers that would work in reality. `ours` knows the ones that belong to this world. */
export function realNumbers(text: string, ours: (digits: string) => boolean = () => false): RealNumber[] {
  const found: RealNumber[] = [];
  const add = (kind: RealNumber['kind'], hit: string): void => {
    if (!ours(hit.replace(/[^a-z\d]/gi, '').toUpperCase())) found.push({ kind, text: hit });
  };
  const words = text.replace(LINK, (link) => ' '.repeat(link.length));
  for (const hit of ibansIn(words)) if (passesIban(hit.replace(/[^a-z\d]/gi, ''))) add('iban', hit);
  for (const hit of cardsIn(words)) if (!found.some((other) => other.text.includes(hit))) add('card', hit);
  // One nine-digit number in ten passes by chance, so it takes a word about banks, an account number, or nothing else.
  for (const match of words.matchAll(NINE)) {
    const [hit] = match;
    const rest = words.slice(match.index + hit.length);
    const digits = hit.replace(/\D/g, '');
    if (
      passesAba(digits) &&
      DISTRICT.test(digits) &&
      (ABOUT_BANKS.test(words) || BESIDE_AN_ACCOUNT.test(rest) || words.trim() === hit)
    )
      add('routing', hit);
  }
  return found;
}

/** What a person in this world wrote, without any number that could belong to somebody real. */
export function harmless(text: string, ours?: (digits: string) => boolean): string {
  let safe = text;
  for (const { text: hit } of realNumbers(text, ours)) {
    const last = hit.search(/\d\D*$/);
    safe = safe.replace(hit, hit.slice(0, last) + nextDigit(hit[last]) + hit.slice(last + 1));
  }
  return safe;
}

export const REAL_NUMBER_WARNING: Record<RealNumber['kind'], string> = {
  card: 'That looks like a real card number. It was not sent and not saved. Never enter real payment details here.',
  iban: 'That looks like a real IBAN. It was not sent and not saved. Never enter real bank details here.',
  routing:
    'That looks like a real routing number. It was not sent and not saved. Never enter real bank details here.'
};
