import { describe, expect, it } from 'vitest';
import { numberIn, write, type Format } from './numbers';

describe('write', () => {
  it.each<[Format, number, string]>([
    ['whole', 64.82, '65'],
    ['whole', -3.2, '−3'],
    ['count', 174_445.9, '174,446'],
    ['about', 104.5, '104.5'],
    ['about', 2696, '2,696'],
    ['about', 100, '100'],
    ['hundredths', 1200.5, '1,200.50'],
    ['dollars', 9.836, '$9.84'],
    ['dollars', 1234.5, '$1,234.50'],
    ['dollars', 0.0042, '<$0.01'],
    ['dollars', 0, '$0.00'],
    ['finerDollars', 0.0501, '$0.0501'],
    ['finerDollars', 0.067, '$0.067'],
    ['finerDollars', 0.06, '$0.06'],
    ['finerDollars', 0.114, '$0.11'],
    ['roundDollars', 6218.3, '$6,218'],
    ['roundDollars', 0.424, '$0.42'],
    ['price', 0.0042, '<0.01'],
    ['price', 2.5, '2.50'],
    ['parameters', 4.5, '4.5B'],
    ['parameters', 2800, '2.8T'],
    ['short', 1_250_000, '1.25M'],
    ['brief', 1_310_720, '1M'],
    ['brief', 131_072, '131k'],
    ['brief', 640, '640'],
    ['minutes', 0.04, '<0.1'],
    ['inMinutes', 26.14, '26.1 min'],
    ['inSeconds', 4.508, '4.51s'],
    ['duration', 48, '48s'],
    ['duration', 3168, '52.8m'],
    ['duration', 3960, '1.1h'],
    ['money', 0.1, '$0.1'],
    ['money', 2000, '$2k']
  ])('writes as %s: %d → %s', (format, value, text) => {
    expect(write[format](value)).toBe(text);
  });
});

describe('numberIn', () => {
  it.each([
    ['65', 65],
    ['−3', -3],
    ['$9.84', 9.84],
    ['$1,234.50', 1234.5],
    ['<$0.01', 0.01],
    ['<0.1', 0.1],
    ['79%', 0.79],
    ['131k', 131_000],
    ['1.05M', 1_050_000],
    ['48s', 48],
    ['52.8m', 3168],
    ['1.1h', 3960],
    ['404 tok/s', 404],
    ['5 models', 5]
  ])('finds the number in %s', (text, value) => {
    expect(numberIn(text)).toBeCloseTo(value, 8);
  });

  it('finds none where there is none', () => {
    expect(['', '--', 'New', 'v5.1'].map(numberIn)).toEqual([undefined, undefined, undefined, undefined]);
  });
});
