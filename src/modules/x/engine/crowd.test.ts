import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { notifications } from '@/world/comms';
import { keepSight } from '@/world/pictures/look';
import { accountById, accountOfActor, me } from './accounts';
import { alike, choicesIn, facing, momentOf, readWith, select, settle } from './crowd';
import { allPeople } from './population';
import { patchPost, putPosts, repliesTo, storedPost, viewPost, writtenPost } from './posts';
import { block, createPost, deletePost, hideReply, setWhoCanReply } from './publish';
import { notificationsFor, threadOf } from './selectors';
import { accounts, posts, xNotifications } from './state';
import { closeTestWorld, handlesIn, openTestWorld, pass, verdict, world } from './test-world';
import { showMore } from './threads';
import { audienceOfPost } from './audience';
import { planCrowd, writeCrowd } from './waves';
import type { Said } from './crowd';
import type { StoredPost } from './types';

vi.mock('@/world/pictures', () => ({
  chooseGif: vi.fn(async () => ({
    id: 'gif_1',
    kind: 'gif',
    url: 'https://media.tenor.com/1.mp4',
    provenance: 'mirrored'
  })),
  draw: vi.fn(),
  look: vi.fn(async () => {}),
  shown: vi.fn()
}));

const gif = {
  id: 'g1',
  kind: 'gif' as const,
  url: 'https://media.tenor.com/a/b.mp4',
  provenance: 'mirrored' as const
};
const say = (text: string, to = 0, rest: object = {}): Said => ({ by: 'a', to, text, appeal: 3, ...rest });
const WORDS = ['oven', 'ferry', 'socks', 'violin', 'gravel', 'lemon', 'anchor', 'candle', 'tunnel', 'pepper'];
const comment = (by: string, i: number, rest: object = {}): object => ({
  by,
  why: '',
  to: 0,
  text: `${WORDS[i % 10]} ${i}`,
  with: 'words',
  what: '',
  appeal: 4,
  kind: 'reply',
  feeling: 0,
  ...rest
});
const newcomer = (rest: object = {}): object => ({
  name: 'Bait Daily',
  handle: 'bait_daily',
  bio: '',
  is: 'lives on outrage about founders',
  voice: 'loud',
  followers: 9000,
  blue: false,
  picture: 'none',
  spam: false,
  ...rest
});

describe('choosing', () => {
  it('knows the same thought when it is said twice', () => {
    expect(alike('so who pays for this', 'so who pays for all of it')).toBe(true);
    expect(alike('that font is a crime', 'this font is a crime honestly')).toBe(true);
    expect(alike('that font is a crime', 'my landlord raised it by 12% too')).toBe(false);
    expect(alike('lol', 'lol')).toBe(true);
    expect(alike('价格太高了', '价格太高了')).toBe(true);
  });

  it('keeps most people on the post itself and drops what hangs on something dropped', () => {
    const kept = select([
      say('one thing about ovens'),
      say('one thing about ovens'),
      say('answers the double', 2),
      say('a second own thought here'),
      say('really?', 1),
      say('and another one', 1),
      say('ferries were cheaper in march'),
      say('my socks are wet')
    ]);
    expect(kept.map((one) => one?.text)).toEqual([
      'one thing about ovens',
      undefined,
      undefined,
      'a second own thought here',
      'really?',
      undefined,
      'ferries were cheaper in march',
      'my socks are wet'
    ]);
  });

  it('counts the numbers from what stood there before, and does not say that again', () => {
    const kept = select(
      [say('hey you', 2), say('old words again now')],
      [{ text: 'x' }, { text: 'y' }],
      [{ text: 'old words again now' }]
    );
    expect(kept.map((one) => one?.text)).toEqual(['hey you', undefined]);
  });

  it('reads what hangs on a comment', () => {
    const hanging = { by: 'a', to: 0, appeal: 1 };
    expect(readWith({ ...hanging, text: '', with: 'gif', what: 'slow clap' })?.what).toBe('slow clap');
    expect(readWith({ ...hanging, text: 'no way', with: 'gif', what: '' })?.what).toBe('no way');
    expect(readWith({ ...hanging, text: 'see', with: 'page', what: '' })).toBeNull();
    expect(readWith({ ...hanging, text: 'hi', with: 'words', what: 'x' })).toBeNull();
  });

  it('brings the first one within a minute and the others later and later', () => {
    const at = Array.from({ length: 10 }, (_, i) => momentOf(i, 10, 0, 2 * HOUR, true));
    expect(at[0]).toBeLessThan(MINUTE);
    expect(at.toSorted((a, b) => a - b)).toEqual(at);
  });
});

describe('under a post of the player', () => {
  beforeEach(async () => {
    await openTestWorld();
  });
  afterEach(closeTestWorld);

  const count = (post: StoredPost): number => viewPost(storedPost(post.id)!).metrics.replies;
  const mine = (text: string): StoredPost => storedPost(createPost({ text }).id)!;
  const items = (tab: 'all' | 'mentions' = 'all') => notificationsFor(me()!.id, tab, clock.now());

  it('the number is the number one can read', async () => {
    world.answer = ({ prompt }) =>
      verdict({
        replies: handlesIn(prompt)
          .slice(0, 4)
          .map((by, i) => comment(by, i))
      });
    const post = mine('the bakery on my street closed today');
    await pass(3 * DAY, 20);
    expect(repliesTo(post.id).length).toBeGreaterThan(1);
    expect(count(post)).toBe(repliesTo(post.id).length);
  });

  it('spam is put aside and announced to nobody, bait is not', async () => {
    world.answer = ({ prompt }) =>
      verdict({
        newcomers: [newcomer({ name: 'Coin Guru', handle: 'coin_guru', spam: prompt.includes('bakery') })],
        replies: [comment(handlesIn(prompt)[0], 0), comment('new_1', 1)]
      });
    const post = mine('the bakery closed');
    await pass(2 * DAY, 20);
    const { hidden, groups } = threadOf(storedPost(post.id)!);
    expect(hidden).toHaveLength(1);
    expect(groups.flat()).not.toContain(hidden[0]);
    expect(items().some(({ postId }) => postId === hidden[0])).toBe(false);
  });

  it('nobody new takes a handle that is somebody’s', () => {
    const [found] = [...settle([newcomer({ handle: 'elonmusk', name: 'Not Him' })] as never).values()];
    expect(found.actor.handles.x?.toLowerCase()).not.toBe('elonmusk');
    expect(found.actor.real).toBe(false);
    expect(accountById(found.actor.id)?.provenance).toBe('fictional');
  });

  it('GIFs come along and the shade says so', async () => {
    world.answer = ({ prompt }) =>
      verdict({ replies: [comment(handlesIn(prompt)[0], 0, { text: '', with: 'gif', what: 'slow clap' })] });
    const post = mine('I did it');
    await pass(HOUR);
    expect(repliesTo(post.id)[0].media[0].kind).toBe('gif');
    expect(notifications.get().items.find(({ title }) => title.endsWith('replied to you'))?.body).toBe('GIF');
  });

  it('whoever only showed a GIF the last time is asked for words', async () => {
    const author = accountOfActor(allPeople()[3]);
    const first = mine('I baked a pie');
    const gif = {
      id: 'g',
      kind: 'gif' as const,
      provenance: 'fictional' as const,
      url: 'https://media.example/clap.mp4',
      width: 200,
      height: 200
    };
    putPosts([writtenPost({ author, text: '', at: clock.now() - 1, replyTo: first, media: [gif] })]);
    const { lines } = await audienceOfPost(first, me()!, { count: 200 });
    const asked = lines.split('\n').filter((line) => line.includes('words this time'));
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(`@${author.handle}:`);
  });

  it('bunches that are due at the same moment know of each other', async () => {
    world.answer = async ({ task, prompt }) => {
      if (task !== 'x.crowd') return verdict();
      const people = handlesIn(prompt);
      await Promise.resolve();
      return {
        points: [],
        newcomers: [],
        comments: people.map((by, i) => ({ ...comment(by, i), kind: 'reply', feeling: 0 }))
      };
    };
    const post = mine('my grandma sells apple pie for 4 dollars');
    const order = { count: 8, at: clock.now(), over: HOUR };
    await Promise.all([
      writeCrowd(post.id, order),
      writeCrowd(post.id, order),
      writeCrowd(post.id, { ...order, lane: 'live' })
    ]);
    clock.advance(2 * DAY);
    const authors = repliesTo(post.id).map(({ authorId }) => authorId);
    expect(authors.length).toBeGreaterThan(8);
    expect(new Set(authors).size).toBe(authors.length);
  });

  it('a crowd is written in bunches, and the rest when somebody scrolls there', async () => {
    const post = mine('prices double tomorrow');
    planCrowd(post, { expected: 300, written: 8, views: 90_000, start: clock.now(), tau: 3 * HOUR });
    const bunches = pendingTasks('x.crowd');
    expect(bunches.length).toBeGreaterThanOrEqual(4);
    expect(bunches.reduce((sum, { payload }) => sum + payload.count, 0)).toBeLessThan(90);

    world.answer = ({ prompt }) =>
      verdict({
        comments: handlesIn(prompt)
          .slice(0, 8)
          .map((by, i) => comment(by, i, { text: `${by} pays` }))
      });
    clock.advance(6 * HOUR);
    const before = xNotifications.get().items.length;
    await showMore(post.id);
    const now = repliesTo(post.id);
    expect(now.length).toBeGreaterThan(5);
    expect(now.every(({ createdAt }) => createdAt > post.createdAt && createdAt < clock.now())).toBe(true);
    expect(xNotifications.get().items).toHaveLength(before);
    expect(now.filter(({ createdAt }) => createdAt > post.createdAt + 5 * MINUTE).length).toBeGreaterThan(1);

    const crowded = (replies: number): number =>
      viewPost({ ...storedPost(post.id)!, metrics: { ...post.metrics, replies } }).metrics.replies;
    expect(crowded(300)).toBe(300);
    expect(crowded(40)).toBe(now.length);
  });

  it('later ones do not repeat what stands there', async () => {
    world.answer = ({ prompt }) =>
      verdict({
        comments: handlesIn(prompt)
          .slice(0, 3)
          .map((by) => comment(by, 0, { text: 'who pays for it' }))
      });
    const post = mine('free buses');
    const order = { count: 3, at: clock.now(), over: HOUR };
    expect(await writeCrowd(post.id, order)).toBe(1);
    expect(await writeCrowd(post.id, order)).toBe(0);
  });

  it('hides a reply, and brings it back', async () => {
    const post = mine('hello');
    const author = accountOfActor(allPeople()[2]);
    const reply = writtenPost({ author, text: 'bad idea', at: clock.now() - 1, replyTo: post });
    putPosts([reply]);
    hideReply(reply.id);
    expect(threadOf(storedPost(post.id)!)).toMatchObject({ groups: [], concealed: [reply.id] });
    hideReply(reply.id);
    expect(threadOf(storedPost(post.id)!)).toMatchObject({ groups: [[reply.id]], concealed: [] });
  });

  it('whoever is blocked or no longer let in says nothing later', () => {
    const post = mine('hello');
    const [a, b] = allPeople().slice(2, 4).map(accountOfActor);
    putPosts(
      [a, b].map((author) => writtenPost({ author, text: 'soon', at: clock.now() + HOUR, replyTo: post }))
    );
    const waiting = (): number =>
      Object.values(posts.get().byId).filter(({ text }) => text === 'soon').length;
    block(a.id);
    expect(waiting()).toBe(1);
    setWhoCanReply(post.id, 'following');
    expect(waiting()).toBe(0);
    expect(storedPost(post.id)?.whoCanReply).toBe('following');
  });

  it('notifications add up to the likes, and are gone with the post and with the blocked', async () => {
    const post = mine('look at this');
    const [a, b] = allPeople()
      .slice(2, 4)
      .map((actor) => accountOfActor(actor).id);
    const at = clock.now();
    patchPost(post.id, (p) => void (p.metrics = { ...p.metrics, likes: 40, views: 4000 }));
    const line = (id: string, actorIds: string[], others: number, when: number) => ({
      id,
      accountId: me()!.id,
      kind: 'like' as const,
      postId: post.id,
      actorIds,
      others,
      at: when,
      read: false
    });
    xNotifications.set(() => ({ items: [line('2', [b], 3, at), line('1', [a], 11, at - 9 * HOUR)] }));
    const people = (): number => items().reduce((sum, n) => sum + n.actorIds.length + (n.others ?? 0), 0);
    expect(people()).toBe(40);
    block(b);
    expect(items().map(({ id }) => id)).toEqual(['1']);
    deletePost(post.id);
    expect(items()).toEqual([]);
  });

  it('reads a joke against the trouble of the same day', () => {
    const down = mine('we are down for everybody');
    const joke = mine('our interns ship that at lunch');
    expect(facing(joke)).toBe('');
    patchPost(down.id, (p) => {
      p.mood = -0.5;
      p.createdAt -= 2 * HOUR;
    });
    expect(facing(joke)).toMatch(/2 hours before this .*"we are down for everybody"/);
    patchPost(down.id, (p) => void (p.createdAt -= 9 * HOUR));
    expect(facing(joke)).toBe('');
  });

  it('tells those who quote about the bad day as well', () => {
    const down = mine('we are down for everybody');
    const joke = mine('so how is your week going');
    patchPost(down.id, (p) => {
      p.mood = -0.5;
      p.createdAt -= HOUR;
    });
    expect(facing(joke, true)).toMatch(/^Every one of these is a quote post[^]*"we are down for everybody"/);
  });

  it('answers what a GIF without words says', () => {
    keepSight(gif, { shows: 'A starfish with a bottle.', says: 'You are an idiot.', tone: '', from: '' });
    const alone = { ...mine('x'), text: '', media: [gif] };
    expect(facing(alone)).toContain('told everybody "You are an idiot."');
    expect(facing(alone, true)).toContain('told everybody "You are an idiot."');
    expect(facing({ ...alone, text: 'you' })).not.toContain('typed nothing');
  });

  it('lets nobody say the same sentence under two posts', () => {
    const [actor] = allPeople();
    putPosts([writtenPost({ author: accountOfActor(actor), text: 'the cat wins this one i guess', at: 1 })]);
    const again = [say('the cat wins this one i guess'), say('the servers do not')];
    expect(select(again, [], [], () => actor).map((one) => one?.text)).toEqual([
      undefined,
      'the servers do not'
    ]);
    expect(select(again)[0]?.text).toBe('the cat wins this one i guess');
  });

  it('copes with a world saved before all this', async () => {
    accounts.set((s) => void (s.byId[me()!.id].followers = 900));
    const post = mine('old habits');
    await pass(HOUR);
    expect(() => threadOf(storedPost(post.id)!)).not.toThrow();
  });
});

it('puts only the answers into a poll, not the question in front of them', () => {
  expect(choicesIn('is 100 pushups after no sleep real? | real | not real | depends on the form')).toEqual([
    'real',
    'not real',
    'depends on the form'
  ]);
  expect(choicesIn('yes / no')).toEqual(['yes', 'no']);
  expect(choicesIn('really? / no way')).toEqual(['really?', 'no way']);
  expect(choicesIn('team cereal at four in the morning / team sleep')).toEqual([
    'team cereal at four in',
    'team sleep'
  ]);
});
