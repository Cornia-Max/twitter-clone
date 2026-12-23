import { expect, it, vi } from 'vitest';
import { mirror } from '@/mirror';
import { chooseGif, searchWords } from './choose-gif';
import { keepSight, look, shown } from './look';

const json = vi.hoisted(() => vi.fn());
vi.mock('@/brain', () => ({ brain: { json }, brainAvailable: () => true, BrainError: Error }));
vi.mock('./files', () => ({ load: async () => null }));

it('types two to four words, whatever they thought of', () => {
  expect(searchWords('slow clap')).toBe('slow clap');
  expect(searchWords('mic drop, lol')).toBe('mic drop');
  expect(searchWords('usually sent to say "I am so tired" (resigned, sad). It show')).toBe('I am so tired');
  expect(searchWords("[cat typing on a keyboard, 'works on my machine': a tester's")).toBe(
    'cat typing keyboard'
  );
  expect(searchWords('smug, deadpan: a man in a movie seat with popcorn')).toBe('smug deadpan');
  expect(searchWords('This is fine: a dog sitting in a burning room')).toBe('This is fine');
  expect(searchWords('😂')).toBe('');
});

it('never searches with a piece of what the player wrote', async () => {
  const gifs = vi.spyOn(mirror, 'gifs').mockResolvedValue({ gifs: [], topics: [] });
  await chooseGif({ words: 'wedding on saturday', means: 'x', said: 'My wedding on Saturday is off.' });
  expect(gifs).not.toHaveBeenCalled();
  await chooseGif({ words: 'sad cat', means: 'x', said: 'My wedding on Saturday is off.' });
  expect(gifs).toHaveBeenCalledWith('sad cat');
});

it('does not keep the sentence of one sender as what the GIF says to everybody', async () => {
  const url = 'https://media.tenor.com/abc/whoa-woah.mp4';
  const gif = { id: '1', url, thumbUrl: url, title: 'a man', width: 1, height: 1 };
  vi.spyOn(mirror, 'gifs').mockResolvedValue({ gifs: [gif], topics: [] } as never);
  const wish = { words: 'mind blown', means: 'agents that designed chips and wrote poetry, going to bed' };
  const picked = { pick: 1, shows: 'A man.', tone: '', from: '' };
  json.mockResolvedValueOnce({ ...picked, says: 'Agents that designed chips wrote poetry.' });
  const item = (await chooseGif(wish))!;
  expect(item.url).toBe(url);
  expect(shown(item)).not.toContain('chips');
  json.mockResolvedValueOnce({ ...picked, says: 'I did not see that coming.' });
  await chooseGif(wish);
  expect(shown(item)).toContain('"I did not see that coming."');
  // The next one who has to understand it looks at it, and from then on that holds.
  json.mockResolvedValueOnce({
    pictures: [
      {
        ...{ shows: 'A man.', people: true, from: '', sent: true, does: '', dim: false, tone: '' },
        says: 'Wow.'
      }
    ]
  });
  await look([item]);
  expect(shown(item)).toContain('"Wow."');
  keepSight(item, { ...picked, says: 'This is boring, and so is the status page.' }, true);
  expect(shown(item)).toContain('"Wow."');
});
