// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { MirrorError } from '../guard';
import { getJson, request, requestOk } from '../http';
import { xPosts, xProfile as ask } from './index';
import type { MirrorXProfile } from '@/contracts/mirror';

vi.mock('../http');

const xProfile = async (handle: string, token?: string): Promise<MirrorXProfile | null> =>
  (await ask(handle, token)) as MirrorXProfile | null;
const user = { id: '7', username: 'daily', name: 'Daily', public_metrics: { tweet_count: 900 } };
const answer = (posts: () => unknown, account: object = user) =>
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url.includes('/users/by/username/')) return { data: account };
    if (url.includes('/users/7/tweets')) return posts();
    if (url.includes('api.vxtwitter.com'))
      return {
        id: 7,
        screen_name: 'daily',
        name: 'Daily',
        latest_tweets: [{ tweetID: '1', text: 'Hello', user_screen_name: 'daily', date_epoch: 1 }]
      };
    throw new MirrorError('unreachable', url);
  });

beforeEach(() => {
  vi.mocked(request).mockRejectedValue(new MirrorError('unreachable', 'off'));
  vi.mocked(requestOk).mockRejectedValue(new MirrorError('unreachable', 'off'));
});

it('asks the public sources when X gives the account but refuses its posts', async () => {
  answer(() => {
    throw new MirrorError('status', 'api.x.com answered 429', 429);
  });
  const profile = await xProfile('daily', 'token');
  expect(profile?.via).toBe('embed');
  expect(profile?.latest.map((post) => post.text)).toEqual(['Hello']);
});

it('believes X about an account without posts or with protected ones', async () => {
  answer(() => ({}));
  expect(await xProfile('daily', 'token')).toMatchObject({ via: 'x-api', latest: [] });
  answer(
    () => {
      throw new Error('not asked');
    },
    { ...user, protected: true }
  );
  expect(await xProfile('daily', 'token')).toMatchObject({ via: 'x-api', protected: true, latest: [] });
});

const status = (id: string, hour: number, extra: object = {}) => ({
  id,
  text: `Post ${id}`,
  author: { screen_name: 'daily', name: 'Daily' },
  created_timestamp: hour * 3600,
  ...extra
});

it('places reposts between the posts around them and never before the original', async () => {
  const other = { author: { screen_name: 'ann', name: 'Ann' }, reposted_by: { screen_name: 'daily' } };
  vi.mocked(getJson).mockResolvedValue({
    results: [status('9', 100), status('5', 2, other), status('6', 97, other), status('4', 90)],
    cursor: { bottom: 'more' }
  });
  const { posts, cursor } = await xPosts('daily');
  expect(cursor).toBe('more');
  expect(posts.map((post) => post.repostOfId ?? post.id)).toEqual(['9', '5', '6', '4']);
  const times = posts.map((post) => post.createdAt / 3_600_000);
  expect(times).toEqual([...times].sort((a, b) => b - a));
  expect(times[2]).toBeGreaterThan(97);
  expect(posts[1]).toMatchObject({ handle: 'daily', repostOf: { handle: 'ann', text: 'Post 5' } });
  expect(new Set(posts.map((post) => post.id)).size).toBe(4);
});

it('takes the timeline with replies when the plain one is out of order, without the replies to others', async () => {
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (!url.includes('with_replies')) throw new MirrorError('status', 'answered 500', 500);
    return {
      results: [
        status('3', 30, { replying_to: { screen_name: 'ann', status: '1' } }),
        status('2', 20, { replying_to: { screen_name: 'Daily', status: '1' } }),
        status('1', 10)
      ],
      cursor: { bottom: 'abc' }
    };
  });
  const { posts, cursor } = await xPosts('daily');
  expect(posts.map((post) => post.id)).toEqual(['2', '1']);
  expect(cursor).toBe('r:abc');
});
