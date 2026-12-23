import { describe, expect, it } from 'vitest';
import { HOUR, MINUTE } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { led } from './chain';
import { catches, inShort } from './knows';
import { buzz } from './state';
import { isAbout } from './talk';
import { paced, travels, usually } from './speed';
import type { Subject } from './talk';

describe('how fast news travels', () => {
  it('is as fast as it is big', () => {
    expect(usually(0.7, 'x')).toBeLessThanOrEqual(MINUTE);
    expect(usually(0.7, 'hn')).toBeLessThanOrEqual(10 * MINUTE);
    expect(usually(0.7, 'tradePress')).toBeLessThanOrEqual(30 * MINUTE);
    expect(usually(0.7, 'press')).toBeLessThanOrEqual(HOUR);
    expect(usually(0.7, 'street')).toBeLessThanOrEqual(6 * HOUR);
    expect(usually(0.05, 'concerned')).toBeGreaterThan(5 * HOUR);
  });
  it('never gets around when it is small', () => {
    expect(travels(0.05, 'street')).toBeNull();
    expect(travels(0.05, 'press')).toBeNull();
  });
  it('keeps the order of who hears first', () => {
    const order = (['x', 'readers', 'hn', 'press', 'street'] as const).map((ear) => usually(0.5, ear) ?? 0);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
  it('follows the pace the player has chosen, and keeps the real one without', () => {
    expect(paced(3 * HOUR, null)).toBe(3 * HOUR);
    expect(paced(3 * HOUR, MINUTE)).toBeLessThan(25 * MINUTE);
    expect(paced(10 * MINUTE, 0)).toBeLessThan(2 * MINUTE);
    expect(paced(20_000, MINUTE)).toBe(20_000);
  });
  it('takes longer to take something back than to say it', () => {
    const said = 'Northwind closes its free tier';
    const back = 'Northwind was wrong about its free tier and takes it back';
    expect(usually(catches(0.5, back), 'hn')).toBeGreaterThan(2 * (usually(catches(0.5, said), 'hn') ?? 0));
  });
  it('gets shorter on the way', () => {
    const told = inShort(
      'Northwind closes its free tier. Paying customers keep their price until March (https://a.b).'
    );
    expect(told).toMatch(/^Northwind closes its free tier \(/);
    expect(told).not.toContain('March');
  });
  it('differs from one to the next', () => {
    expect(travels(0.5, 'hn', rng('a'))).not.toBe(travels(0.5, 'hn', rng('b')));
  });
});

const subject: Subject = {
  host: 'tidewell.com',
  path: '/pricing',
  words: ['The monthly plan now costs $49 instead of $19'],
  names: ['Tidewell'],
  news: [],
  since: 1000
};
describe('whether somebody speaks about a page', () => {
  it('knows its address, but not that of another page', () => {
    expect(isAbout('look at tidewell.com/pricing', 0, subject)).toBe(true);
    expect(isAbout('look at tidewell.com', 0, subject)).toBe(true);
    expect(isAbout('look at tidewell.com/about', 0, subject)).toBe(false);
  });
  it('knows what changed on it, from when it changed', () => {
    const said = 'Tidewell monthly plan went from $19 to $49, unreal';
    expect(isAbout(said, 2000, subject)).toBe(true);
    expect(isAbout(said, -100_000, subject)).toBe(false);
    expect(isAbout('Tidewell is a nice name for a boat', 2000, subject)).toBe(false);
  });
});

it('puts a stop between the subject of a letter and its first line', () => {
  led('cause-of-letter', 'somebody', 'To: Anthropic\nSubject: Austin work\n\nAlex, what may be said?');
  led('cause-of-letter', 'somebody', 'Subject: Really?\n\nYes.');
  const texts = buzz.get().links.flatMap(({ cause, text }) => (cause === 'cause-of-letter' ? text : []));
  expect(texts).toEqual(['Really? Yes.', 'Austin work. Alex, what may be said?']);
});
