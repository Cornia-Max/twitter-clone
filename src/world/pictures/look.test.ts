import { expect, it } from 'vitest';
import { inWords, keepSight, saidWithout, shown } from './look';

const gif = {
  kind: 'gif' as const,
  url: 'https://media.tenor.com/abcAAAPo/patrick-dumb.mp4',
  alt: 'a starfish'
};

it('tells what a GIF says before what it shows, and remembers only the first', () => {
  expect(shown(gif)).toBe('a starfish (known as "patrick dumb")');
  keepSight(gif, {
    shows: 'A starfish with a bottle.',
    says: '"You are an idiot."',
    tone: 'mocking',
    from: ''
  });
  expect(shown(gif)).toBe(
    'usually sent to say "You are an idiot." (mocking). It shows: A starfish with a bottle.'
  );
  expect(inWords('nice one', [gif])).toBe('nice one [GIF: "You are an idiot."]');
});

it('describes a photo without a meaning', () => {
  const photo = { kind: 'image' as const, url: 'https://example.com/a.jpg' };
  keepSight(photo, { shows: 'A bar chart, Aug 42.', says: '', tone: '', from: '' });
  expect(shown(photo)).toBe('A bar chart, Aug 42.');
});

it('speaks up for a GIF that came alone, not for one under words', () => {
  expect(saidWithout(`[gif: IMG.gif, ${shown(gif)}]`)).toContain('"You are an idiot."');
  expect(saidWithout(`look at this [gif: ${shown(gif)}]`)).toBe('');
  expect(saidWithout('hello')).toBe('');
  expect(saidWithout()).toBe('');
});
