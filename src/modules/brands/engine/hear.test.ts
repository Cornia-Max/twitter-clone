import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { brain } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { provide, tryService } from '@/kernel/services';
import { getActor, rememberActor } from '@/world/actors';
import { partners, talkWith } from '@/world/partners';
import { persona } from '@/world/personas';
import { arrive, giftPowers, unsent } from './gifts';
import { hear } from './hear';
import { lapse, makeOffer, offerRoom, openBid } from './offers';
import { brands } from './state';
import type { DealsService } from '@/contracts/agreements';
import type { Present } from './card';
import type { Room } from './offers';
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

const say = (moves: object[], offer: object | null = null, more: object = {}): void => {
  vi.spyOn(brain, 'json').mockImplementation((async () => {
    asked++;
    return { point: '', complaint: false, silence: 'none', support: null, moves, offer, ...more };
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

  it('makes a company of whoever X took for a person, for lack of a golden badge', async () => {
    rememberActor({ ...getActor(wendys.id)!, kind: 'public_figure' });
    write('@Wendys my smoke alarm wants a job at your place');
    say([reply('Wendys', 'Tell it to apply.')]);
    await hear(post.id, clock.now());
    expect(getActor(wendys.id)?.kind).toBe('org');
  });

  it('asks nobody everybody knows for proof', async () => {
    write('@Wendys fries now come out twice as fast');
    say([
      reply('Wendys', 'We will wait for the numbers before we clap.'),
      reply('Wendys', 'Fast is what we call a nap.', { does: 'quote' })
    ]);
    await hear(post.id, clock.now());
    expect(asked).toBe(1);
    expect(came.map(({ text }) => text)).toEqual(['Fast is what we call a nap.']);

    came.length = asked = 0;
    write('@Wendys fries now come out three times as fast');
    say([reply('Wendys', 'Show the timings and we will believe it.')]);
    await hear(post.id, clock.now());
    expect([asked, came.length]).toEqual([2, 0]);
  });

  it('promises nothing free in public that nobody sends', async () => {
    // Somebody else has made an offer today, so nobody has anything to give away.
    brands.set((s) => {
      s.offers.push({ actorId: 'x', handle: 'x', at: clock.now(), until: clock.now() + 1 });
    });
    write('@Wendys I proposed in your drive thru');
    say([
      reply('Wendys', 'The chili is on the house for the bride.'),
      reply('Wendys', 'She said yes to the chili. You were there.', { does: 'quote' })
    ]);
    await hear(post.id, clock.now());
    expect(asked).toBe(2);
    expect(came.map(({ text }) => text)).toEqual(['She said yes to the chili. You were there.']);
  });

  it('may take a joke back that went wrong, but only their own', async () => {
    write('@Wendys that was my grandmother’s recipe. She died on Sunday.');
    const joke = {
      ...post,
      id: 'joke',
      authorId: wendys.id,
      text: 'Your grandmother called. She wants a Baconator.'
    };
    post = { ...post, replyToId: joke.id };
    const x = tryService('social')!;
    const single = x.post;
    x.post = (id: string) => (id === joke.id ? joke : single(id));
    say([
      reply('Wendys', '', { does: 'delete' }),
      reply('Wendys', 'That was not okay from us. We are sorry about your grandmother.')
    ]);
    await hear(post.id, clock.now());
    expect(came.map(({ does, toPostId }) => [does, toPostId])).toEqual([
      ['delete', 'joke'],
      ['reply', undefined]
    ]);

    came.length = 0;
    write('@Wendys hello there, how is the weather with you?');
    say([reply('Wendys', '', { does: 'delete' }), reply('Wendys', 'Square.')]);
    await hear(post.id, clock.now());
    expect(came.map(({ does }) => does)).toEqual(['reply']);
  });

  it('is asked about once more when the one who is due was left out', async () => {
    write('hey @Wendys my smoke alarm loves you');
    say([]);
    await hear(post.id, clock.now());
    expect(asked).toBe(2);
    write('@Wendys my smoke alarm misses you');
    say([], null, { silence: 'grief' });
    await hear(post.id, clock.now());
    expect(asked).toBe(1 + 2);
  });

  it('waits when the company cannot be looked up, and gives up at the end', async () => {
    write('@SomeCompany where is my order');
    say([]);
    expect(await hear(post.id, clock.now())).toBe(false);
    expect(await hear(post.id, clock.now(), 20 * 60_000)).toBe(true);
    expect(asked).toBe(0);
  });

  const support = {
    who: "Wendy's",
    about: 'the wrong order',
    message:
      'Hi, sorry about your order. Which store was it, and what did you get instead? We want to fix it.'
  };
  it('gets a complaint looked at: they write, and can send a new one', async () => {
    write('@Wendys my order was wrong again');
    say([reply('Wendys', 'that is on us. which store?')], null, { complaint: true, support });
    await hear(post.id, clock.now());
    expect(strangers).toEqual([{ actorId: wendys.id, text: support.message }]);
    expect(brands.get().gifts[0]).toMatchObject({
      amends: true,
      actorId: wendys.id,
      what: 'the wrong order'
    });
  });

  it('never delivers a note on how to write, nor support for a joke', async () => {
    write('@Wendys my order was wrong again');
    const note = 'formal, quick, cites the steps, asks for the order number, no promise of money';
    say([reply('Wendys', 'which store?')], null, {
      complaint: true,
      support: { ...support, message: note }
    });
    await hear(post.id, clock.now());
    write('@Wendys my smoke alarm is your biggest fan');
    say([reply('Wendys', 'it has taste')], null, { complaint: false, support });
    await hear(post.id, clock.now());
    expect(strangers).toEqual([]);
    expect(brands.get().gifts).toEqual([]);
  });

  it('is answered by the company also when Claude writes its name and not its handle', async () => {
    write('hey @Wendys my smoke alarm loves you');
    say([reply('Wendy’s', 'it has taste. Have a good one!')]);
    await hear(post.id, clock.now());
    expect(came.map(({ handle, text }) => [handle, text])).toEqual([['Wendys', 'it has taste.']]);
  });

  it('looks again for the one it names before others answer in their place', async () => {
    const social = tryService('social')!;
    const { lookup } = social;
    social.lookup = () => Promise.resolve(null);
    const { account: known } = social;
    social.account = (id: string) => (id === 'me' ? me : undefined);
    write('hey @Wendys my smoke alarm loves you');
    say([reply('Wendys', 'it has taste')]);
    expect(await hear(post.id, clock.now())).toBe(false);
    expect(asked).toBe(0);
    Object.assign(social, { lookup, account: known });
    expect(await hear(post.id, clock.now(), 60_000)).toBe(true);
    expect(asked).toBe(1);
  });
});

describe('an offer', () => {
  const offer = {
    who: 'Wendys',
    kind: 'paid_post',
    what: 'your smoke alarm and our chili',
    wants: 'One post that mentions @Wendys by Friday',
    condition: 'no other burger chain for 30 days',
    message: 'We want the smoke alarm in our ads. Would you do $100 for one post about our chili this week?'
  };
  /** Which post brings an offer is chance, but always the same chance for the same post. */
  const untilOffered = async (what: object): Promise<void> => {
    say([reply('Wendys', 'check your DMs')], what);
    for (let i = 1; i < 200 && !brands.get().offers.length; i++) {
      write(`hey @Wendys number ${i} ${'burger '.repeat(i)}`);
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

  it('speaks to the player of what it wants, not about them', async () => {
    const shown: string[] = [];
    bus.on('brand.offered', ({ wants }) => void shown.push(wants));
    await untilOffered({ ...offer, wants: "a post on the player's own account that mentions @Wendys" });
    expect(shown).toEqual(['A post on your own account that mentions @Wendys']);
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

  /** A room as the code opens it, without waiting for luck. */
  const makes = (kind: Room['kind'], more: Partial<Room> = {}): void =>
    makeOffer(
      { ...offer, kind, what: 'a chili for the smoke alarm', wants: '' },
      {
        maker: { handle: 'Wendys', why: 'named', turn: 1, account: wendys, actor: getActor(wendys.id)! },
        kind,
        ...more
      },
      me,
      'p1',
      'my smoke alarm',
      clock.now()
    );

  it('of something free ends with a parcel, once, and the box is called what is in it', async () => {
    const delivered: string[] = [];
    bus.on('order.delivered', ({ items }) => void delivered.push(items[0].title));
    makes('food');
    const wendy = getActor(wendys.id)!;
    const [power] = giftPowers(wendy);
    expect(power.id).toBe('send_present');
    await power.run({ text: 'two chilis and a Frosty, 14 Hope Road, Kingston' });
    const [gift] = brands.get().gifts;
    expect(gift.arrivesAt! - clock.now()).toBeLessThan(3600_000);
    expect(giftPowers(wendy)).toEqual([]);
    arrive(gift.id, gift.arrivesAt!);
    expect(delivered).toEqual(['two chilis and a Frosty (from Wendy’s)']);
  });

  it('of something free is not talked away once they know where to', () => {
    makes('food');
    const at = clock.now() + 60_000;
    const says = (text: string) => [{ from: 'player' as const, text, at }];
    const wrong = (text: string, does: string[] = []) =>
      unsent(wendys.id, ['Address noted. The team will confirm the order.'], does, says(text));
    for (const where of [
      'Alex, 118 Maple Street, Austin, blue door',
      'Hauptstraße 5 in Berlin, bei Rivera',
      'the front desk of the Pegasus hotel'
    ])
      expect(wrong(where)).toContain('send_present');
    expect(wrong('118 Maple Street, Austin', ['send_present'])).toBeUndefined();
    expect(wrong('wait, is this real?')).toBeUndefined();
    expect(unsent('somebody_else', ['Hi'], [], says('118 Maple Street'))).toBeUndefined();
  });

  it('of credits books them where they count', async () => {
    const booked: object[] = [];
    provide('deals', {
      grantCredits: (input: object) => {
        booked.push(input);
        return 'done';
      },
      creditsWaitAt: (provider: string) => (provider === 'openai' ? 'OpenAI' : undefined)
    } as unknown as DealsService);
    makes('credits', { provider: 'openai', budget: { openingCents: 250_00, limitCents: 250_00 } });
    const [power] = giftPowers(getActor(wendys.id)!);
    // Whoever gives them must not claim they are on an account that does not exist.
    expect(power.what).toContain('as soon as they sign in to OpenAI');
    await power.run({ text: 'for your launch' });
    expect(booked).toEqual([expect.objectContaining({ provider: 'openai', amountCents: 250_00 })]);
    expect(brands.get().gifts[0].arrivedAt).toBeDefined();
  });
});

describe('how often somebody offers something', () => {
  const at0 = 1_800_000_000_000;
  const guest = (handle: string, line: string, why: Present['why'] = 'named'): Present =>
    ({
      handle,
      why,
      turn: 1,
      listener: { handle, name: handle, line, words: [] },
      account: account(handle),
      actor: { ...getActor(wendys.id)!, id: `x_${handle}`, name: handle }
    }) as Present;
  const room = (id: string, author: XAccount, here: Present[], now: number, text = 'a post'): Room | null =>
    offerRoom({ postId: id, text, author, here, turn: 1, now });

  it('is special: one or two in a week of ten posts that name a brand', () => {
    const weeks = Array.from({ length: 60 }, (_, week) => {
      brands.reset();
      brands.set((s) => void s.offers.push({ actorId: 'old', handle: 'Old', at: 0, until: 1 }));
      let made = 0;
      for (let i = 0; i < 10; i++) {
        const at = at0 + i * 0.7 * 86_400_000;
        const handle = `Brand${i}`;
        if (!room(`w${week}_${i}`, me, [guest(handle, 'fast food')], at)) continue;
        made++;
        brands.set((s) => void s.offers.push({ actorId: handle, handle, at, until: at + 1 }));
      }
      return made;
    });
    expect(Math.max(...weeks)).toBeLessThanOrEqual(2);
    const mean = weeks.reduce((a, b) => a + b, 0) / weeks.length;
    expect(mean).toBeGreaterThan(0.5);
    expect(mean).toBeLessThan(1.6);
  });

  it('never asks a giant to post for money, and no opponent asks at all', () => {
    const giant = account('AnthropicAI', { id: 'a', companyId: 'co:anthropic.com', followers: 2_000_000 });
    const kinds = Array.from({ length: 200 }, (_, i) =>
      room(`g${i}`, giant, [guest('Nike', 'sportswear and fashion')], at0)
    );
    const made = kinds.flatMap((one) => (one ? [one] : []));
    expect(made.length).toBeGreaterThan(20);
    expect(made.every(({ kind, budget }) => kind === 'business' && budget!.limitCents >= 25_000_00)).toBe(
      true
    );
    expect(
      Array.from({ length: 200 }, (_, i) => room(`o${i}`, giant, [guest('OpenAI', 'ai labs')], at0)).every(
        (one) => !one
      )
    ).toBe(true);
    expect(
      Array.from({ length: 200 }, (_, i) => room(`c${i}`, giant, [guest('claudeai', 'ai labs')], at0)).every(
        (one) => !one
      )
    ).toBe(true);
  });

  it('a rival that hears of the price puts more on the table', () => {
    brands.set(
      (s) =>
        void s.offers.push({
          actorId: wendys.id,
          handle: 'Wendys',
          at: at0,
          until: at0 + 9e8,
          openingCents: 100_00
        })
    );
    const text = '@Wendys offered me $100 for a post';
    const bid = openBid(['Wendys'], text, at0 + 1);
    expect(bid).toMatchObject({ cents: 100_00, said: '$100' });
    // The sum stands in a private message: nobody else knows it until the player says it.
    expect(openBid(['Wendys'], '@Wendys sent me an offer', at0 + 1)?.said).toBeUndefined();
    const made = offerRoom({
      postId: 'b',
      text,
      author: me,
      here: [guest('Wendys', 'fast food'), guest('BurgerKing', 'fast food', 'rival')],
      turn: 1,
      bid,
      now: at0 + 1
    });
    expect(made?.maker.handle).toBe('BurgerKing');
    expect(made!.budget!.openingCents).toBeGreaterThan(100_00);
  });

  it('gives credits to somebody who has just launched', () => {
    const made = Array.from({ length: 40 }, (_, i) =>
      room(
        `l${i}`,
        me,
        [guest('OpenAI', 'ai labs', 'passing')],
        at0,
        'I just launched my startup: receipts for freelancers'
      )
    ).filter(Boolean);
    expect(made.length).toBeGreaterThan(25);
    expect(made[0]).toMatchObject({ kind: 'credits', provider: 'openai' });
  });
});
