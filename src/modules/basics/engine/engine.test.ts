import { describe, expect, it } from 'vitest';
import { codeIn, looksLikeSpam, partsOf } from './codes';
import { kindOfNumber, numberKey, prettyNumber, storedNumber, threadKey, typedNumber } from './numbers';

describe('codes', () => {
  it.each([
    ["G-482913 is your Google verification code. Don't share it with anyone.", '482913'],
    ["123456 is your Stripe verification code. Don't share it with anyone.", '123456'],
    ['Your PayPal security code is: 004821. It expires in 10 minutes.', '004821'],
    ['Use 123-456 to verify your Discord account.', '123456'],
    ['Chase: Your one-time code is 88213907. We will never call you to ask for it.', '88213907'],
    ['Tu código de verificación es 4821', '4821'],
    ['Your login code: 7710\nNot you? Call (415) 555-0142', '7710']
  ])('%s', (body, code) => expect(codeIn(body)).toBe(code));

  it.each([
    'Chase: You received a wire transfer of $1,000,000.00 in account ending in 4821.',
    'Your order 4821993 has shipped and arrives by Dec 24, 2026.',
    'Lunch at 1230? The code word is banana',
    'Your card ending in 4821 was declined. Confirm by calling 1-800-555-0142.',
    'Verify your address before 2026.',
    'The verification takes 1440 minutes'
  ])('no code in: %s', (body) => expect(codeIn(body)).toBeNull());
});

describe('links and spam', () => {
  it('splits text, links and numbers', () => {
    expect(partsOf('See www.example.com/a. Or call (415) 555-0142!')).toEqual([
      { text: 'See ' },
      { text: 'www.example.com/a', url: 'https://www.example.com/a' },
      { text: '. Or call ' },
      { text: '(415) 555-0142', phone: '(415) 555-0142' },
      { text: '!' }
    ]);
    expect(partsOf('write to ann@example.com')).toEqual([{ text: 'write to ann@example.com' }]);
  });
  it('suspects strangers who push a link', () => {
    const body = 'USPS: your parcel is on hold, confirm your address at usps-redelivery.top/x';
    expect(looksLikeSpam({ body, fromShortCode: false, known: false })).toBe(true);
    expect(looksLikeSpam({ body, fromShortCode: false, known: true })).toBe(false);
    expect(
      looksLikeSpam({ body: 'here is the doc: docs.example.com/plan', fromShortCode: false, known: false })
    ).toBe(false);
  });
});

describe('numbers', () => {
  it('knows which ones lead anywhere', () => {
    expect(kindOfNumber('+1 (415) 555-0142')).toBe('line');
    expect(kindOfNumber('555-0199')).toBe('line');
    expect(kindOfNumber('1-800-555-0110')).toBe('line');
    expect(kindOfNumber('1-800-935-9935')).toBe('line');
    expect(kindOfNumber('(415) 555-2368')).toBe('real');
    expect(kindOfNumber('+44 20 7946 0018')).toBe('real');
    expect(kindOfNumber('911')).toBe('emergency');
    expect(kindOfNumber('112')).toBe('emergency');
    expect(kindOfNumber('222-73')).toBe('short');
    expect(kindOfNumber('41')).toBe('partial');
  });
  it('has one key and one look per number', () => {
    expect(numberKey('(415) 555-0142')).toBe(numberKey('+1 415 555 0142'));
    expect(threadKey('Local Power')).toBe('Local Power');
    expect(prettyNumber('+14155550142')).toBe('(415) 555-0142');
    expect(prettyNumber('22000')).toBe('22000');
    expect(storedNumber('4155550142')).toBe('+1 (415) 555-0142');
    expect(storedNumber('18005550110')).toBe('1-800-555-0110');
    expect(['4', '4155', '41555501', '4155550142', '14155550142'].map(typedNumber)).toEqual([
      '4',
      '415-5',
      '(415) 555-01',
      '(415) 555-0142',
      '1 (415) 555-0142'
    ]);
  });
});
