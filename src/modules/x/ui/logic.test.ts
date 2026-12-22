import { describe, expect, it } from 'vitest';
import { DAY, HOUR, MINUTE } from '@/kernel/clock';
import { overflowAt } from './compose/model';
import { mentionAt } from './compose/text-field';
import { parseRoute, to } from './core/routes';
import { pollTime } from './post/attachments';
import { sizedImage } from './post/media-grid';
import { sectionOf } from './shell/nav-items';
import { pageKey } from './shell/use-pages';

describe('overflowAt', () => {
  it('is undefined while the text fits', () => {
    expect(overflowAt('a'.repeat(280), 280)).toBeUndefined();
  });
  it('points at the first character that does not fit', () => {
    expect(overflowAt('a'.repeat(285), 280)).toBe(280);
  });
  it('counts a link as 23 characters whatever its length', () => {
    expect(overflowAt(`https://example.com/${'a'.repeat(400)}`, 280)).toBeUndefined();
  });
  it('never cuts an emoji in half', () => {
    const text = '\u{1F680}'.repeat(150);
    const at = overflowAt(text, 280) as number;
    expect(at % 2).toBe(0);
    expect(at).toBeLessThanOrEqual(280);
  });
});

describe('mentionAt', () => {
  it('finds the handle under the caret', () => {
    expect(mentionAt('hey @nas', 8)).toEqual({ start: 4, query: 'nas' });
  });
  it('ignores mail addresses, a finished handle and a caret inside a word', () => {
    expect(mentionAt('me@nas', 6)).toBeNull();
    expect(mentionAt('@nasa hi', 8)).toBeNull();
    expect(mentionAt('@nasa', 3)).toBeNull();
  });
});

describe('pollTime', () => {
  it('counts down and closes', () => {
    expect(pollTime(DAY, 0)).toBe('1 day left');
    expect(pollTime(5 * HOUR, 0)).toBe('5 hours left');
    expect(pollTime(MINUTE, 0)).toBe('1 minute left');
    expect(pollTime(0, 1)).toBe('Final results');
  });
});

describe('sizedImage', () => {
  it('asks X for the wanted size and leaves other pictures alone', () => {
    expect(sizedImage('https://pbs.twimg.com/media/a.jpg', 'small')).toBe(
      'https://pbs.twimg.com/media/a.jpg?name=small'
    );
    expect(sizedImage('vfs:phone:/a.png', 'small')).toBe('vfs:phone:/a.png');
  });
});

describe('pages', () => {
  const key = (path: string): string => pageKey({ path, route: parseRoute(path) });
  it('keeps a profile mounted while its tab changes', () => {
    expect(key('/NASA')).toBe(key('/nasa/with_replies'));
    expect(key('/NASA')).not.toBe(key('/esa'));
  });
  it('reads the deep links other apps use', () => {
    const route = parseRoute(
      '/compose/post?text=Hi%20there&url=https%3A%2F%2Fa.com&media=vfs:phone:/a.png,vfs:phone:/b.png'
    );
    expect(route).toMatchObject({
      screen: 'compose',
      text: 'Hi there',
      url: 'https://a.com',
      media: ['vfs:phone:/a.png', 'vfs:phone:/b.png']
    });
    expect(parseRoute('/NASA/status/20')).toMatchObject({ screen: 'post', handle: 'NASA', id: '20' });
    expect(parseRoute(to.search('from:nasa moon'))).toMatchObject({
      screen: 'search',
      query: 'from:nasa moon'
    });
  });
  it('lights up the right entry of the navigation', () => {
    expect(sectionOf('/search?q=a')).toBe('explore');
    expect(sectionOf('/i/grok')).toBe('grok');
    expect(sectionOf('/Ann', 'ann')).toBe('profile');
    expect(sectionOf('/ann/status/1', 'ann')).toBe('');
  });
});
