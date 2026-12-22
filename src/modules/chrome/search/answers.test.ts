import { describe, expect, it } from 'vitest';
import { answerFor, calculate, convert, showNumber, unitsOf } from './answers';

describe('calculator', () => {
  it.each([
    ['2+3*4', 14],
    ['(2+3)*4', 20],
    ['2^3^2', 512],
    ['-2^2', -4],
    ['12 x 7', 84],
    ['1,250 * 2', 2500],
    ['20% of 80', 16],
    ['50%', 0.5],
    ['10 % 3', 1],
    ['5!', 120],
    ['2(3+4)', 14],
    ['sqrt(16)+1', 5],
    ['6 ÷ 4', 1.5],
    ['.5*4=', 2]
  ])('%s = %d', (text, value) => expect(calculate(text)).toBeCloseTo(value, 10));

  it.each(['', '2+', '(1', 'apples', '3 apples', 'h100 * 2', '1..2'])('%j is not arithmetic', (text) =>
    expect(calculate(text)).toBeNull()
  );

  it('hides the noise of binary fractions', () => {
    expect(showNumber(0.1 + 0.2)).toBe('0.3');
    expect(showNumber(1 / 0)).toBe('Infinity');
    expect(showNumber(2 ** 60)).toBe('1.15292150461e18');
  });
});

describe('what kind of question it is', () => {
  it('converts units', () => {
    expect(answerFor('10 miles to km')).toMatchObject({ kind: 'unit', value: 16.09344 });
    expect(answerFor('how many feet in a mile')).toBeNull();
    expect(answerFor('100 f to c')).toMatchObject({ kind: 'unit', from: { name: 'Degrees Fahrenheit' } });
    expect(answerFor('kg to lbs')).toMatchObject({ kind: 'unit', amount: 1 });
    expect(answerFor('80 gb to km')).toBeNull();
    const [c, f] = unitsOf('Temperature');
    expect(convert(-40, c, f)).toBeCloseTo(-40);
  });
  it('knows currencies, times, weather and shares', () => {
    expect(answerFor('$25 to euros')).toEqual({ kind: 'currency', amount: 25, from: 'USD', to: 'EUR' });
    expect(answerFor('time in tokyo')).toEqual({ kind: 'time', place: 'tokyo' });
    expect(answerFor('What time is it?')).toEqual({ kind: 'time', place: '' });
    expect(answerFor('weather')).toEqual({ kind: 'weather', place: '' });
    expect(answerFor('weather in kingston')).toEqual({ kind: 'weather', place: 'kingston' });
    expect(answerFor('oslo weather')).toEqual({ kind: 'weather', place: 'oslo' });
    expect(answerFor('nvidia stock price')).toEqual({ kind: 'stock', name: 'nvidia' });
  });
  it('calculates only when it is a sum', () => {
    expect(answerFor('24*365*2.5')).toMatchObject({ kind: 'calc', value: 21900 });
    expect(answerFor('what is 15% of 240')).toMatchObject({ kind: 'calc', value: 36 });
    for (const text of ['24/7', '2026-12-22', 'llama-3', 'gpt-4', 'rtx 4090', 'c++', '12'])
      expect(answerFor(text)).toBeNull();
  });
});
