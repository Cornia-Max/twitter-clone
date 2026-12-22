import { describe, expect, it } from 'vitest';
import { Hearing, isNod, joinHeard, ownWords, patience } from './hearing';
import { sentencesOf, speakable } from './sentences';
import type { Air } from './hearing';

const guess = (text: string, final = false): { text: string; final: boolean } => ({ text, final });

describe('what the microphone understood', () => {
  it('is one text out of the pieces of a desktop browser', () => {
    expect(joinHeard([guess('hello there', true), guess(' how are you', true)])).toBe(
      'hello there how are you'
    );
  });
  it('is not said three times on Android', () => {
    expect(
      joinHeard([
        guess('hello', true),
        guess('hello how', true),
        guess('hello how are', true),
        guess('hello how are you', true)
      ])
    ).toBe('hello how are you');
    expect(joinHeard([guess('I need', true), guess('I need a car', true), guess('and a driver', true)])).toBe(
      'I need a car and a driver'
    );
  });
  it('hands words over once', () => {
    const hearing = new Hearing();
    hearing.hear([guess('my card was stolen')]);
    expect(hearing.take()).toBe('my card was stolen');
    hearing.hear([guess('My card was stolen.', true)]);
    expect(hearing.text).toBe('');
    hearing.hear([guess('My card was stolen.', true), guess('yesterday')]);
    expect(hearing.text).toBe('yesterday');
  });
  it('loses nothing when the browser starts over in the middle of a sentence', () => {
    const hearing = new Hearing();
    hearing.hear([guess('I would like to')]);
    hearing.restart();
    expect(hearing.text).toBe('I would like to');
    hearing.hear([guess('cancel my order')]);
    expect(hearing.text).toBe('I would like to cancel my order');
  });
  it('takes a late correction for what it is, not for another sentence', () => {
    for (const [first, later] of [
      ['I wanna come over today', 'I want to come over today'],
      ["I'm gonna pay it tomorrow", "I'm going to pay it tomorrow"],
      ['yes', 'Yeah.'],
      ['it was five hundred dollars', 'It was $500']
    ]) {
      const hearing = new Hearing();
      hearing.hear([guess(first)]);
      hearing.take();
      hearing.hear([guess(later, true)]);
      expect(hearing.text, later).toBe('');
      hearing.hear([guess(later, true), guess('and one more thing')]);
      expect(hearing.text).toBe('and one more thing');
    }
  });
  it('knows a nod from an interruption', () => {
    for (const nod of ['yeah', 'Mm-hm.', 'okay, right', 'uh huh']) expect(isNod(nod), nod).toBe(true);
    for (const more of ['no', 'yeah but wait', 'stop', 'okay so listen'])
      expect(isNod(more), more).toBe(false);
  });
  it('waits longer when a sentence is not finished', () => {
    expect(patience('I called because', false)).toBeGreaterThan(1200);
    expect(patience('My number is 876 555', false)).toBeGreaterThan(1000);
    expect(patience('I lost my card.', true)).toBeLessThan(500);
    expect(patience('I lost my card', false)).toBeLessThan(800);
    // A question may end in a word after which a sentence would go on.
    for (const asked of ['what is it for', 'who are you', 'so where are you at'])
      expect(patience(asked, true), asked).toBeLessThan(700);
  });
});

describe('the other side, coming back through the loudspeaker', () => {
  const chase = 'Thanks for calling Chase, this is Dana. How can I help you today?';
  const own = (heard: string, said: string, air: Partial<Air> = {}): string =>
    ownWords(heard, { said, quiet: 0, echoes: 'unknown', ...air }).own;

  it('is not the player', () => {
    expect(own('thanks', 'Thanks for')).toBe('');
    expect(own('thanks for calling', 'Thanks for calling Chase, this')).toBe('');
    expect(own('thanks for calling chase this is dana', chase)).toBe('');
    expect(own('thanks for calling chase this is Diana how can I help', chase)).toBe('');
    expect(
      own('thanks for calling chase this is Dana how can I help you to day', chase, { quiet: 600 })
    ).toBe('');
    // After three sentences the first one still is an echo.
    expect(
      own(
        'thank you for calling this call may be recorded please hold',
        'Thank you for calling. This call may be recorded. Please hold the line.'
      )
    ).toBe('');
  });
  it('does not swallow what the player says over it', () => {
    expect(
      own(`thanks for calling chase this is dana how can I help you today hi my card is gone`, chase)
    ).toBe('hi my card is gone');
    expect(own('wait stop a second please', chase)).toBe('wait stop a second please');
    const menu =
      'Thank you for calling. For billing and payments, press 1. For lost or stolen cards, press 2. To speak with a representative, press 0. To hear';
    for (const echoes of ['unknown', 'yes', 'no'] as const) {
      expect(own('billing and payments', menu, { echoes }), echoes).toBe('billing and payments');
      expect(own('I lost my card', menu, { echoes })).toBe('I lost my card');
    }
  });
  it('does not swallow an answer that repeats words of the question', () => {
    for (const [question, answer] of [
      ['Cash or card?', 'card'],
      ['Do you want me to block the card or just the one charge?', 'just the one charge'],
      ['Is it the checking or the savings account?', 'the savings account'],
      ['Is this about the couch?', 'the couch yes'],
      ['Can I get your last name?', 'Rivera'],
      ['So you want to cancel the order?', 'cancel the order please'],
      ['Should I call you back tomorrow or Friday?', 'Friday'],
      ['Is that a yes or a no?', 'no'],
      ['Did you say Alex?', 'Alex'],
      ['Your name is Alex Rivera, right?', 'Alex Rivera'],
      ['So is this about the couch then?', 'yes it is']
    ])
      for (const quiet of [350, 700, 1200])
        expect(own(answer, question, { quiet, settled: true }), `${answer} ${quiet}`).toBe(answer);
  });
  it('is not the player either when the browser takes the rest of it out', () => {
    const said = 'Thank you for calling. This call';
    expect(own('thank you', said, { settled: true })).toBe('');
    expect(own('thank', 'Thank you for', { settled: true })).toBe('');
  });
  it('is never looked for where nothing comes back', () => {
    expect(own('hello', 'Hello?', { echoes: 'no', quiet: 300 })).toBe('hello');
    expect(own('cash', 'Cash or card?', { echoes: 'no', quiet: 200 })).toBe('cash');
  });
  it('is recognised beyond doubt by a whole run of words', () => {
    const air = { said: chase, quiet: 0, echoes: 'no' } as const;
    expect(ownWords('thanks for calling chase this is dana how can', air).echo).toBe(true);
    expect(ownWords('the savings account', { ...air, said: 'Checking or the savings account?' }).echo).toBe(
      false
    );
  });
});

describe('sentences', () => {
  it('are said as soon as they are whole', () => {
    expect(sentencesOf('Yeah, hi. What do you')).toEqual({ ready: ['Yeah, hi.'], rest: 'What do you' });
    expect(sentencesOf('Yeah, hi.').ready).toEqual([]);
    expect(sentencesOf('Yeah, hi.', true).ready).toEqual(['Yeah, hi.']);
    expect(sentencesOf('wait', true).ready).toEqual(['wait']);
  });
  it('do not end in a price or a title', () => {
    expect(sentencesOf('It is $2.50 a month. Dr. Webb said so. ok', true).ready).toEqual([
      'It is $2.50 a month.',
      'Dr. Webb said so.',
      'ok'
    ]);
  });
  it('contain nothing that cannot be said', () => {
    expect(speakable('*sighs* Fine. [pause] **You** win 😀')).toBe('Fine. You win');
  });
});
