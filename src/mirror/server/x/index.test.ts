// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { MirrorError } from '../guard';
import { getJson, request, requestOk } from '../http';
import { Provisional } from '../routes';
import { xPosts, xProfile as ask } from './index';
import type { MirrorXProfile } from '@/contracts/mirror';

vi.mock('../http');

const xProfile = async (handle: string, token?: string): Promise<MirrorXProfile | null> => {
  const answered = await ask(handle, token);
  return (answered instanceof Provisional ? answered.data : answered) as MirrorXProfile | null;
};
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
  expect(cursor).toMatch(/\.more$/);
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
  expect(cursor).toBe('r:36000000.abc');
});

it('goes on below the last page: a repost on top of the next one is not newer than what came before', async () => {
  const now = 1_790_000_000;
  const at = (id: string, seconds: number, extra: object = {}) =>
    status(id, 0, { created_timestamp: now - seconds, ...extra });
  const pages = [
    { results: [at('9', 100), at('8', 5000)], cursor: { bottom: 'two' } },
    {
      results: [
        at('5', 9000, { author: { screen_name: 'ann' }, reposted_by: { screen_name: 'daily' } }),
        at('4', 90_000)
      ],
      cursor: { bottom: 'two' }
    }
  ];
  vi.mocked(getJson).mockImplementation(async (url) => pages[url.includes('cursor=two') ? 1 : 0]);
  const first = await xPosts('daily');
  expect(first.cursor).toBe(`${(now - 5000) * 1000}.two`);
  const second = await xPosts('daily', 'posts', first.cursor);
  expect(second.posts.map((post) => post.repostOfId ?? post.id)).toEqual(['5', '4']);
  expect(second.posts[0].createdAt).toBeLessThan((now - 5000) * 1000);
  expect(second.cursor).toBeUndefined();
});

it('hands over what the replies answer, and nothing else of other people', async () => {
  vi.mocked(getJson).mockResolvedValue({
    results: [
      status('1', 10, { author: { screen_name: 'ann' } }),
      status('3', 30, { replying_to: { screen_name: 'ann', status: '1' } }),
      status('2', 20, { author: { screen_name: 'bob' } })
    ],
    cursor: { bottom: 'more' }
  });
  const { posts, parents } = await xPosts('daily', 'replies');
  expect(posts.map((post) => post.id)).toEqual(['3']);
  expect(parents?.map((post) => post.id)).toEqual(['1']);
});

it('asks again for an older page when the source is busy', async () => {
  vi.useFakeTimers();
  vi.mocked(getJson)
    .mockRejectedValueOnce(new MirrorError('status', 'answered 404', 404))
    .mockResolvedValue({ results: [status('1', 10)], cursor: null });
  const page = xPosts('daily', 'posts', '1797378194000.two');
  await vi.runAllTimersAsync();
  expect((await page).posts).toHaveLength(1);
  vi.useRealTimers();
});

it('reads the check mark, the banner and the website from the posts when every account is said not to exist', async () => {
  vi.mocked(request).mockResolvedValue({ status: 404, json: () => ({ code: 404 }) } as never);
  const author = {
    screen_name: 'SmallCloud',
    name: 'Small',
    joined: 'Tue Nov 24 10:00:00 +0000 2026',
    followers: 18,
    statuses: 138,
    banner_url: 'https://pbs.twimg.com/profile_banners/7/1',
    website: { url: 'https://small.dev/' },
    verification: { verified: true, type: 'individual' }
  };
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url.includes('/profile/smallcloud/statuses')) return { results: [status('9', 100, { author })] };
    if (url.includes('vxtwitter'))
      return { id: 7, screen_name: 'SmallCloud', followers_count: 18, tweet_count: 138 };
    throw new MirrorError('unreachable', url);
  });
  expect(await ask('smallcloud')).toMatchObject({
    verified: 'blue',
    bannerUrl: author.banner_url,
    website: 'https://small.dev/',
    followers: 18,
    latest: [{ id: '9', verified: 'blue' }]
  });
});

it('takes a post longer than 280 characters for the sign of a subscriber when nobody can say it', async () => {
  answer(() => ({}));
  const posts = (text: string): void =>
    void vi.mocked(getJson).mockImplementation(async (url) => {
      if (!url.includes('vxtwitter')) throw new MirrorError('unreachable', url);
      return { id: 8, screen_name: 'writer', latest_tweets: [{ tweetID: '1', text, date_epoch: 1 }] };
    });
  posts('Short.');
  expect((await xProfile('writer'))?.verified).toBe('none');
  posts('Long. '.repeat(60));
  expect((await xProfile('writer'))?.verified).toBe('blue');
});
