import { describe, expect, it } from 'vitest';
import { asMessage, asPost, atMost, isWho, promisesFree, wrongWay } from './words';

describe('what may be shown', () => {
  it('knows an account by its handle and by its name', () => {
    const mc = { handle: 'McDonalds', name: "McDonald's" };
    for (const name of ['@McDonalds', 'mcdonalds', 'McDonald’s', "MCDONALD'S"])
      expect(isWho(name, mc)).toBe(true);
    expect(isWho('BurgerKing', mc)).toBe(false);
  });
  it('notices when the post they pay for would stand on their own account', () => {
    const offer = { who: 'BurgerKing', kind: 'paid_post', what: '', wants: '', condition: '' } as const;
    expect(
      wrongWay({ ...offer, message: 'we would pay $185 for one post on our account that mentions you' })
    ).toBe(true);
    expect(wrongWay({ ...offer, message: '$185 for one post on your account. our treat.' })).toBe(false);
  });

  it('cuts between words, or the last letter becomes a signature', () => {
    expect(atMost('so the fork was the problem. Get a spoon.', 31)).toBe('so the fork was the problem.…');
    expect(atMost('short', 31)).toBe('short');
  });

  it.each([
    'the Crunchwrap is still on the house for the bride',
    'this one is on us',
    "we'll send you a spoon",
    'dinner is our treat'
  ])('hears a present in %s', (text) => expect(promisesFree(text)).toBe(true));
  it.each([
    'Fresh, never frozen, and a spoon was always the answer.',
    'free advice: get a spoon',
    'the house always wins',
    'your alarm is still on probation'
  ])('hears none in %s', (text) => expect(promisesFree(text)).toBe(false));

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
