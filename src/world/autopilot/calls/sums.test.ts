import { numberLeft } from './after';
import { describe, expect, it } from 'vitest';
import { inDigits, spokenSums } from './sums';

describe('sums that are spoken', () => {
  it.each([
    ['ninety thousand dollars', [90_000]],
    ['It is $90 thousand in all', [90_000]],
    ['two million a year', [2_000_000]],
    ['five hundred dollars', [500]],
    ['a hundred and twenty dollars', [120]],
    ['twenty five hundred bucks', [2500]],
    ['three hundred and forty thousand dollars', [340_000]],
    ['$4,000 now and $1,250 later', [4000, 1250]]
  ])('%s', (text, sums) => expect(spokenSums(text)).toEqual(sums));

  it('leaves alone what is no money', () => {
    expect(spokenSums('We have 64 cards and two people until the fourth')).toEqual([]);
    expect(inDigits('See you at two')).toBe('See you at two');
  });
  it('adds them in digits for whoever counts those', () =>
    expect(inDigits('Fifty thousand dollars, deal?')).toContain('$50000'));
});

it('finds the number somebody left, and takes no sum for one', () => {
  const them = (text: string) => [{ by: 'them' as const, text }];
  expect(numberLeft(them('Call me back by Friday at 5 PM on 202-555-0143, please.'))).toBe('202-555-0143');
  expect(numberLeft(them('It is +1 (202) 555-0143.'))).toBe('+1 (202) 555-0143');
  expect(numberLeft(them('An order over $1,200 from November 2026.'))).toBeUndefined();
});
