import { expect, it, vi } from 'vitest';
import { inWords, keepSight, look, saidWithout, shown, sights } from './look';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({ brain: { json }, brainAvailable: () => true, BrainError: Error }));
vi.mock('./film', () => ({ mayMove: () => false, sheetOf: async () => null, twinOf: () => null }));
vi.mock('./files', () => ({ load: async () => ({ sight: { media: 'image/webp', data: '' } }) }));

const gif = {
  kind: 'gif' as const,
  url: 'https://media.tenor.com/abcAAAPo/patrick-dumb.mp4',
  alt: 'a starfish'
};

it('tells what a GIF says and not what can be seen in it', () => {
  expect(shown(gif)).toBe('a starfish (known as "patrick dumb")');
  keepSight(gif, {
    shows: 'A starfish with a bottle.',
    says: '"You are an idiot."',
    tone: 'mocking',
    from: ''
  });
  expect(shown(gif)).toBe('usually sent to say "You are an idiot." (mocking)');
  expect(inWords('nice one', [gif])).toBe('nice one [GIF: "You are an idiot."]');
});

it('reads a meme that stands still word for word as well', () => {
  const meme = { kind: 'image' as const, url: 'https://example.com/meme.jpg' };
  keepSight(meme, { shows: 'A dog in a fire.', says: 'It is "fine".', tone: 'wry', from: '' });
  expect(shown(meme)).toBe(`usually sent to say "It is 'fine'." (wry). It shows: A dog in a fire.`);
});

it('looks once more at a GIF an older version of this world looked at', async () => {
  const old = { kind: 'gif' as const, url: 'https://media.tenor.com/oldAAAPo/patrick-dumb.mp4' };
  keepSight(old, { shows: 'A starfish.', says: 'I am fine.', tone: '', from: '' });
  sights.set((s) => void delete s.byUrl[old.url].asked);
  json.mockResolvedValueOnce({
    pictures: [
      { shows: 'x', people: false, from: '', sent: true, does: '', dim: true, says: 'I am dim.', tone: '' }
    ]
  });
  json.mockResolvedValueOnce({
    pictures: [
      { shows: 'x', people: false, from: '', sent: true, does: '', dim: true, says: 'You are dim.', tone: '' }
    ]
  });
  await look([old]);
  // A mirror that talks about its sender was misread: it is asked about a second time, and never a third.
  expect(json).toHaveBeenCalledTimes(2);
  expect(shown(old)).toBe('usually sent to say "You are dim."');
  await look([old]);
  expect(json).toHaveBeenCalledTimes(2);
});

it('asks once more when what a GIF says is only what can be seen in it', async () => {
  const mine = { kind: 'gif' as const, url: 'vfs://downloads/IMG_0412.gif' };
  const sight = {
    shows: 'A starfish with a bottle on his head.',
    people: false,
    from: '',
    sent: true,
    tone: ''
  };
  json.mockReset();
  json.mockResolvedValueOnce({
    pictures: [{ ...sight, does: 'wears a hat', dim: false, says: 'Caught wearing the bottle like a hat.' }]
  });
  json.mockResolvedValueOnce({
    pictures: [{ ...sight, does: 'calls them stupid', dim: true, says: 'You are an idiot.' }]
  });
  await look([mine]);
  expect(json).toHaveBeenCalledTimes(2);
  expect(shown(mine)).toBe('usually sent to say "You are an idiot."');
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

it('gets over a budget that ends in the middle of a look, and looks later', async () => {
  const late = { kind: 'gif' as const, url: 'https://media.tenor.com/lateAAPo/patrick-dumb.mp4' };
  json.mockRejectedValueOnce(new Error('budget'));
  await expect(look([late])).resolves.toBeUndefined();
  // Until then people go by the name it was filed under, never by a guess.
  expect(shown(late)).toContain('patrick dumb');
  expect(sights.get().byUrl[late.url]).toBeUndefined();
  const says = { people: false, from: '', sent: true, does: '', dim: true, tone: 'mocking' };
  json.mockResolvedValueOnce({ pictures: [{ ...says, shows: 'x', says: 'You are an idiot.' }] });
  await look([late]);
  expect(shown(late)).toBe('usually sent to say "You are an idiot." (mocking)');
});
