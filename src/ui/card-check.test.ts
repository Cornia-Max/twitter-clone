import { beforeEach, describe, expect, it } from 'vitest';
import { issueCard, looksLikeRealCard, money, openAccount, REAL_CARD_WARNING } from '@/world/money';
import { checkCard, EMPTY_CARD, formatExpiry, formatPan, mustRefuse } from './card-check';
import { networkOf } from './card-network';
import type { PaymentCard } from '@/contracts/money';
import type { CardValues } from './card-check';

const both = { name: true, zip: true };
const typed = (card: PaymentCard, changes: Partial<CardValues> = {}): CardValues => ({
  number: formatPan(card.pan),
  expiry: `${String(card.expMonth).padStart(2, '0')} / ${String(card.expYear).slice(-2)}`,
  cvc: card.cvc,
  name: card.holder,
  zip: card.zip,
  ...changes
});

describe('formatting', () => {
  it('groups digits per network', () => {
    expect(formatPan('4147098712340000999')).toBe('4147 0987 1234 0000');
    expect(formatPan('371449635398431')).toBe('3714 496353 98431');
    expect(formatPan('12a3')).toBe('123');
  });
  it('helps with expiry dates', () => {
    expect(formatExpiry('3')).toBe('03 / ');
    expect(formatExpiry('12')).toBe('12 / ');
    expect(formatExpiry('12 / 29')).toBe('12 / 29');
    expect(formatExpiry('1/2030')).toBe('01 / 30');
    expect(formatExpiry('12 /', '12 / ')).toBe('1');
  });
  it('knows networks', () =>
    expect(['4', '51', '2221', '37', '6011'].map(networkOf)).toEqual([
      'visa',
      'mastercard',
      'mastercard',
      'amex',
      null
    ]));
});

describe('checkCard', () => {
  let card: PaymentCard;
  beforeEach(() => {
    money.reset();
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      holder: 'Ann Lee'
    });
    card = issueCard({ accountId: account.id, kind: 'debit', label: 'Debit', holder: 'Ann Lee' });
  });

  it('accepts a card of this world', () => expect(checkCard(typed(card), both).card?.id).toBe(card.id));

  it('refuses real numbers, however they are written', () => {
    expect(mustRefuse('4242 4242-4242.4242')).toBe(true);
    expect(checkCard({ ...EMPTY_CARD, number: '4242424242424242' }, both).message).toBe(REAL_CARD_WARNING);
    expect(mustRefuse('Ann Lee 378282246310005')).toBe(true);
  });

  it('never mistakes a half-typed simulated card for a real one', () => {
    for (let i = 0; i < 60; i++) {
      const other = issueCard({
        accountId: card.accountId,
        kind: 'debit',
        label: 'x',
        network: i % 3 ? 'visa' : 'amex'
      });
      expect(looksLikeRealCard(other.pan)).toBe(false);
      for (let n = 1; n <= other.pan.length; n++) expect(mustRefuse(other.pan.slice(0, n))).toBe(false);
    }
  });

  it('says what is wrong', () => {
    const field = (changes: Partial<CardValues>): string | undefined =>
      checkCard(typed(card, changes), both).field;
    expect(field({ number: '4147' })).toBe('number');
    expect(field({ expiry: '13 / 30' })).toBe('expiry');
    expect(checkCard(typed(card, { expiry: '01 / 20' }), both).message).toBe('Your card has expired.');
    expect(field({ expiry: '' })).toBe('expiry');
    expect(field({ cvc: card.cvc === '111' ? '222' : '111' })).toBe('cvc');
    expect(field({ name: ' ' })).toBe('name');
    expect(field({ zip: '00000' })).toBe('zip');
    expect(checkCard(typed(card, { name: '', zip: '' }), { name: false, zip: false }).card).toBe(card);
  });
});
