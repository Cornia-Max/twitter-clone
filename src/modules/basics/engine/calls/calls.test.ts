import { describe, expect, it } from 'vitest';
import { heardOf } from '@/world/voice';
import { menuChoice } from './calls';

const MENU = ['card and account questions', 'payments and transfers', 'loans and mortgages'].map((label) => ({
  label
}));

describe('a phone menu that listens', () => {
  it('knows its own words, also when they are not said exactly', () => {
    expect(menuChoice(MENU, 'um cards please')).toBe(0);
    expect(menuChoice(MENU, "it's about a payment")).toBe(1);
    expect(menuChoice(MENU, 'mortgage')).toBe(2);
  });
  it('takes numbers as people say them', () => {
    expect(menuChoice(MENU, 'two')).toBe('2');
    expect(menuChoice(MENU, 'press 3')).toBe('3');
  });
  it('lets a caller out to a person', () => {
    expect(menuChoice(MENU, 'can I speak to a representative')).toBe('0');
    expect(menuChoice(MENU, 'say that again')).toBe('*');
    expect(menuChoice(MENU, 'the weather is lovely')).toBeNull();
  });
});

it('writes down only what was heard, in whole words', () => {
  expect(heardOf('We write about what breaks', 14)).toBe('We write about');
  expect(heardOf('We write about what breaks', 16)).toBe('We write about what');
  expect(heardOf('Hello?', 6)).toBe('Hello?');
  expect(heardOf('Hello?', 2)).toBe('Hello?');
});
