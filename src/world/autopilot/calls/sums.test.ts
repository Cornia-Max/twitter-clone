import { numberLeft } from './after';
import { describe, expect, it } from 'vitest';
import { inDigits, spokenDigits, spokenSums } from './sums';

describe('sums that are spoken', () => {
  it.each([
    ['ninety thousand dollars', [90_000]],
    ['It is $90 thousand in all', [90_000]],
    ['two million a year', [2_000_000]],
    ['five hundred dollars', [500]],
    ['a hundred and twenty dollars', [120]],
    ['twenty five hundred bucks', [2500]],
    ['three hundred and forty thousand dollars', [340_000]],
    ['$4,000 now and $1,250 later', [4000, 1250]],
    ['two and a half million', [2_500_000]],
    ['a million and a half', [1_500_000]],
    ['half a million', [500_000]],
    ['two dollars ten', [2.1]],
    ['two dollars and ten cents', [2.1]],
    ['two dollars twenty five an hour', [2.25]],
    ['fifty cents', [0.5]],
    ['five hundred K', [500_000]],
    ['500k', [500_000]],
    ['one twenty five an hour', [125]],
    ['forty six each', [46]],
    ['sixty at forty-six dollars', [46]],
    ['three thousand eight hundred dollars', [3800]],
    ['I could do two dollars, sixty four cards', [2]]
  ])('%s', (text, sums) => expect(spokenSums(text)).toEqual(sums));

  it('leaves alone what is no money', () => {
    expect(spokenSums('We have 64 cards and two people until the fourth')).toEqual([]);
    expect(spokenSums('A context of 200k tokens, and twelve hours a day')).toEqual([]);
    expect(inDigits('See you at two')).toBe('See you at two');
  });
  it('adds them in digits for whoever counts those', () =>
    expect(inDigits('Fifty thousand dollars, deal?')).toContain('$50000'));
});

describe('the number somebody left', () => {
  const them = (text: string) => [{ by: 'them' as const, text }];
  it.each([
    ['Call me back by Friday at 5 PM on 202-555-0143, please.', '202-555-0143'],
    ['It is +1 (202) 555-0143.', '+1 (202) 555-0143'],
    [
      'Agent Torres, two oh two, five five five, oh one four three, extension twelve, by Friday at five.',
      '202-555-0143, extension 12'
    ],
    ['Five oh three, five five five, oh one four seven, extension two two.', '503-555-0147, extension 22'],
    ['Case 24-1187. Ring me at 202-555-0143, extension 12.', '202-555-0143, extension 12'],
    ['You reach us in London on +44 20 7946 0958.', '+44 20 7946 0958'],
    ['The number is 030 5550 0143, ask for Lena.', '030 5550 0143']
  ])('%s', (text, number) => expect(numberLeft(them(text))).toBe(number));
  it('takes no sum, date or file for one', () => {
    for (const text of [
      'An order over $1,200 from November 2026.',
      'Case number 24-1187-2026 is open.',
      'Until 2027-01-14 at five.'
    ])
      expect(numberLeft(them(text)), text).toBeUndefined();
  });
  it('reads single digits only when there are several', () =>
    expect(spokenDigits('one or two of them, five five five')).toBe('one or two of them, 555'));
});
