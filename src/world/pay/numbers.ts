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

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g;
const NINE = /(?<![\d-])\d{9}(?![\d-])/g;
const LONG = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g;

export type RealNumber = { kind: 'card' | 'iban' | 'routing'; text: string };

/** Numbers that would work in reality. `ours` knows the ones that belong to this world. */
export function realNumbers(text: string, ours: (digits: string) => boolean = () => false): RealNumber[] {
  const found: RealNumber[] = [];
  const add = (kind: RealNumber['kind'], hit: string): void => {
    if (!ours(hit.replace(/[\s-]/g, ''))) found.push({ kind, text: hit });
  };
  for (const [hit] of text.matchAll(IBAN)) if (passesIban(hit)) add('iban', hit);
  for (const [hit] of text.matchAll(LONG)) if (looksLikeRealCard(hit)) add('card', hit);
  // One nine-digit number in ten passes by chance, so it takes the word as well.
  if (/\b(routing|aba|rtn|direct deposit|bank account|account (?:number|no))\b/i.test(text))
    for (const [hit] of text.matchAll(NINE)) if (passesAba(hit)) add('routing', hit);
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
