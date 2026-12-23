import { describe, expect, it } from 'vitest';
import { guestsFor, momentsPerDay, namedIn } from './choose';
import { companiesNamed, LISTENERS, opponentsOf, sameHouse } from './list';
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
  it('people of the trade, when the head of a known company speaks for it and names no subject', () => {
    const count = (text: string, own?: string[]) =>
      often((id) => guestsFor(heard(text, { id, ...(own && { own }) }), []).some(({ speaks }) => speaks));
    const posts = ['We will never sell your data. Ever.', 'Sorry. We broke it, and we fixed it.'];
    for (const post of posts) {
      expect(count(post, ['AnthropicAI'])).toBeGreaterThan(85);
      expect(count(post)).toBeLessThan(5);
    }
    expect(count('Good morning. Nice weather today.', ['AnthropicAI'])).toBeLessThan(5);
  });
  it('nobody for a dull post', () => {
    expect(often((id) => guestsFor(heard('Good morning. Nice weather today.', { id }), []).length > 0)).toBe(
      0
    );
  });
  it('somebody unasked when it fits, until the day is full', () => {
    const post = 'We are opening an office and hiring: 500 new jobs in Ohio by summer';
    expect(often((id) => guestsFor(heard(post, { id }), []).length > 0)).toBeGreaterThan(70);
    const full = Array.from({ length: momentsPerDay(40) }, (_, i) => ({
      at: 999_999_000 + i,
      handle: 'Wendys'
    }));
    expect(often((id) => guestsFor(heard(post, { id }), full).length > 0)).toBe(0);
  });
  it('has Trump speak about American jobs more often than anybody else, and somebody always', () => {
    const post = 'We are opening an office and hiring: 500 new jobs in Ohio by summer';
    const comes = (test: (one: ReturnType<typeof guestsFor>[number]) => boolean): number =>
      often((id) => guestsFor(heard(post, { id }), []).some(test));
    expect(comes(({ handle }) => handle === 'realDonaldTrump')).toBeGreaterThan(65);
    expect(comes(({ speaks }) => !!speaks)).toBeGreaterThan(80);
  });
  it('nobody twice: a president the player turned to answers by himself', () => {
    const post = 'We are hiring 500 people in Ohio. mr president with respect, what changes for us';
    const guests = Array.from({ length: 100 }, (_, i) =>
      guestsFor(heard(post, { id: `q${i}`, answering: ['realDonaldTrump'] }), [])
    ).flat();
    expect(guests.some(({ handle }) => handle === 'realDonaldTrump')).toBe(false);
    expect(guests.some(({ speaks, why }) => speaks && why === 'passing')).toBe(false);
  });
  it('a natural rival, not any firm of the same drawer, and nobody of the same house', () => {
    const rivals = (text: string): string[] => [
      ...new Set(
        Array.from({ length: 100 }, (_, i) => guestsFor(heard(text, { id: `r${i}` }), []))
          .flat()
          .filter(({ why }) => why === 'rival')
          .map(({ handle }) => handle)
      )
    ];
    expect(rivals('McDonald’s fries are cold again').sort()).toEqual(['BurgerKing', 'Wendys']);
    expect(rivals('my Nikes fell apart')).not.toContain('Converse');
    expect(opponentsOf('KLM').some(({ handle }) => handle === 'Grubhub')).toBe(false);
    expect(sameHouse('AnthropicAI', 'claudeai')).toBe(true);
    const own = guestsFor(heard('Claude is hiring people who love AI', { author: 'AnthropicAI' }), []);
    expect(own.some(({ handle }) => ['claudeai', 'AnthropicAI', 'DarioAmodei'].includes(handle))).toBe(false);
  });

  it('knows whose accounts the player runs also when they write under their own name', () => {
    const guests = guestsFor(heard('Claude is hiring people who love AI', { own: ['AnthropicAI'] }), []);
    expect(guests.some(({ handle, why }) => handle === 'DarioAmodei' && why === 'passing')).toBe(false);
    expect(guests.filter(({ handle }) => handle === 'claudeai').every(({ why }) => why === 'house')).toBe(
      true
    );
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
  // A name in one of the groups that nobody carries would silently never come.
  expect(LISTENERS.filter(({ manner }) => manner).length).toBeGreaterThan(60);
});

it('finds a company by the first letters, for the field in which one is picked', () => {
  expect(companiesNamed('duo')[0]?.handle.toLowerCase()).toBe('duolingo');
  expect(companiesNamed('Burger').map(({ handle }) => handle)).toContain('BurgerKing');
  expect(companiesNamed('  ')).toEqual([]);
});

it('names only people of the list as rivals, houses and characters', () => {
  // A handle that changed in one place and not in the other would silently never come.
  for (const { handle } of LISTENERS)
    for (const other of opponentsOf(handle)) expect(opponentsOf(other.handle)).not.toEqual([]);
});
