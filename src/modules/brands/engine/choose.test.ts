import { describe, expect, it } from 'vitest';
import { guestsFor, momentsPerDay, namedIn } from './choose';
import { LISTENERS } from './list';
import type { Heard } from './choose';

const heard = (text: string, more: Partial<Heard> = {}): Heard => ({
  id: `p${text.length}`,
  text,
  addressed: [],
  spoke: {},
  isReply: false,
  followers: 40,
  country: 'JM',
  at: 1_000_000_000,
  ...more
});
const names = (text: string, country?: string): string[] =>
  namedIn(text, country).map(({ handle }) => handle);
/** How often something is true for a hundred different posts. */
const often = (test: (id: string) => boolean): number =>
  Array.from({ length: 100 }, (_, i) => test(`post_${i}`)).filter(Boolean).length;

describe('who is named', () => {
  it('hears a name, a product and a plural without an @', () => {
    expect(names('My Nikes fell apart after two weeks')).toContain('Nike');
    expect(names('a Big Mac at 2am hits different')).toContain('McDonalds');
    expect(names('wendy’s fries are cold again')).toContain('Wendys');
    expect(names("Domino's or Pizza Hut?")).toEqual(['dominos', 'pizzahut']);
    expect(names('my ps5 is louder than a plane')).toContain('PlayStation');
  });
  it('does not take everyday words for a company', () => {
    expect(names('I need to target my goals and chase the dream')).toEqual([]);
    expect(names('Nothing beats a calm morning on the beach')).toEqual([]);
    expect(names('read this https://nike.com/x and ask @Nike')).toEqual([]);
  });
  it('knows brands of the country only there', () => {
    expect(names('Digicel is down again', 'JM')).toContain('digicelJamaica');
    expect(names('Digicel is down again', 'DE')).toEqual([]);
  });
});

describe('who comes', () => {
  it('nearly always the one that is named, hardly ever the one that never answers', () => {
    const with_ = (handle: string) => (id: string) =>
      guestsFor(heard('hey you', { id, addressed: [handle] }), []).some((one) => one.handle === handle);
    expect(often(with_('Wendys'))).toBe(100);
    expect(often(with_('Apple'))).toBeLessThan(8);
  });
  it('nobody for a dull post', () => {
    expect(often((id) => guestsFor(heard('Good morning. Nice weather today.', { id }), []).length > 0)).toBe(
      0
    );
  });
  it('somebody unasked when it fits, until the day is full', () => {
    const post = 'We are opening an office and hiring: 500 new jobs in Ohio by summer';
    expect(often((id) => guestsFor(heard(post, { id }), []).length > 0)).toBeGreaterThan(70);
    const full = Array.from({ length: momentsPerDay(40) }, () => ({ at: 999_999_000, handle: 'Wendys' }));
    expect(often((id) => guestsFor(heard(post, { id }), full).length > 0)).toBe(0);
  });
  it('loses interest in a long talk', () => {
    const at = (n: number) => (id: string) =>
      guestsFor(
        heard('and another thing', { id, addressed: ['Wendys'], spoke: { wendys: n }, isReply: true }),
        []
      ).length > 0;
    expect(often(at(1))).toBe(100);
    expect(often(at(6))).toBeLessThan(25);
  });
  it('finds the same people when the post is read again', () => {
    const post = heard('The new burger place is terrible, going back to Burger King');
    expect(guestsFor(post, [])).toEqual(guestsFor(post, []));
  });
});

it('lists everybody once, with a name of X', () => {
  expect(LISTENERS.length).toBeGreaterThan(200);
  expect(LISTENERS.every(({ handle }) => /^\w{1,15}$/.test(handle))).toBe(true);
});
