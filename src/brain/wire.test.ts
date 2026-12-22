import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { clean, recase, turnsOf, whole } from './wire';

describe('texts on their way to the API', () => {
  it('lose half an emoji, and nothing else', () => {
    expect(whole('Congrats 🎉🎉'.slice(0, 10))).toBe('Congrats ');
    expect(whole('Congrats 🎉 👩‍💻 é 漢')).toBe('Congrats 🎉 👩‍💻 é 漢');
    const cut = '🎉'.slice(0, 1);
    expect(
      clean({ a: [`x${cut}`, 1, null], data: { b: `y${cut}` }, source: { data: `raw${cut}` }, c: undefined })
    ).toEqual({ a: ['x', 1, null], data: { b: 'y' }, source: { data: `raw${cut}` }, c: undefined });
  });

  it('begin with the user and have no empty turns', () => {
    const user = (content: string) => ({ role: 'user' as const, content });
    const claude = (content: string) => ({ role: 'assistant' as const, content });
    expect(turnsOf([claude('Hello!'), user('hi'), claude(''), user('hello?')])).toEqual([
      user('hi'),
      user('hello?')
    ]);
    expect(turnsOf([claude('Hello!')])).toEqual([]);
    expect(turnsOf()).toEqual([]);
  });
});

describe('answers with other capitals', () => {
  const Verdict = z.object({
    mood: z.enum(['polite no', 'Yes']),
    list: z.array(z.object({ does: z.enum(['reply', 'ignore']).nullable() }))
  });
  const read = (answer: unknown): unknown => {
    const first = Verdict.safeParse(answer);
    if (first.success) return first.data;
    return recase(answer, first.error.issues) ? Verdict.parse(answer) : null;
  };

  it('are put right, also inside of lists and unions', () => {
    expect(read({ mood: 'Polite No', list: [{ does: 'Ignore' }, { does: null }] })).toEqual({
      mood: 'polite no',
      list: [{ does: 'ignore' }, { does: null }]
    });
  });
  it('stay wrong when they say something else', () => {
    expect(read({ mood: 'maybe', list: [] })).toBeNull();
    expect(read({ mood: 4, list: 'none' })).toBeNull();
  });
});
