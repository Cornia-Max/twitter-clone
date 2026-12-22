import { describe, expect, it } from 'vitest';
import { Hearing, isNod, joinHeard, patience, withoutEcho } from './hearing';
import { sentencesOf, speakable } from './sentences';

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
  it('is not the other one coming back through the loudspeaker', () => {
    const said = 'Thanks for calling Chase, this is Dana. How can I help you today?';
    expect(withoutEcho('thanks for calling chase this is dana', said)).toBe('');
    expect(withoutEcho('thanks for calling chase this is Diana', said)).toBe('');
    expect(withoutEcho('how can I help you today hi my card is gone', said)).toBe('hi my card is gone');
    expect(withoutEcho('wait stop a second please', said)).toBe('wait stop a second please');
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
