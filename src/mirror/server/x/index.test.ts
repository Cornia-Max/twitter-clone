// @vitest-environment node
import { beforeEach, expect, it, vi } from 'vitest';
import { MirrorError } from '../guard';
import { getJson, request, requestOk } from '../http';
import { xProfile } from './index';

vi.mock('../http');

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
