import { beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { draw, shown } from '@/world/pictures';
import { secrets } from '@/world/settings';
import { accountOfActor } from './accounts';
import { allPeople } from './population';
import { findGif, findGifs, illustrate, splitPicture, startPictures, withPictures } from './pictures';
import { postLine, putPosts, storedPost, writtenPost } from './posts';
import { accounts, posts, session, worldSeed } from './state';
import type { MediaItem } from '@/contracts/common';
import type { StoredPost } from './types';

vi.mock('@/mirror', () => ({ mirror: { gifs: vi.fn() } }));
vi.mock('@/world/pictures', () => ({ draw: vi.fn(), look: vi.fn(), shown: vi.fn() }));
vi.mock('@/world/pictures/look', async () => ({ shown: (await import('@/world/pictures')).shown }));

const now = Date.UTC(2026, 11, 1);
const picture: MediaItem = {
  id: 'p1',
  kind: 'image',
  url: 'vfs://pictures/works/p1.webp',
  width: 1200,
  height: 675,
  alt: 'A graph on squared paper',
  provenance: 'simulated'
};
const gif = (id: string) => ({
  id,
  url: `https://media.tenor.com/${id}.mp4`,
  thumbUrl: '',
  title: `gif ${id}`,
  width: 498,
  height: 280,
  sourceUrl: ''
});

let post: StoredPost;
beforeEach(() => {
  vi.setSystemTime(now);
  for (const slice of [accounts, posts, session]) slice.reset();
  vi.mocked(mirror.gifs).mockReset();
  vi.mocked(draw).mockReset();
  vi.mocked(shown).mockReset();
  secrets.set((s) => void (s.anthropicKey = 'test'));
  worldSeed();
  post = writtenPost({ author: accountOfActor(allPeople()[0]), text: 'We measured it.', at: now });
  post.waves = [
    { at: now, tau: HOUR, likes: 5, reposts: 0, replies: 0, quotes: 0, bookmarks: 0, views: 100 }
  ];
  putPosts([post]);
});

it('says what is on a picture wherever a post is read out', () => {
  vi.mocked(shown).mockReturnValue('a bar chart, 54.9 for DeepSeek');
  const shownPost = { ...post, media: [picture] };
  expect(withPictures(shownPost)).toBe('We measured it. [image: a bar chart, 54.9 for DeepSeek]');
  expect(postLine(shownPost)).toContain('[image: a bar chart, 54.9 for DeepSeek]');
  vi.mocked(shown).mockReturnValue(undefined);
  expect(withPictures({ text: '', media: [picture] })).toBe('[image]');
});

it('holds a post back until its picture is ready, and then lets both go out together', async () => {
  const stop = startPictures();
  let done: (item: MediaItem | null) => void = () => undefined;
  vi.mocked(draw).mockReturnValue(new Promise((resolve) => void (done = resolve)));
  illustrate(post.id, 'The graph from the report');
  expect(storedPost(post.id)?.createdAt).toBe(now + 4 * MINUTE);
  expect(storedPost(post.id)?.waves?.[0].at).toBe(now + 4 * MINUTE);
  vi.setSystemTime(now + 2000);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(draw).toHaveBeenCalledOnce());
  expect(vi.mocked(draw).mock.calls[0][0].brief).toContain('We measured it.');
  vi.setSystemTime(now + 2 * MINUTE);
  done(picture);
  await vi.waitFor(() => expect(storedPost(post.id)?.media).toEqual([picture]));
  expect(storedPost(post.id)?.createdAt).toBe(clock.now());
  for (const off of stop) off();
});

it('does not slip a picture under a post that everybody has read without one', async () => {
  const stop = startPictures();
  vi.mocked(draw).mockImplementation(async () => {
    vi.setSystemTime(now + 20 * MINUTE);
    return Promise.resolve(picture);
  });
  illustrate(post.id, 'The graph from the report');
  vi.setSystemTime(now + 2000);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(draw).toHaveBeenCalledOnce());
  await Promise.resolve();
  expect(storedPost(post.id)?.media).toEqual([]);
  expect(storedPost(post.id)?.createdAt).toBe(now + 4 * MINUTE);
  for (const off of stop) off();
});

it('separates what is written from what is shown', () => {
  expect(splitPicture('Numbers are in.\npicture: a hand-drawn curve')).toEqual({
    text: 'Numbers are in.',
    picture: 'a hand-drawn curve'
  });
  expect(splitPicture('Get the full picture today')).toEqual({ text: 'Get the full picture today' });
});

it('answers with real GIFs only, and never with a wall of them', async () => {
  vi.mocked(mirror.gifs).mockResolvedValue({ gifs: [gif('a'), gif('b')], topics: [] });
  expect(await findGif('  ')).toBeUndefined();
  expect(mirror.gifs).not.toHaveBeenCalled();
  const found = await findGifs(['yes', '', 'wow', 'lol', 'no'].map((words) => ({ gif: words })));
  expect(found.map((item) => item?.kind)).toEqual(['gif', undefined, 'gif', 'gif', undefined]);
  expect(found[0]?.provenance).toBe('mirrored');
  vi.mocked(mirror.gifs).mockResolvedValue({ gifs: [], topics: [] });
  expect(await findGif('nothing like this')).toBeUndefined();
});
