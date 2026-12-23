import { describe, expect, it } from 'vitest';
import { asMessage, asPost, isWho } from './words';

describe('what may be shown', () => {
  it('knows an account by its handle and by its name', () => {
    const mc = { handle: 'McDonalds', name: "McDonald's" };
    for (const name of ['@McDonalds', 'mcdonalds', 'McDonald’s', "MCDONALD'S"])
      expect(isWho(name, mc)).toBe(true);
    expect(isWho('BurgerKing', mc)).toBe(false);
  });
  it('sends letters, not notes about letters', () => {
    expect(asMessage('formal, quick, cites the steps, asks for a photo of the shoes, no promise')).toBe('');
    expect(asMessage('light, on-brand, one joke about the smoke alarm, no hard sell for you')).toBe('');
    expect(asMessage('Hi [name], sorry about your shoes, which size do you wear and where?')).toBe('');
    const letter = 'Hi, this is Dana. Sorry about the shoes. Which size are they, and when did you buy them?';
    expect(asMessage(letter)).toBe(letter);
  });
  it('ends where the joke ends, and leaves a real answer to a complaint alone', () => {
    expect(asPost('skill issue. Have a great day!')).toBe('skill issue.');
    expect(asPost('"no."')).toBe('no.');
    expect(asPost('Thanks for the order.')).toBe('Thanks for the order.');
    expect(asPost('That is on us. Let us know which store.', true)).toBe(
      'That is on us. Let us know which store.'
    );
  });
});
