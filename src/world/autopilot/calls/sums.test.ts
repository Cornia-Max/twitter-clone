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
