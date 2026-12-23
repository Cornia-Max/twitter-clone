import { expect, it } from 'vitest';
import { closest, slips } from './spelling';

const meant = (typed: string): string[] =>
  closest(typed, ['Kingston', 'Mandeville', 'New York', 'Berlin', 'Bern', 'London', 'São Paulo'], (n) => n);

it('knows what was meant', () => {
  expect(meant('mandevile')).toEqual(['Mandeville']);
  expect(meant('kingstn')).toEqual(['Kingston']);
  expect(meant('new yrok')).toEqual(['New York']);
  expect(meant('sao pualo')).toEqual(['São Paulo']);
  expect(meant('berln')[0]).toBe('Berlin');
  expect(meant('londno')).toEqual(['London']);
  expect(meant('mandevi')).toEqual(['Mandeville']);
  expect(meant('zzzzzz')).toEqual([]);
  expect(slips('yrok', 'york')).toBe(1);
});
