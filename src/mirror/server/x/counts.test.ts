// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MirrorError } from '../guard';
import { getJson, request, requestOk, requestPage } from '../http';
import { belongs, handlesInWikidata, handlesOn, xCounts, xFind } from './counts';
import type { MirrorXProfile } from '@/contracts/mirror';

vi.mock('../http');

const people: Record<string, object> = {
  acmecloud: { name: 'Acme', followers_count: 18, tweet_count: 138, description: 'GPUs at https://acme.dev' },
  acme: { name: 'Gilles Acme', followers_count: 171, tweet_count: 9 },
  acmeold: { name: 'Acme', followers_count: 0, tweet_count: 0 },
  famous: { name: 'Ada Star', followers_count: 90_000, tweet_count: 9 },
  namesake: { name: 'Bob Star', followers_count: 40, tweet_count: 9 }
};
let site = '';
let down = false;

beforeEach(() => {
  site = '';
  down = false;
  vi.mocked(request).mockRejectedValue(new MirrorError('unreachable', 'off'));
  vi.mocked(requestOk).mockRejectedValue(new MirrorError('unreachable', 'off'));
  vi.mocked(requestPage).mockImplementation(async () => ({ status: 200, text: () => site }) as never);
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (down) throw new MirrorError('status', 'busy', 429);
    if (url.includes('wikidata')) return { search: [] };
    const handle = /([^/=]+)$/.exec(url)![1].toLowerCase();
    if (url.includes('vxtwitter') && people[handle])
      return { id: 1, screen_name: handle, following_count: 1, ...people[handle] };
    throw new MirrorError('status', 'no user', 404);
  });
});

describe('whose account', () => {
  it('reads links to accounts, not to share buttons or posts', () => {
    expect(
      handlesOn(
        `<a href="https://x.com/AcmeCloud">X</a> <a href='https://twitter.com/intent/tweet?x=1'>share</a>
         {"url":"https:\\/\\/twitter.com\\/AcmeCloud"} <a href="https://x.com/other/status/1">post</a>`
      )
    ).toEqual(['acmecloud']);
  });

  it('takes from Wikidata what is in use, of the one with that website', () => {
    const claim = (value: string, more = {}): object => ({ mainsnak: { datavalue: { value } }, ...more });
    const entities = {
      Q1: {
        claims: {
          P856: [claim('https://www.acme.dev/')],
          P2002: [claim('old', { qualifiers: { P582: [] } }), claim('b'), claim('a', { rank: 'preferred' })]
        }
      },
      Q2: { claims: { P856: [claim('https://acme.org')], P2002: [claim('wrong')] } }
    };
    expect(handlesInWikidata({ entities }, 'acme.dev')).toEqual(['a', 'b']);
  });

  it('believes a website or the same name, not a similar one', () => {
    const profile = { name: 'Acme Cloud', bio: '', website: undefined } as MirrorXProfile;
    expect(belongs(profile, 'Acme')).toBe(false);
    expect(belongs(profile, 'Acme', 'acme.dev', true)).toBe(true);
    expect(belongs({ ...profile, website: 'https://docs.acme.dev' }, 'Other', 'acme.dev')).toBe(true);
    expect(belongs({ ...profile, name: 'Acme, Inc.' }, 'Acme')).toBe(true);
  });

  it('finds the account the website links to, whatever was guessed', async () => {
    site = '<a href="https://x.com/acmecloud">';
    expect((await xFind('Acme', 'acme.dev', ['acme'])).profile).toMatchObject({
      handle: 'acmecloud',
      followers: 18
    });
  });

  it('says none when every guess is somebody else, and nothing when nobody answers', async () => {
    expect(await xFind('Acme', 'acme.dev', ['acme', 'acmeold'])).toEqual({ profile: null });
    down = true;
    await expect(xFind('Fresh', 'fresh.dev', ['fresh'])).rejects.toThrow();
  });

  it('is sure without a company site that turns programs away', async () => {
    vi.mocked(requestPage).mockRejectedValue(new MirrorError('unreachable', 'go away'));
    expect(await xFind('Acme', 'acme.dev', ['acme'])).toEqual({ profile: null });
  });

  it('does not take a namesake for somebody known', async () => {
    expect((await xFind('Ada Star', '', ['famous'])).profile?.handle).toBe('famous');
    expect((await xFind('Bob Star', '', ['namesake'])).profile).toBeNull();
  });
});

it('answers for many at once and keeps apart who is missing and who could not be asked', async () => {
  expect(await xCounts(['acmecloud', 'nobody'])).toMatchObject({
    profiles: [{ handle: 'acmecloud', followers: 18, posts: 138 }]
  });
  down = true;
  const { profiles, missing } = await xCounts(['acmecloud', 'unasked']);
  expect(profiles).toHaveLength(1);
  expect(missing).toEqual([]);
});

it('takes the check mark from the posts when the source that knows it denies everybody', async () => {
  vi.mocked(request).mockResolvedValue({ status: 404, json: () => ({}) } as never);
  vi.mocked(getJson).mockImplementation(async (url) => {
    if (url.includes('/profile/tinylab/statuses'))
      return {
        results: [
          {
            id: '1',
            author: {
              screen_name: 'TinyLab',
              joined: 'Tue Nov 24 10:00:00 +0000 2026',
              followers: 17,
              verification: { verified: true, type: 'organization' }
            }
          }
        ]
      };
    if (url.includes('vxtwitter'))
      return { id: 1, screen_name: 'TinyLab', followers_count: 18, tweet_count: 5 };
    throw new MirrorError('status', 'no', 404);
  });
  expect((await xCounts(['tinylab'])).profiles).toMatchObject([{ verified: 'gold', followers: 18 }]);
});
