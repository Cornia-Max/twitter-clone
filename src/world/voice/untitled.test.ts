import { beforeEach, expect, it } from 'vitest';
import { player } from '../player';
import { untitled } from './untitled';
import type { Player } from '@/contracts/identity';

beforeEach(() => player.set((s) => void (s.me = { firstName: 'Alex', lastName: 'Rivera' } as Player)));

it('never guesses whether the player is a man or a woman', () => {
  expect(untitled('Mr. Rivera, do you have a minute?')).toBe('Alex, do you have a minute?');
  expect(untitled('Good evening Mr. Rivera, it is late.')).toBe('Good evening Alex, it is late.');
  expect(untitled('Hello, Ms Rivera.')).toBe('Hello, Alex.');
  expect(untitled('Is this Mr. Alex Rivera?')).toBe('Is this Alex Rivera?');
  expect(untitled('Good morning, sir. The part is here.')).toBe('Good morning. The part is here.');
  expect(untitled('Mrs. Rivers called.')).toBe('Mrs. Rivers called.');
});

it('keeps a greeting that leaves it open', () => {
  expect(untitled('Dear Sir or Madam,\n\nThank you.')).toBe('Dear Sir or Madam,\n\nThank you.');
});

it('says it the way they asked for', () => {
  expect(untitled('Mr. Rivera, one moment.', 'It is Mr Rivera to you.')).toBe('Mr. Rivera, one moment.');
});
