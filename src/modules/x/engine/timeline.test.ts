import { beforeEach, expect, it, vi } from 'vitest';
import { HOUR } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { saveProfile } from './accounts';
import { importPosts } from './posts';
import { profilePosts } from './selectors';
import { accounts, posts, prunePosts, reach, session } from './state';
import { openTimeline, readOn, startTimeline } from './timeline';
import type { MirrorXPage, MirrorXPost, MirrorXProfile } from '@/contracts/mirror';

vi.mock('@/mirror', () => ({ mirror: { xPosts: vi.fn() } }));

const start = Date.UTC(2026, 11, 1);
/** Posts are named by their age in hours. */
const post = (age: number, extra: Partial<MirrorXPost> = {}): MirrorXPost => ({
  id: `${9000 - age}`,
  handle: 'daily',
  name: 'Daily',
  avatarUrl: '',
  text: `Post ${age}`,
  createdAt: start - age * HOUR,
  likes: 1,
  reposts: 0,
  replies: 0,
  media: [],
  sourceUrl: `https://x.com/daily/status/${9000 - age}`,
  ...extra
});
const page = (ages: number[], cursor?: string): MirrorXPage => ({
  posts: ages.map((age) => post(age)),
  cursor
});
const ages = (id: string, tab: 'posts' | 'replies' = 'posts'): number[] =>
  profilePosts(id, tab).map((one) => 9000 - Number(one));
const older = (cursor: string, age: number) => ({ cursor, than: start - age * HOUR });
const asked = (): (string | undefined)[] =>
  vi.mocked(mirror.xPosts).mock.calls.map(([, options]) => options?.cursor);

let id = '';
beforeEach(() => {
  vi.setSystemTime(start);
  for (const slice of [accounts, posts, reach, session]) slice.reset();
  vi.mocked(mirror.xPosts).mockReset();
  id = saveProfile({
    handle: 'daily',
    id: '7',
    name: 'Daily',
    bio: '',
    avatarUrl: '',
    followers: 9,
    following: 1,
    posts: 900,
    joinedAt: 0,
    verified: 'none',
    protected: false,
    sourceUrl: 'https://x.com/daily',
    via: 'embed',
    latest: []
  } satisfies MirrorXProfile).id;
});

it('shows no post from further down before the ones above it are there', async () => {
  importPosts([post(1), post(2), post(50)]);
  startTimeline(id, older('two', 2), 0);
  expect(ages(id)).toEqual([1, 2]);
  vi.mocked(mirror.xPosts).mockResolvedValueOnce(page([20, 30], 'three'));
  await readOn(id, 'posts');
  expect(ages(id)).toEqual([1, 2, 20, 30]);
  vi.mocked(mirror.xPosts).mockResolvedValueOnce(page([50, 60]));
  await readOn(id, 'posts');
  expect(ages(id)).toEqual([1, 2, 20, 30, 50, 60]);
  await readOn(id, 'posts');
  expect(asked()).toEqual(['two', 'three']);
});

it('goes on through pages that hold nothing for the tab', async () => {
  importPosts([post(1)]);
  startTimeline(id, older('two', 1), 0);
  vi.mocked(mirror.xPosts)
    .mockResolvedValueOnce(page([], 'three'))
    .mockResolvedValueOnce(page([9], 'four'));
  await readOn(id, 'posts');
  expect(ages(id)).toEqual([1, 9]);
});

it('says when X does not answer, and takes up where it was', async () => {
  importPosts([post(1)]);
  startTimeline(id, older('two', 1), 0);
  vi.mocked(mirror.xPosts).mockResolvedValueOnce({ posts: [], failed: true });
  await readOn(id, 'posts');
  expect(Object.values(session.get().trouble)).toHaveLength(1);
  vi.mocked(mirror.xPosts).mockResolvedValueOnce(page([5]));
  await readOn(id, 'posts');
  expect(Object.values(session.get().trouble).filter(Boolean)).toHaveLength(0);
  expect(asked()).toEqual(['two', 'two']);
});

it('keeps what was read when the profile is read again, unless posts would be missing in between', () => {
  importPosts([post(10), post(20), post(30)]);
  startTimeline(id, older('deep', 30), 0);
  importPosts([post(5), post(10)]);
  startTimeline(id, older('two', 10), start - 10 * HOUR);
  expect(ages(id)).toEqual([5, 10, 20, 30]);
  importPosts([post(1), post(2)]);
  startTimeline(id, older('new', 2), start - 5 * HOUR);
  expect(ages(id)).toEqual([1, 2]);
});

it('reads replies on their own, with what they answer', async () => {
  importPosts([post(1), post(8)]);
  startTimeline(id, older('two', 8), 0);
  vi.mocked(mirror.xPosts).mockResolvedValueOnce({
    posts: [post(1), post(3, { replyToId: '777', replyToHandle: 'ann' })],
    parents: [post(4, { id: '777', handle: 'ann', name: 'Ann' })],
    cursor: 'r'
  });
  openTimeline(id, 'replies');
  await vi.waitFor(() => expect(ages(id, 'replies')).toEqual([1, 3]));
  expect(posts.get().byId['777'].text).toBe('Post 4');
  expect(ages(id)).toEqual([1, 8]);
});

it('does not clear away what the player scrolls through', () => {
  importPosts(Array.from({ length: 30 }, (_, i) => post(i + 100)));
  importPosts(Array.from({ length: 30 }, (_, i) => post(i, { id: `${100 + i}`, handle: 'other' })));
  startTimeline(id, older('deep', 200), 0);
  const kept = Object.values(prunePosts(posts.get().byId, 40)).filter(({ authorId }) => authorId === id);
  expect(kept).toHaveLength(30);
});
