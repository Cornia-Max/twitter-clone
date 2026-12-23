import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { provide } from '@/kernel/services';
import { rememberActor } from '@/world/actors';
import { partners, talkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { giftPowers } from './gifts';
import { hear } from './hear';
import { lapse } from './offers';
import { brands } from './state';
import type { SocialService, XAccount, XPost } from '@/contracts/social';

const account = (handle: string, more: Partial<XAccount> = {}): XAccount => ({
  id: `x_${handle.toLowerCase()}`,
  actorId: `x_${handle.toLowerCase()}`,
  handle,
  name: handle,
  bio: '',
  avatarUrl: '',
  joinedAt: 0,
  followers: 3_000_000,
  following: 0,
  posts: 1,
  verified: 'gold',
  provenance: 'mirrored',
  ...more
});
const me = account('alex', {
  id: 'me',
  actorId: undefined,
  isPlayer: true,
  followers: 12,
  provenance: 'player'
});
const wendys = account('Wendys');

const came: Parameters<SocialService['comeBy']>[0][] = [];
const strangers: { actorId: string; text: string }[] = [];
let post: XPost;
let asked = 0;

const say = (moves: object[], offer: object | null = null): void => {
  vi.spyOn(brain, 'json').mockImplementation((async () => {
    asked++;
    return { moves, offer };
  }) as typeof brain.json);
};
const reply = (who: string, text: string, more: object = {}): object => ({
  who,
  does: 'reply',
  to: 'post',
  text,
  picture: '',
  minutes: 2,
  feeling: 2,
  remembers: '',
  write: '',
  ...more
});

function write(text: string): void {
  post = {
    id: `p_${text.length}_${asked}`,
    authorId: 'me',
    text,
    createdAt: clock.now(),
    media: [],
    rootId: 'r',
    metrics: { likes: 0, reposts: 0, replies: 0, quotes: 0, bookmarks: 0, views: 0 },
    provenance: 'player',
    viewer: {},
    whoCanReply: 'everyone',
    status: 'live'
  };
}

beforeEach(() => {
  brands.reset();
  partners.reset();
  came.length = strangers.length = asked = 0;
  rememberActor({
    ...persona('wendys'),
    id: wendys.id,
    kind: 'org',
    name: 'Wendy’s',
    real: true,
    simulatable: true,
    handles: { x: 'Wendys' }
  });
  provide('social', {
    post: (id: string) => (id === post.id ? post : undefined),
    account: (id: string) => [me, wendys].find((one) => one.id === id || one.handle === id),
    lookup: (handle: string) => Promise.resolve(handle === 'Wendys' ? wendys : null),
    mine: () => [me],
    postWorth: () => ({ views: 0, low: 0, high: 0 }),
    comeBy: (input: Parameters<SocialService['comeBy']>[0]) => {
      came.push(input);
      return `said_${came.length}`;
    }
  } as unknown as SocialService);
  bus.on('x.stranger', ({ actorId, text }) => void strangers.push({ actorId, text }));
});
afterEach(() => {
  bus.clear();
  vi.restoreAllMocks();
});

describe('a post of the player', () => {
  it('is answered by whoever it names, once, and at a moment close by', async () => {
    write('hey @Wendys my smoke alarm loves you');
    say([reply('@wendys', '"it has taste"'), reply('Wendys', 'twice'), reply('Pepsi', 'was never there')]);
    expect(await hear(post.id, clock.now())).toBe(true);
    expect(came.map(({ handle, text }) => [handle, text])).toEqual([['Wendys', 'it has taste']]);
    expect(came[0].at - clock.now()).toBeLessThanOrEqual(3 * 60_000);
    await hear(post.id, clock.now());
    expect(asked).toBe(1);
  });

  it('asks nobody about nothing', async () => {
    write('Good morning. Nice weather today.');
    say([]);
    await hear(post.id, clock.now());
    expect(asked).toBe(0);
  });

  it('waits when the company cannot be looked up, and gives up at the end', async () => {
    write('@SomeCompany where is my order');
    say([]);
    expect(await hear(post.id, clock.now())).toBe(false);
    expect(await hear(post.id, clock.now(), true)).toBe(true);
    expect(asked).toBe(0);
  });

  it('gets a complaint looked at: they write, and can send a new one', async () => {
    write('@Wendys my order was wrong again');
    say([reply('Wendys', 'that is on us. which store?', { write: 'Which store was it, and when?' })]);
    await hear(post.id, clock.now());
    expect(strangers).toEqual([{ actorId: wendys.id, text: 'Which store was it, and when?' }]);
    expect(brands.get().gifts[0]).toMatchObject({ amends: true, actorId: wendys.id });
  });
});

describe('an offer', () => {
  const offer = {
    who: 'Wendys',
    kind: 'paid_post',
    what: 'your smoke alarm and our chili',
    wants: 'One post that mentions @Wendys by Friday',
    condition: 'no other burger chain for 30 days',
    message: 'We want the smoke alarm. $100 for one post?'
  };
  /** Which post brings an offer is chance, but always the same chance for the same post. */
  const untilOffered = async (what: object): Promise<void> => {
    say([reply('Wendys', 'check your DMs')], what);
    for (let i = 1; i < 40 && !brands.get().offers.length; i++) {
      write(`hey @Wendys ${'burger '.repeat(i)}`);
      await hear(post.id, clock.now());
    }
    expect(brands.get().offers).toHaveLength(1);
  };

  it('for money is a talk they know the end of, with a limit above what they say', async () => {
    const shown: number[] = [];
    bus.on('brand.offered', ({ openingCents = 0 }) => void shown.push(openingCents));
    await untilOffered(offer);
    const [{ limitCents = 0 }] = brands.get().offers;
    expect(shown[0]).toBeGreaterThan(0);
    expect(limitCents).toBeGreaterThan(shown[0]);
    expect(strangers).toHaveLength(1);
    expect(talkWith(wendys.id)?.view?.text).toContain('no other burger chain');
  });

  it('never comes while the player has the switch for brand deals off', async () => {
    provide('x.offers', { open: () => false });
    say([reply('Wendys', 'that is bold. check your DMs')], offer);
    for (let i = 1; i < 12; i++) {
      write(`hey @Wendys ${'burger '.repeat(i)}`);
      await hear(post.id, clock.now());
    }
    provide('x.offers', { open: () => true });
    expect(came.length).toBeGreaterThan(0);
    expect(brands.get().offers).toHaveLength(0);
  });

  it('that nobody was asked for is not announced in public either', async () => {
    provide('x.offers', { open: () => false });
    say([reply('Wendys', 'bold of you. check your DMs')], offer);
    write('hey @Wendys sponsor my smoke alarm');
    await hear(post.id, clock.now());
    provide('x.offers', { open: () => true });
    expect(came.map(({ text }) => text)).toEqual(['bold of you.']);
    expect(strangers).toHaveLength(0);
  });

  it('is taken back when nobody answers for a week', async () => {
    await untilOffered(offer);
    const { openedAt } = talkWith(wendys.id)!;
    lapse(wendys.id, openedAt, openedAt + 7 * 24 * 3600_000);
    expect(talkWith(wendys.id)?.over?.by).toBe('them');
  });

  it('of something free ends with a parcel, once', async () => {
    await untilOffered({ ...offer, kind: 'food', what: 'a chili for the smoke alarm', wants: '' });
    const wendy = { ...persona('wendys'), id: wendys.id, real: true };
    const [power] = giftPowers(wendy);
    expect(power.id).toBe('send_present');
    await power.run({ text: 'a chili, 14 Hope Road, Kingston' });
    expect(brands.get().gifts[0].arrivesAt! - clock.now()).toBeLessThan(3600_000);
    expect(giftPowers(wendy)).toEqual([]);
  });
});
