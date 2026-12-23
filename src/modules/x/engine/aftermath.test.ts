import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { createAccount, signOut, switchAccount } from '@/world/accounts';
import { findActor, getActor, rememberActor } from '@/world/actors';
import { openAccount } from '@/world/money';
import { accountOfActor, findAccount, me, saveProfile } from './accounts';
import { phraseOf, postAs, sameEvent, tell } from './ambient';
import { sendMessage, startConversation } from './dms';
import { extendFeed, feedOf, refillFeed, showPending } from './feed';
import { appealCase, casesAgainst, fileReport } from './moderation';
import { allPeople, pickCast } from './population';
import { importPosts, putPosts, repliesTo, storedPost, viewPost, writtenPost } from './posts';
import { openProfile } from './profiles';
import { boost, createPost, deletePost, follow } from './publish';
import { accounts, dms, drafts, life, moderation, posts, tidy, xNotifications } from './state';
import {
  closeTestWorld,
  handlesIn,
  openTestWorld,
  pass,
  profile,
  reopen,
  verdict,
  world
} from './test-world';
import { enliven } from './threads';
import { worldTrends } from './trends';
import { chaos } from '@/kernel/rng';
import type { Actor } from '@/contracts/actors';
import type { MirrorXPost } from '@/contracts/mirror';
import type { XMessage } from '@/contracts/social';
import type { StoredPost } from './types';

beforeEach(() => openTestWorld());
afterEach(closeTestWorld);

const never = (): Promise<never> => new Promise(() => undefined);
const refuse = (): never => {
  throw new BrainError('refused', 'no');
};
const settled = (): Promise<unknown> => new Promise((resolve) => setTimeout(resolve, 0));
const somebody = (): Actor =>
  allPeople().find((p) => accountOfActor(p).dms === 'open' && p.reach < 300) as Actor;
const chat = (patch: object = {}): object => ({
  decision: 'reply',
  delayMinutes: 5,
  messages: ['yes'],
  reaction: null,
  memory: null,
  sentimentDelta: 0,
  actions: [],
  ...patch
});
/** A chat somebody has answered in before, so they read what comes next. */
function friend(): { accountId: string; toId: string; theirs: () => XMessage[] } {
  const account = accountOfActor(somebody());
  const accountId = me()!.id;
  const { id } = startConversation(accountId, account.id);
  const at = clock.now() - DAY;
  dms.set((s) => {
    s.messages.push({
      id: 'first',
      conversationId: id,
      fromId: account.id,
      text: 'hello',
      at,
      reactions: []
    });
  });
  vi.spyOn(chaos, 'chance').mockReturnValue(true);
  return {
    accountId,
    toId: account.id,
    theirs: () => dms.get().messages.filter((m) => m.fromId === account.id && m.id !== 'first')
  };
}

describe('a tab closed while Claude is thinking', () => {
  it('does not cost a post its reactions', async () => {
    const post = createPost({ text: 'hello world' });
    world.answer = never;
    await pass(MINUTE);
    const next = await reopen();
    await next.pass(MINUTE);
    const { storedPost: found } = await import('./posts');
    expect(found(post.id)?.judgedAt).toBeDefined();
    next.closeTestWorld();
  });

  it('does not lose a message, a report or an appeal', async () => {
    const { theirs: _, ...to } = friend();
    const accountId = to.accountId;
    const [reported, appealed] = ['one', 'two'].map((text) => createPost({ text }).id);
    await pass(MINUTE);
    const guilty = { verdicts: [{ case: 'case_1', rule: 'abuse', severity: 2, explanation: 'Insult.' }] };
    world.answer = ({ task }) => (task === 'x.moderation' ? guilty : verdict());
    const appeal = fileReport({ postId: appealed, accountId, byId: 'p_x', reason: 'abuse' }).id;
    await pass(2 * DAY);
    world.answer = never;
    expect(appealCase(appeal, 'It was a quote.').ok).toBe(true);
    const report = fileReport({ postId: reported, accountId, byId: 'p_x', reason: 'abuse' }).id;
    await sendMessage({ ...to, text: 'are you there' });
    await pass(3 * DAY);

    const next = await reopen();
    next.world.answer = ({ task, prompt }) =>
      task !== 'x.moderation' ? chat() : prompt.includes('<appeal>') ? { overturn: true } : guilty;
    const { chaos: dice } = await import('@/kernel/rng');
    vi.spyOn(dice, 'chance').mockReturnValue(true);
    await next.pass(HOUR);
    const state = await import('./state');
    expect(state.dms.get().messages.map((m) => m.text)).toEqual(['hello', 'are you there', 'yes']);
    expect(state.moderation.get().cases[report].status).toBe('decided');
    expect(state.posts.get().byId[appealed].status).toBe('live');
    next.closeTestWorld();
  });
});

describe('questions Claude does not answer', () => {
  it('asks once for what is refused, three times for what comes back broken', async () => {
    const { theirs: _, ...to } = friend();
    const asked = vi.fn();
    world.answer = ({ task }) => {
      if (task !== 'converse.x_dm') return verdict();
      asked();
      return refuse();
    };
    await sendMessage({ ...to, text: 'hi' });
    await pass(DAY, 60);
    expect(asked).toHaveBeenCalledTimes(1);

    asked.mockClear();
    world.answer = ({ task }) => {
      if (task !== 'converse.x_dm') return verdict();
      asked();
      throw new BrainError('bad_output', 'broken');
    };
    await sendMessage({ ...to, text: 'hi' });
    await pass(DAY, 60);
    expect(asked).toHaveBeenCalledTimes(3);
  });

  it('keeps waiting while there is no budget', async () => {
    const { theirs, ...to } = friend();
    world.answer = () => {
      throw new BrainError('budget', 'empty');
    };
    await sendMessage({ ...to, text: 'hi' });
    await pass(3 * DAY, 60);
    world.answer = () => chat();
    await pass(2 * HOUR);
    expect(theirs()).toHaveLength(1);
  });

  it('judges the other reports when one of them can not be judged', async () => {
    const accountId = me()!.id;
    const [good, bad] = ['fine', 'POISON'].map((text) => {
      const post = createPost({ text });
      return fileReport({ postId: post.id, accountId, byId: 'p_x', reason: 'abuse' });
    });
    const asked = vi.fn();
    world.answer = ({ task, prompt }) => {
      if (task !== 'x.moderation') return verdict();
      asked();
      if (prompt.includes('POISON')) return refuse();
      return { verdicts: [{ case: 'case_1', rule: 'none', severity: 0, explanation: 'Allowed.' }] };
    };
    await pass(4 * DAY, 60);
    await pass(HOUR);
    expect(moderation.get().cases[good.id].decision?.explanation).toBe('Allowed.');
    expect(moderation.get().cases[bad.id].decision?.sanction).toBe('limited');
    expect(asked.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('does not pay again for a refused thread or profile while it stays open', async () => {
    const account = accountOfActor(allPeople()[4]);
    const post = writtenPost({ author: account, text: 'something', at: clock.now() - HOUR });
    putPosts([{ ...post, metrics: { ...post.metrics, replies: 5 } }]);
    const asked = vi.fn(refuse);
    world.answer = asked;
    for (let i = 0; i < 4; i++) {
      await enliven(post.id);
      clock.advance(5 * MINUTE);
    }
    expect(asked).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 4; i++) {
      await openProfile(account.handle);
      clock.advance(5 * MINUTE);
    }
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('lets a story go after two days', async () => {
    vi.spyOn(chaos, 'float').mockImplementation((min, max) => (min + max) / 2);
    const asked = vi.fn();
    world.answer = () => {
      asked();
      throw new BrainError('network', 'offline');
    };
    const story = { key: 's', title: 'Lab opens', facts: '', phrase: 'Lab', about: 'world' as const };
    tell({ ...story, importance: 0.3, announce: false });
    await pass(5 * DAY, 120);
    expect(asked.mock.calls.length).toBeLessThan(60);
    expect(pendingTasks('x.story')).toHaveLength(0);
  });
});

describe('the store when it is full', () => {
  const many = (count: number, make: (i: number) => StoredPost): StoredPost[] =>
    Array.from({ length: count }, (_, i) => make(i));

  it('keeps a timeline however much the player has talked', () => {
    const author = accountOfActor(allPeople()[1]);
    const mine = me()!;
    const now = clock.now();
    for (let t = 0; t < 120; t++) {
      const at = now - 20 * DAY + t * HOUR;
      const root = writtenPost({ author, text: `root ${t}`, at });
      const own = writtenPost({ author: mine, text: `mine ${t}`, at: at + 1000, replyTo: root });
      putPosts([
        root,
        own,
        ...many(38, (i) => writtenPost({ author, text: `r${i}`, at: at + 2000 + i, replyTo: root }))
      ]);
    }
    const fresh = many(600, (i) => writtenPost({ author, text: `fresh ${i}`, at: now - i * MINUTE }));
    putPosts(fresh);
    refillFeed('foryou');
    tidy();
    const { byId } = posts.get();
    expect(Object.keys(byId).length).toBeLessThanOrEqual(4700);
    expect(fresh.every(({ id }) => byId[id])).toBe(true);
    expect(Object.values(byId).filter((p) => p.authorId === mine.id)).toHaveLength(120);
    expect(Object.values(byId).every((p) => byId[p.rootId])).toBe(true);
  });

  it('keeps what was just written, and writes it again when it is gone', async () => {
    const [writer, other] = allPeople();
    const crowd = accountOfActor(other);
    const flood = (): void =>
      putPosts(
        many(5200, (i) => ({
          ...writtenPost({ author: crowd, text: `f${i}`, at: clock.now() - i * 1000 }),
          writtenAt: undefined
        }))
      );
    const asked = vi.fn();
    world.answer = () => {
      asked();
      return {
        bio: 'hi',
        posts: many(8, () => undefined as never).map((_, i) => ({
          text: `old ${i}`,
          daysAgo: 5 + i,
          appeal: 3
        }))
      };
    };
    const { handle, id } = accountOfActor(writer);
    const written = (): number => Object.values(posts.get().byId).filter((p) => p.authorId === id).length;
    flood();
    await openProfile(handle);
    tidy();
    expect(written()).toBe(8);

    clock.advance(3 * DAY);
    flood();
    tidy();
    expect(written()).toBe(0);
    await openProfile(handle);
    expect(written()).toBe(8);
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('brings an old conversation back when its replies were cleared away', async () => {
    const post = writtenPost({
      author: accountOfActor(allPeople()[1]),
      text: 'old',
      at: clock.now() - 9 * DAY
    });
    putPosts([{ ...post, metrics: { ...post.metrics, replies: 5 } }]);
    world.answer = ({ prompt }) => ({
      newcomers: [],
      replies: handlesIn(prompt)
        .slice(0, 5)
        .map((by, i) => ({ by, to: 0, text: `so true ${i}`, appeal: 2 }))
    });
    await enliven(post.id);
    clock.advance(2 * DAY);
    const count = repliesTo(post.id).length;
    await enliven(post.id);
    expect(repliesTo(post.id)).toHaveLength(count);
    posts.set((s) => {
      for (const reply of repliesTo(post.id)) delete s.byId[reply.id];
    });
    await enliven(post.id);
    expect(repliesTo(post.id).length).toBeGreaterThan(0);
  });
});

describe('two headlines', () => {
  const told = (title: string, importance = 0.3): Parameters<typeof sameEvent>[0] => ({
    title,
    phrase: phraseOf(title),
    importance
  });
  it('are one event only when they say the same', () => {
    const same = (a: string, b: string, apart = HOUR): boolean => sameEvent(told(a), told(b), apart);
    expect(same('Anthropic releases Claude Haiku 6', 'Claude Haiku 6 released by Anthropic')).toBe(true);
    expect(same('Acme Labs releases Nova 5', 'Nova 5 is out', MINUTE)).toBe(true);
    expect(same('OpenAI raises prices', 'OpenAI fires its chief executive')).toBe(false);
    expect(same('OpenAI raises $1 billion', 'OpenAI raises $40 billion')).toBe(false);
    expect(
      same(
        'Alex Rivera published the model alex/tiny-lm on Hugging Face',
        'Alex Rivera agrees to buy Hugging Face for $4.5 billion'
      )
    ).toBe(false);
  });
  it('never let the small one silence the big one', () => {
    const story = { facts: '', about: 'player' as const, announce: false };
    tell({ ...told('Alex Rivera buys a stake in Acme', 0.05), ...story, key: 'a' });
    tell({ ...told('Alex Rivera buys a stake in Acme', 0.8), ...story, key: 'b' });
    expect(pendingTasks('x.story').some(({ payload }) => payload.story.key === 'b')).toBe(true);
  });
  it('about one subject are one line in the trends', () => {
    const at = clock.now() - 9 * HOUR;
    const one = { at, title: 'OpenAI raises prices', phrase: 'OpenAI', importance: 0.4 };
    life.set((s) => void (s.stories = [one]));
    const [{ posts: alone = 0 }] = worldTrends(clock.now());
    life.set(
      (s) => void s.stories.push({ ...one, at: at + 7 * HOUR, title: 'OpenAI moves', importance: 0.2 })
    );
    const trends = worldTrends(clock.now());
    expect(trends).toHaveLength(1);
    expect(trends[0].summary).toBe('OpenAI raises prices');
    expect(trends[0].posts).toBeGreaterThan(alone);
  });
});

describe('polls', () => {
  const poll = { options: ['tabs', 'spaces'], durationMs: HOUR };
  const votes = (id: string): number[] => viewPost(storedPost(id)!).poll!.options.map((o) => o.votes);
  const popular = (): object => verdict({ quality: 10, hook: 10, pollShares: [70, 30] });
  const audience = (): void => accounts.set((s) => void (s.byId[me()!.id].followers = 40_000));

  it('only gain votes, and none after they close', async () => {
    world.answer = popular;
    audience();
    const money = openAccount({ kind: 'checking', institution: 'chase', name: 'C', balanceCents: 50_000 });
    const { id } = createPost({ text: 'tabs or spaces', poll });
    await pass(40 * MINUTE);
    const open = votes(id);
    expect(open[0]).toBeGreaterThan(5);
    expect(boost(id, 5000, 2, { accountId: money.id }).ok).toBe(true);
    votes(id).forEach((n, i) => expect(n).toBeGreaterThanOrEqual(open[i]));
    await pass(HOUR);
    const closed = votes(id);
    expect(boost(id, 5000, 2, { accountId: money.id }).ok).toBe(true);
    await pass(3 * DAY);
    expect(votes(id)).toEqual(closed);
  });

  it('get no votes from people who only saw them closed', async () => {
    audience();
    world.answer = () => {
      throw new BrainError('budget', 'empty');
    };
    const { id } = createPost({ text: 'tabs or spaces', poll });
    await pass(3 * HOUR);
    world.answer = popular;
    await pass(DAY);
    expect(storedPost(id)?.judgedAt).toBeDefined();
    expect(votes(id)).toEqual([0, 0]);
  });
});

describe('handles', () => {
  const real = (handle: string): MirrorXPost =>
    ({
      id: '1700000000000000001',
      handle,
      name: 'Real Private Person',
      text: 'my own words',
      createdAt: clock.now() - HOUR,
      media: [],
      sourceUrl: `https://x.com/${handle}/status/1700000000000000001`
    }) as unknown as MirrorXPost;

  it('of real people are never used by somebody invented', () => {
    const person = allPeople()[9];
    const handle = person.handles.x as string;
    importPosts([real(handle)]);
    const account = accountOfActor(person);
    expect(account).toMatchObject({ id: person.id, provenance: 'fictional' });
    expect(account.handle.toLowerCase()).not.toBe(handle.toLowerCase());
    expect(findAccount(handle)?.provenance).toBe('mirrored');
  });

  it('go to the real person when they turn up later', () => {
    const [first, second] = allPeople().slice(9);
    rememberActor(first);
    importPosts([real(accountOfActor(first).handle)]);
    expect(findAccount(first.handles.x as string)?.provenance).toBe('mirrored');
    expect(accountOfActor(first).provenance).toBe('fictional');
    expect(getActor(first.id)?.handles.x).toBe(accountOfActor(first).handle);

    rememberActor(second);
    accountOfActor(second);
    saveProfile(profile({ handle: second.handles.x, name: 'Real', verified: 'none', followers: 12 }));
    expect(getActor(second.id)).toMatchObject({ real: false, name: second.name });
    expect(findActor('x', second.handles.x as string)).toMatchObject({ real: true, simulatable: false });
  });
});

describe('the Following tab', () => {
  it('shows late arrivals and puts them where they belong', () => {
    const [a, b, c] = allPeople().map(accountOfActor);
    for (const { id } of [a, b, c]) follow(id);
    const now = clock.now();
    const at = (hours: number, author = a): StoredPost =>
      writtenPost({ author, text: `${hours}h ago`, at: now - hours * HOUR });
    putPosts(Array.from({ length: 40 }, (_, i) => at(i)));
    refillFeed('following');
    const late = at(0.2, b);
    putPosts([late]);
    refillFeed('following');
    expect(feedOf('following')?.pending).toEqual([late.id]);
    showPending('following');
    putPosts([at(3.5, c)]);
    extendFeed('following');
    refillFeed('following');
    showPending('following');
    const times = feedOf('following')!.ids.map((id) => storedPost(id)!.createdAt);
    expect(times).toHaveLength(42);
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });
});

describe('writing twice before the answer', () => {
  it('gets one answer to both', async () => {
    const { theirs, ...to } = friend();
    const prompts: string[] = [];
    world.answer = ({ prompt }) => {
      prompts.push(prompt);
      return chat({ delayMinutes: 60, messages: [`answer ${prompts.length}`] });
    };
    await sendMessage({ ...to, text: 'are you free tomorrow?' });
    await pass(MINUTE);
    await sendMessage({ ...to, text: 'around noon?' });
    await pass(50 * MINUTE);
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('answer 1');
    await pass(12 * MINUTE);
    expect(theirs().map((m) => m.text)).toEqual(['answer 2']);
    await pass(DAY);
    expect(theirs()).toHaveLength(1);
  });

  it('still gets the first answer when there is nothing to add', async () => {
    const { theirs, ...to } = friend();
    world.answer = () => chat({ delayMinutes: 60, messages: ['sure'] });
    await sendMessage({ ...to, text: 'are you free tomorrow?' });
    await pass(MINUTE);
    world.answer = refuse;
    await sendMessage({ ...to, text: 'hello?' });
    await pass(2 * HOUR);
    expect(theirs().map((m) => m.text)).toEqual(['sure']);
  });

  it('waits while the first is being thought about', async () => {
    const { theirs, ...to } = friend();
    let finish: (value: object) => void = () => undefined;
    world.answer = () => new Promise((resolve) => (finish = resolve));
    await sendMessage({ ...to, text: 'one' });
    await pass(20_000, 1);
    await sendMessage({ ...to, text: 'two' });
    await pass(20_000, 1);
    world.answer = () => chat({ messages: ['to both'] });
    finish(chat({ messages: ['to one'] }));
    await settled();
    await pass(MINUTE);
    await pass(HOUR);
    expect(theirs().map((m) => m.text)).toEqual(['to both']);
  });
});

describe('a deleted post', () => {
  const reactions = ({ prompt }: { prompt: string }): object => {
    const [a, b, c, d] = handlesIn(prompt);
    const reply = { kind: 'reply', to: 0, text: 'interesting', appeal: 5, minutes: 200, feeling: 1 };
    return verdict({
      quality: 10,
      hook: 10,
      replies: [
        { ...reply, by: a, minutes: 1 },
        { ...reply, by: b },
        { ...reply, by: c, to: 2 },
        { ...reply, by: d, kind: 'quote' }
      ],
      followers: [a, b]
    });
  };

  it('gets no more answers, quotes or followers', async () => {
    world.answer = reactions;
    accounts.set((s) => void (s.byId[me()!.id].followers = 90_000));
    const { id } = createPost({ text: 'look at this' });
    await pass(3 * MINUTE);
    const before = xNotifications.get().items.length;
    deletePost(id);
    const { followers } = me()!;
    await pass(2 * DAY);
    expect(xNotifications.get().items).toHaveLength(before);
    expect(me()!.followers).toBe(followers);
    const late = Object.values(posts.get().byId).filter((p) => p.quoteId === id || p.rootId === id);
    expect(late.length).toBeLessThanOrEqual(2);
  });

  it('is not answered by an organisation that was still thinking', async () => {
    saveProfile(profile({}));
    vi.spyOn(chaos, 'chance').mockReturnValue(true);
    let finish: (value: object) => void = () => undefined;
    world.answer = ({ task }) =>
      task === 'converse.x_public' ? new Promise((resolve) => (finish = resolve)) : verdict();
    const { id } = createPost({ text: '@NASA when is the launch?' });
    await pass(2 * MINUTE);
    deletePost(id);
    finish(chat({ messages: ['Soon.'] }));
    await settled();
    expect(Object.values(posts.get().byId).filter((p) => p.replyToId === id)).toEqual([]);
  });

  it('stays deleted, whatever a review or an appeal says', async () => {
    const guilty = { rule: 'abuse', severity: 1, explanation: 'Insult.' };
    world.answer = ({ task }) =>
      task === 'x.moderation' ? { verdicts: [{ case: 'case_1', ...guilty }] } : verdict();
    const accountId = me()!.id;
    const first = createPost({ text: 'one' }).id;
    fileReport({ postId: first, accountId, byId: 'p_x', reason: 'abuse' });
    await pass(2 * DAY);
    expect(storedPost(first)?.status).toBe('limited');
    world.answer = () => ({ overturn: true });
    expect(appealCase(casesAgainst()[0].id, 'No.').ok).toBe(true);
    deletePost(first);
    await pass(3 * DAY);
    expect(casesAgainst()[0].appeal?.outcome).toBe('granted');
    expect(storedPost(first)?.status).toBe('deleted');

    let finish: (value: object) => void = () => undefined;
    world.answer = ({ task }) =>
      task === 'x.moderation' ? new Promise((resolve) => (finish = resolve)) : verdict();
    const second = createPost({ text: 'two' }).id;
    fileReport({ postId: second, accountId, byId: 'p_x', reason: 'abuse' });
    await pass(2 * DAY);
    deletePost(second);
    finish({ verdicts: [{ case: 'case_1', ...guilty }] });
    await settled();
    expect(storedPost(second)?.status).toBe('deleted');
  });
});

describe('a scheduled post', () => {
  it('that X refuses goes back to the drafts of its own account, with a word about it', async () => {
    const personal = me()!.id;
    createPost({ text: 'same words', scheduledFor: clock.now() + HOUR });
    createPost({ text: 'same words', scheduledFor: clock.now() + 4 * HOUR });
    createPost({ text: 'same words' });
    const company = await createAccount({ service: 'x', displayName: 'Acme', username: 'acme_corp_1' });
    switchAccount(company.id);
    await pass(2 * HOUR);
    expect(drafts.get().drafts).toMatchObject([{ accountId: personal, input: { text: 'same words' } }]);
    expect(xNotifications.get().items).toContainEqual(
      expect.objectContaining({
        accountId: personal,
        kind: 'system',
        text: expect.stringMatching(/not sent/)
      })
    );

    signOut('x');
    await pass(3 * HOUR);
    expect(drafts.get().drafts).toHaveLength(2);
  });

  it('shows up in the timeline of the account it belongs to', async () => {
    const personal = me()!.id;
    createPost({ text: 'later', scheduledFor: clock.now() + HOUR });
    const company = await createAccount({ service: 'x', displayName: 'Acme', username: 'acme_corp_1' });
    switchAccount(company.id);
    await pass(2 * HOUR);
    const [sent] = Object.values(posts.get().byId).filter((p) => p.authorId === personal);
    expect(feedOf('foryou', personal)?.ids).toContain(sent.id);
    expect(feedOf('foryou', company.id)?.ids ?? []).not.toContain(sent.id);
  });
});

describe('a suspended account', () => {
  it('no longer takes part, a locked one not until the lock ends', () => {
    const [troll, other] = allPeople();
    const inCast = (id: string): boolean =>
      pickCast({ text: '', count: 9, include: [id], preferFamiliar: true, random: chaos }).some(
        (p) => p.id === id
      );
    const now = clock.now();
    expect(inCast(accountOfActor(troll).id)).toBe(true);
    accountOfActor(other);
    accounts.set((s) => {
      s.byId[troll.id].suspended = { at: now, reason: '', permanent: true };
      s.byId[other.id].locked = { at: now, until: now + HOUR, reason: '' };
    });
    rememberActor(troll);
    expect(inCast(troll.id)).toBe(false);
    expect(postAs({ actorId: troll.id, text: 'still here' })).toBeUndefined();
    expect(inCast(other.id)).toBe(false);
    clock.advance(2 * HOUR);
    expect(inCast(other.id)).toBe(true);
  });
});
