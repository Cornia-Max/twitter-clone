import { beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { runDueTasks } from '@/kernel/scheduler';
import { chooseGif, draw, shown } from '@/world/pictures';
import { secrets } from '@/world/settings';
import { accountOfActor } from './accounts';
import { allPeople } from './population';
import { illustrate, makePiece, splitPicture, startPictures, wantedGifs, withPictures } from './pictures';
import { postLine, putPosts, storedPost, writtenPost } from './posts';
import { accounts, isOut, posts, session, worldSeed } from './state';
import type { MediaItem } from '@/contracts/common';
import type { StoredPost } from './types';

vi.mock('@/world/pictures', () => ({ chooseGif: vi.fn(), draw: vi.fn(), look: vi.fn(), shown: vi.fn() }));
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
const gif: MediaItem = {
  id: 'g1',
  kind: 'gif',
  url: 'https://media.tenor.com/g1.mp4',
  provenance: 'mirrored'
};

let post: StoredPost;
beforeEach(() => {
  vi.setSystemTime(now);
  for (const slice of [accounts, posts, session]) slice.reset();
  vi.mocked(chooseGif).mockReset();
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
  vi.setSystemTime(now + 2000);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(draw).toHaveBeenCalledOnce());
  expect(vi.mocked(draw).mock.calls[0][0].brief).toContain('We measured it.');
  vi.setSystemTime(now + 2 * MINUTE);
  expect(isOut(storedPost(post.id), clock.now())).toBe(false);
  done(picture);
  await vi.waitFor(() => expect(storedPost(post.id)?.media).toEqual([picture]));
  expect(isOut(storedPost(post.id), clock.now())).toBe(true);
  expect(storedPost(post.id)?.createdAt).toBe(now + 2 * MINUTE);
  expect(storedPost(post.id)?.waves?.[0].at).toBe(now + 2 * MINUTE);
  for (const off of stop) off();
});

it('keeps the picture of a post over which days are skipped, and the day it was meant for', async () => {
  const stop = startPictures();
  vi.mocked(draw).mockImplementation(async () => {
    vi.setSystemTime(now + 30 * HOUR);
    return Promise.resolve(picture);
  });
  illustrate(post.id, 'The graph from the report');
  vi.setSystemTime(now + 2000);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(storedPost(post.id)?.media).toEqual([picture]));
  expect(storedPost(post.id)?.createdAt).toBe(now);
  expect(isOut(storedPost(post.id), clock.now())).toBe(true);
  for (const off of stop) off();
});

it('lets a post go out without a picture that never gets done', async () => {
  vi.useFakeTimers({ now });
  const stop = startPictures();
  vi.mocked(draw).mockReturnValue(new Promise(() => undefined));
  illustrate(post.id, 'The graph from the report');
  vi.advanceTimersByTime(2000);
  runDueTasks(clock.now());
  await vi.advanceTimersByTimeAsync(3 * MINUTE);
  expect(isOut(storedPost(post.id), clock.now())).toBe(false);
  await vi.advanceTimersByTimeAsync(2 * MINUTE);
  expect(isOut(storedPost(post.id), clock.now())).toBe(true);
  expect(storedPost(post.id)?.media).toEqual([]);
  for (const off of stop) off();
  vi.useRealTimers();
});

it('separates what is written from what is shown', () => {
  expect(splitPicture('Numbers are in.\npicture: a hand-drawn curve')).toEqual({
    text: 'Numbers are in.',
    picture: 'a hand-drawn curve'
  });
  expect(splitPicture('Get the full picture today')).toEqual({ text: 'Get the full picture today' });
});

it('looks for a GIF that says what somebody means, and never puts up a wall of them', async () => {
  const wanted = wantedGifs(['yes', '', 'wow', 'lol', 'no'].map((words) => ({ words, means: '' })));
  expect(wanted.map((one) => one?.words)).toEqual(['yes', undefined, 'wow', 'lol', undefined]);

  const stop = startPictures();
  const silent = writtenPost({ author: accountOfActor(allPeople()[1]), text: '', at: now, replyTo: post });
  const talking = writtenPost({
    author: accountOfActor(allPeople()[2]),
    text: 'sure',
    at: now,
    replyTo: post
  });
  putPosts([silent, talking].map((one) => ({ ...one, making: true })));
  const says = { words: 'side eye', means: 'I do not believe it' };
  for (const { id } of [silent, talking]) makePiece(id, { gif: says });
  vi.mocked(chooseGif).mockResolvedValueOnce(gif).mockResolvedValueOnce(undefined);
  vi.setSystemTime(now + MINUTE);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(storedPost(talking.id)?.making).toBeUndefined());
  expect(vi.mocked(chooseGif).mock.calls[0][0]).toMatchObject(says);
  expect(storedPost(silent.id)?.media).toEqual([gif]);
  // None of them said it: the words go out alone.
  expect(storedPost(talking.id)).toMatchObject({ media: [], text: 'sure' });

  putPosts([{ ...silent, id: 'left', making: true, media: [] }]);
  makePiece('left', { gif: says });
  vi.mocked(chooseGif).mockResolvedValue(undefined);
  vi.setSystemTime(now + 2 * MINUTE);
  runDueTasks(clock.now());
  await vi.waitFor(() => expect(storedPost('left')).toBeUndefined());
  for (const off of stop) off();
});
