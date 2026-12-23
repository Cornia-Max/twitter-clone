import { expect, it } from 'vitest';
import { nextMorning } from './time-ahead';

const morningAfter = (day: number, hour: number, minute = 0): string => {
  const at = new Date(nextMorning(new Date(2026, 11, day, hour, minute).getTime()));
  return `${at.getDate()} ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
};

it('is always the morning that comes next', () => {
  expect(morningAfter(23, 23)).toBe('24 7:00');
  expect(morningAfter(24, 2)).toBe('24 7:00');
  expect(morningAfter(23, 5, 37)).toBe('23 7:00');
  expect(morningAfter(23, 7)).toBe('24 7:00');
  expect(morningAfter(31, 12)).toBe('1 7:00');
});
