import { describe, expect, it } from 'vitest';
import { format, hasMore } from './number';
import { erase, evaluate, fromGrouped, fromKeyboard, grouped, press, preview, toGrouped } from './parser';
import type { Angle, CalcError } from './number';

const calc = (text: string, angle: Angle = 'deg', room = 14): string => format(evaluate(text, angle), room);
const problem = (text: string): string => {
  try {
    return calc(text);
  } catch (error) {
    return (error as CalcError).problem;
  }
};

describe('the calculator', () => {
  it.each([
    ['1+2×3', '7'],
    ['(1+2)×3', '9'],
    ['10−4−3', '3'],
    ['100÷10÷5', '2'],
    ['2^3^2', '512'],
    ['−2^2', '−4'],
    ['(−2)^2', '4'],
    ['2^−2', '0.25'],
    ['6÷2(1+2)', '9'],
    ['2π÷π', '2'],
    ['5×−3', '−15'],
    ['3!!', '720'],
    ['√9!', '6'],
    ['√16+9', '13'],
    ['2√9', '6'],
    ['5²+1', '26'],
    ['(1+2', '3']
  ])('%s = %s', (text, result) => expect(calc(text)).toBe(result));

  it.each([
    ['0.1+0.2', '0.3'],
    ['1÷3×3', '1'],
    ['4.35×100', '435'],
    ['1.1×1.1', '1.21'],
    ['1−0.9−0.1', '0'],
    ['9007199254740993+1', '9007199254740994'],
    ['√2×√2', '2'],
    ['(√3)^2', '3'],
    ['0.1×3−0.3', '0']
  ])('is exact where floating point is not: %s = %s', (text, result) =>
    expect(calc(text, 'deg', 20)).toBe(result)
  );

  it.each([
    ['200+10%', '220'],
    ['200−10%', '180'],
    ['200×10%', '20'],
    ['50%', '0.5'],
    ['100+5%×2', '100.1'],
    ['100+(2+3)%', '105']
  ])('takes percent of what came before: %s = %s', (text, result) => expect(calc(text)).toBe(result));

  it('knows its functions, in degrees and radians', () => {
    expect(calc('sin(30)')).toBe('0.5');
    expect(calc('cos(60)')).toBe('0.5');
    expect(calc('tan(45)')).toBe('1');
    expect(calc('sin(180)')).toBe('0');
    expect(calc('sin(π÷6)', 'rad')).toBe('0.5');
    expect(calc('cos(π)', 'rad')).toBe('−1');
    expect(calc('sin⁻¹(1)')).toBe('90');
    expect(calc('cos⁻¹(0.5)')).toBe('60');
    expect(calc('tan⁻¹(1)×4', 'rad')).toBe('3.1415926535897');
    expect(calc('ln(e)')).toBe('1');
    expect(calc('ln(e^3)')).toBe('3');
    expect(calc('log(1000)')).toBe('3');
    expect(calc('log(0.001)')).toBe('−3');
    expect(calc('log(2)+log(5)')).toBe('1');
    expect(calc('8^(1÷3)')).toBe('2');
    expect(calc('(−8)^(1÷3)')).toBe('−2');
    expect(calc('2^0.5')).toBe('1.4142135623730');
    expect(calc('e')).toBe('2.7182818284590');
    expect(calc('sin(1)', 'rad')).toBe('0.8414709848078');
    expect(calc('ln(2)')).toBe('0.6931471805599');
  });

  it('says why it cannot', () => {
    expect(problem('1÷0')).toBe('zero');
    expect(problem('0^−1')).toBe('zero');
    expect(problem('√−1')).toBe('real');
    expect(problem('tan(90)')).toBe('real');
    expect(problem('ln(0)')).toBe('real');
    expect(problem('sin⁻¹(2)')).toBe('real');
    expect(problem('1.5!')).toBe('real');
    expect(problem('1+')).toBe('format');
    expect(problem('()')).toBe('format');
    expect(problem('1.2.3')).toBe('format');
    expect(problem('9^9^9^9')).toBe('large');
  });

  it('writes very large and very small numbers with a power of ten', () => {
    expect(calc('2^100', 'deg', 12)).toBe('1.2676506E30');
    expect(calc('1÷10^20', 'deg', 12)).toBe('1E−20');
    expect(calc('1.5E3×2')).toBe('3000');
    expect(calc('50!', 'deg', 12)).toBe('3.0414093E64');
    expect(calc('10^12')).toBe('1000000000000');
    expect(hasMore(evaluate('1÷3'), 10)).toBe(true);
    expect(hasMore(evaluate('1÷4'), 10)).toBe(false);
  });
});

describe('typing', () => {
  const type = (...keys: string[]): string => keys.reduce((text, key) => press(text, key).text, '');

  it('keeps the expression sound', () => {
    expect(type('0', '5')).toBe('5');
    expect(type('.', '5', '.', '2')).toBe('0.52');
    expect(type('5', '+', '×', '3')).toBe('5×3');
    expect(type('5', '×', '−', '3')).toBe('5×−3');
    expect(type('5', '×', '−', '+')).toBe('5+');
    expect(type('×', '−', '4')).toBe('−4');
    expect(type('()', '2', '+', '3', '()', '×', '()')).toBe('(2+3)×(');
    expect(type('sin(', '3', '0', '()')).toBe('sin(30)');
    expect(erase('2+sin(').text).toBe('2+');
    expect(press('1234', '9', 2)).toEqual({ text: '12934', at: 3 });
  });

  it('shows a result while typing, but not of a bare number', () => {
    const live = (text: string): string | null => {
      const value = preview(text, 'deg');
      return value && format(value);
    };
    expect(live('12')).toBeNull();
    expect(live('12+')).toBeNull();
    expect(live('12+3×')).toBe('15');
    expect(live('2π')).toBe('6.28318530717');
    expect(live('1÷0')).toBeNull();
  });

  it('groups thousands and finds the cursor in them', () => {
    expect(grouped('1234567.1234+1000')).toBe('1,234,567.1234+1,000');
    expect(toGrouped('1234567', 4)).toBe(5);
    expect(fromGrouped('1,234,567', 5)).toBe(4);
    expect(fromKeyboard('1,000 * 2 / 4 - pi')).toBe('1000×2÷4−π');
  });
});
