import { expect, it } from 'vitest';
import { searchCatalogue } from './catalogue';
import { matches, parseQuery } from './query';
import { spelledRight } from './search';
import { isMisspelt } from './spelling';

it('understands a slip of the finger, not another word', () => {
  for (const [typed, name] of [
    ['antropic', 'Anthropic'],
    ['anthorpic', 'Anthropic'],
    ['antrop', 'Anthropic'],
    ['elon mask', 'Elon Musk'],
    ['nvida', 'NVIDIA'],
    ['taylor swfit', 'Taylor Swift']
  ])
    expect(isMisspelt(typed, name), typed).toBe(true);
  for (const [typed, name] of [
    ['simple', 'Snapple'],
    ['cereal', 'Vercel'],
    ['puppy', 'Pupperoni'],
    ['nash', 'NASA'],
    ['anthropic', 'Anthropic']
  ])
    expect(isMisspelt(typed, name), typed).toBe(false);
});

it('finds the well-known account behind it, after everything that is spelled that way', () => {
  expect(searchCatalogue('antropic')[0]?.handle).toBe('AnthropicAI');
  expect(searchCatalogue('anthropic')[0]?.handle).toBe('AnthropicAI');
  expect(spelledRight('antropic')).toBe('Anthropic');
  expect(spelledRight('elon mask')).toBe('Elon Musk');
  expect(spelledRight('ample')).toBeUndefined();
  expect(spelledRight('anthropic')).toBeUndefined();
  expect(spelledRight('from:antropic')).toBeUndefined();
  expect(spelledRight('my puppy ate a cactus')).toBeUndefined();
});

it('finds words where they begin, and handles anywhere', () => {
  const post = (text: string, handle = 'somebody') => ({
    ...{ text, handle, createdAt: 0, likes: 0, reposts: 0, mediaKinds: [] },
    ...{ hasLink: false, isReply: false, verified: false }
  });
  const finds = (query: string, text: string, handle?: string): boolean =>
    matches(parseQuery(query), post(text, handle));
  expect(finds('apple pie', 'Apple pies for 4 dollars')).toBe(true);
  expect(finds('apple pie', 'tensors are copied to Apple silicon')).toBe(false);
  expect(finds('trump', 'Golden Age', 'realDonaldTrump')).toBe(true);
  expect(finds('地震', '今朝の地震')).toBe(true);
});
