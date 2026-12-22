import { findCard, looksLikeRealCard, money, REAL_CARD_WARNING } from '@/world/money';
import { clock } from '@/kernel/clock';
import { networkOf } from './card-network';
import type { PaymentCard } from '@/contracts/money';

export type CardField = 'number' | 'expiry' | 'cvc' | 'name' | 'zip';
export type CardValues = Record<CardField, string>;
export const EMPTY_CARD: CardValues = { number: '', expiry: '', cvc: '', name: '', zip: '' };

export const digitsOf = (text: string): string => text.replace(/\D/g, '');
export const panLength = (digits: string): number => (networkOf(digits) === 'amex' ? 15 : 16);

/** 4147098712340000 → '4147 0987 1234 0000', Amex as 4-6-5. */
export function formatPan(text: string): string {
  const digits = digitsOf(text);
  const cut = digits.slice(0, panLength(digits));
  return networkOf(cut) === 'amex'
    ? [cut.slice(0, 4), cut.slice(4, 10), cut.slice(10)].filter(Boolean).join(' ')
    : (cut.match(/.{1,4}/g) ?? []).join(' ');
}

/** '3' → '03 / ', '1229' → '12 / 29', '12/2029' → '12 / 29'. Deleting back over the slash works. */
export function formatExpiry(text: string, previous = ''): string {
  if (text.length < previous.length && /^\d\d \/$/.test(text)) return text.slice(0, 1);
  const long = /^\s*(\d{1,2})\s*[/-]\s*20(\d\d)\s*$/.exec(text);
  let digits = long ? long[1].padStart(2, '0') + long[2] : digitsOf(text);
  if (!long && (/^[2-9]/.test(digits) || /^\d\s*[/-]/.test(text.trim()))) digits = `0${digits}`;
  digits = digits.slice(0, 4);
  if (digits.length < 2 || (digits.length === 2 && text.length < previous.length)) return digits;
  return `${digits.slice(0, 2)} / ${digits.slice(2)}`;
}

/**
 * True for anything that could be a real card. Prefixes of longer numbers sometimes pass the Luhn check by chance, so a
 * number that is on its way to becoming one of the player's own cards is let through.
 */
export function mustRefuse(text: string): boolean {
  if (!/\d/.test(text) || !looksLikeRealCard(text)) return false;
  const digits = digitsOf(text);
  return !Object.values(money.get().cards).some((card) => card.pan.startsWith(digits));
}

export type CardCheck =
  | { card: PaymentCard; field?: undefined; message?: undefined }
  | { card?: undefined; field: CardField; message: string };

/** The first thing wrong with the details, in the words card forms use, or the matching card. */
export function checkCard(values: CardValues, required: { name: boolean; zip: boolean }): CardCheck {
  const pan = digitsOf(values.number);
  const fail = (field: CardField, message: string): CardCheck => ({ field, message });
  if (mustRefuse(pan)) return fail('number', REAL_CARD_WARNING);
  if (!pan) return fail('number', 'Enter a card number.');
  if (pan.length < panLength(pan)) return fail('number', 'Your card number is incomplete.');

  const expiry = digitsOf(values.expiry);
  if (expiry.length < 4) return fail('expiry', "Your card's expiration date is incomplete.");
  const [month, year] = [Number(expiry.slice(0, 2)), 2000 + Number(expiry.slice(2))];
  if (month < 1 || month > 12) return fail('expiry', "Your card's expiration date is invalid.");
  if (new Date(year, month, 1).getTime() <= clock.now()) return fail('expiry', 'Your card has expired.');

  const cvc = digitsOf(values.cvc);
  if (cvc.length < (networkOf(pan) === 'amex' ? 4 : 3))
    return fail('cvc', "Your card's security code is incomplete.");

  const card = Object.values(money.get().cards).find((c) => c.pan === pan);
  if (!card) return fail('number', 'Your card number is invalid.');
  if (card.expMonth !== month || card.expYear !== year)
    return fail('expiry', "Your card's expiration date is incorrect.");
  if (!findCard({ pan, expMonth: month, expYear: year, cvc }))
    return fail('cvc', "Your card's security code is incorrect.");
  if (required.name && !values.name.trim()) return fail('name', 'Enter the name on the card.');
  if (required.zip && values.zip.trim().slice(0, 5) !== card.zip)
    return fail(
      'zip',
      values.zip.trim() ? 'The ZIP code does not match this card.' : 'Your ZIP code is incomplete.'
    );
  return { card };
}
