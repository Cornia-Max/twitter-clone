import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { getActor, rememberActor } from '@/world/actors';
import { money, openAccount } from '@/world/money';
import { findOrg, orgActor } from '@/world/orgs';
import { stories } from '@/world/story/state';
import { talkedOf } from '@/world/story/talk';
import * as brainApi from '@/brain';
import { mirror } from '@/mirror';
import { accountById, accountOfActor, checkHandle, kindOfProfile, me, saveProfile } from './accounts';
import { ambient, phraseOf, tell } from './ambient';
import { impactOf, luckOf, promotedWave } from './impact';
import { addWave, finalMetrics, metricsAt, noMetrics, settleWaves, viewsBetween } from './metrics';
import { appealCase, casesAgainst, fileReport, postingBlock } from './moderation';
import { advanceCase, sanctionFor } from './moderation-rules';
import { noteStatus } from './notes';
import { mergeNotification } from './notify';
import { allPeople } from './population';
import { cleanText, parseStatusUrl, putPosts, repliesTo, storedPost, viewPost, writtenPost } from './posts';
import { openProfile } from './profiles';
import { block, boost, createPost, like, postLength, report, repost, vote, XError } from './publish';
import { matches, parseQuery } from './query';
import { rankFeed } from './ranking';
import { buzzOf, sentimentOf } from './reputation';
import { dms, life, moderation, posts, prunePosts, session, xNotifications } from './state';
import { sendMessage } from './dms';
import { closeTestWorld, handlesIn, openTestWorld, pass, profile, verdict, world } from './test-world';
import { asThreads } from './selectors';
import { enliven } from './threads';
import type { Id } from '@/contracts/common';
import type { XNotification } from '@/contracts/social';
import type { Story } from '@/world/story/state';
import type { Candidate } from './ranking';
import type { ModerationCase, Wave } from './types';

const wave = (patch: Partial<Wave>): Wave => ({ ...noMetrics(), at: 0, tau: HOUR, ...patch });

describe('growth curves', () => {
  it('start at zero, only grow, and reach what was decided', () => {
    const waves = [wave({ likes: 100, views: 4000 }), wave({ at: 2 * HOUR, likes: 50, views: 1000 })];
    expect(metricsAt(noMetrics(), waves, 0).views).toBe(0);
    let last = 0;
    for (let t = 0; t < 40 * HOUR; t += HOUR / 3) {
      const { likes } = metricsAt(noMetrics(), waves, t);
      expect(likes).toBeGreaterThanOrEqual(last);
      last = likes;
    }
    expect(finalMetrics({ metrics: noMetrics(), waves })).toMatchObject({ likes: 150, views: 5000 });
    expect(last).toBe(150);
  });

  it('gives the same number whether or not finished waves were folded away', () => {
    const waves = [wave({ likes: 80, views: 900 }), wave({ at: 30 * HOUR, likes: 10, views: 100 })];
    const now = 31 * HOUR;
    const settled = settleWaves(noMetrics(), waves, now);
    expect(settled.waves).toHaveLength(1);
    expect(metricsAt(settled.metrics, settled.waves, now)).toEqual(metricsAt(noMetrics(), waves, now));
  });

  it('adds up the views of any stretch of time', () => {
    const post = { metrics: noMetrics(), waves: [wave({ views: 10_000 })] };
    const [a, b] = [viewsBetween(post, 0, HOUR), viewsBetween(post, HOUR, 90 * HOUR)];
    expect(a).toBe(6321);
    expect(a + b).toBe(10_000);
  });
});

describe('impact', () => {
  const nobody = { followers: 0, verified: false, buzz: 0 };
  const average = { quality: 0.4, hook: 0.35, controversy: 0.1, usefulness: 0.1, spam: 0 };
  const sample = (judgement: typeof average, standing = nobody): number[] =>
    Array.from(
      { length: 3000 },
      (_, i) => impactOf({ seed: `s${i}`, at: 0, judgement, standing }).likes
    ).sort((a, b) => a - b);

  it('gives a new account next to nothing', () => {
    const likes = sample(average);
    expect(likes[1500]).toBeLessThanOrEqual(1);
    expect(likes[2850]).toBeLessThanOrEqual(8);
  });
  it('lets a brilliant post by a nobody go viral, rarely', () => {
    const likes = sample({ quality: 0.95, hook: 0.98, controversy: 0.3, usefulness: 0.4, spam: 0 });
    expect(likes[1500]).toBeLessThan(120);
    expect(likes[2999]).toBeGreaterThan(1500);
  });
  it('starves spam and grows with an audience', () => {
    const spam = sample({ ...average, spam: 0.95 });
    expect(spam[2700]).toBeLessThanOrEqual(1);
    expect(sample(average, { ...nobody, followers: 200_000 })[1500]).toBeGreaterThan(100);
  });
  it('has a heavy but finite tail of luck', () => {
    const luck = Array.from({ length: 5000 }, (_, i) => luckOf(`l${i}`));
    expect(luck.filter((l) => l > 25).length / 5000).toBeLessThan(0.02);
    expect(Math.max(...luck)).toBeGreaterThan(50);
  });
  it('sells ad views at a believable price', () => {
    const { views } = promotedWave({ seed: 'a', at: 0, budgetCents: 10_000, days: 2, quality: 0.5 });
    expect(views).toBeGreaterThan(7000);
    expect(views).toBeLessThan(22_000);
  });
});

describe('for you ranking', () => {
  const candidate = (id: string, patch: Partial<Candidate> = {}): Candidate => ({
    id,
    authorId: id,
    createdAt: 0,
    provenance: 'mirrored',
    likes: 1000,
    reposts: 10,
    replies: 10,
    hasMedia: false,
    followed: false,
    taste: 0,
    familiarity: 0,
    ...patch
  });
  it('never shows one author twice in a row and mixes both worlds', () => {
    const list = [
      ...Array.from({ length: 12 }, (_, i) => candidate(`n${i}`, { authorId: 'nasa', likes: 90_000 })),
      ...Array.from({ length: 20 }, (_, i) => candidate(`r${i}`, { authorId: `r${i % 7}` })),
      ...Array.from({ length: 20 }, (_, i) =>
        candidate(`p${i}`, { authorId: `p${i % 9}`, provenance: 'fictional', likes: 2 })
      )
    ];
    const authors = new Map(list.map((c) => [c.id, c.authorId]));
    const ids = rankFeed(list, { now: HOUR, limit: 30 });
    expect(new Set(ids).size).toBe(ids.length);
    for (let i = 1; i < ids.length; i++) expect(authors.get(ids[i])).not.toBe(authors.get(ids[i - 1]));
    expect(ids.slice(0, 20).filter((id) => id.startsWith('p')).length).toBeGreaterThan(5);
  });
  it('prefers fresh, followed and liked subjects', () => {
    const now = 48 * HOUR;
    const [first] = rankFeed(
      [
        candidate('old', { likes: 500_000 }),
        candidate('fresh', { createdAt: now - HOUR, likes: 3000, taste: 1 }),
        candidate('other', { createdAt: now - HOUR, likes: 3000 })
      ],
      { now, limit: 3 }
    );
    expect(first).toBe('fresh');
  });
  it('stops rather than repeating somebody', () => {
    const list = Array.from({ length: 5 }, (_, i) => candidate(`a${i}`, { authorId: 'a' }));
    expect(rankFeed(list, { now: 0, limit: 5 })).toHaveLength(1);
  });
  it('shows an ordinary person once on a page, and does not talk about one matter only', () => {
    const now = HOUR;
    const crowd = Array.from({ length: 30 }, (_, i) =>
      candidate(`c${i}`, { authorId: `p${i % 8}`, provenance: 'fictional', likes: 4, matter: 'own' })
    );
    const real = Array.from({ length: 30 }, (_, i) => candidate(`r${i}`, { authorId: `r${i % 15}` }));
    const ids = rankFeed([...crowd, ...real], { now, limit: 24 });
    const own = ids.filter((id) => id.startsWith('c'));
    expect(ids).toHaveLength(24);
    expect(new Set(own.map((id) => Number(id.slice(1)) % 8)).size).toBe(own.length);
    for (let i = 0; i + 10 <= ids.length; i++)
      expect(ids.slice(i, i + 10).filter((id) => id.startsWith('c')).length).toBeLessThanOrEqual(3);
    // Alone they do not fill a wall either; the real posts come in behind them.
    expect(rankFeed(crowd, { now, limit: 24 }).length).toBeLessThanOrEqual(3);
  });
  it('counts a repost as its reposter speaking', () => {
    const list = Array.from({ length: 12 }, (_, i) => candidate(`r${i}`, { repostedBy: 'fan' }));
    const others = Array.from({ length: 12 }, (_, i) => candidate(`o${i}`, { likes: 0, createdAt: -DAY }));
    const ids = rankFeed([...list, ...others], { now: 0, limit: 10 });
    expect(ids.filter((id) => id.startsWith('r')).length).toBeLessThanOrEqual(3);
  });
});

describe('notification grouping', () => {
  const base = { accountId: 'me', kind: 'like' as const, postId: 'p' };
  const run = (inputs: Parameters<typeof mergeNotification>[1][]): XNotification[] =>
    inputs.reduce<XNotification[]>(mergeNotification, []);

  it('collapses likes of one post and counts everybody once', () => {
    const items = run([
      { ...base, at: 1, actorIds: ['a'], total: 1 },
      { ...base, at: 2, actorIds: ['b'], total: 14 },
      { ...base, at: 3, actorIds: ['a'], total: 20 }
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ actorIds: ['a', 'b'], others: 18, at: 3, read: false });
  });
  it('keeps posts, kinds and replies apart', () => {
    const items = run([
      { ...base, at: 1, actorIds: ['a'] },
      { ...base, at: 2, postId: 'q', actorIds: ['a'] },
      { ...base, at: 3, kind: 'repost', actorIds: ['a'] },
      { ...base, at: 4, kind: 'reply', actorIds: ['a'] },
      { ...base, at: 5, kind: 'reply', actorIds: ['a'] }
    ]);
    expect(items).toHaveLength(5);
    expect(items.map(({ at }) => at)).toEqual([5, 4, 3, 2, 1]);
  });
  it('starts a new line when an old one was read long ago', () => {
    const [first] = run([{ ...base, at: 0, actorIds: ['a'] }]);
    const read = [{ ...first, read: true }];
    expect(mergeNotification(read, { ...base, at: HOUR, actorIds: ['b'] })).toHaveLength(1);
    expect(mergeNotification(read, { ...base, at: 8 * HOUR, actorIds: ['b'] })).toHaveLength(2);
  });
});

describe('moderation ladder', () => {
  const strike = (severity: number, at = 0): { at: number; severity: number } => ({ at, severity });
  it('escalates with repetition and forgets after half a year', () => {
    const abuse = { rule: 'abuse' as const, severity: 2 };
    expect(sanctionFor({ rule: 'none', severity: 3 }, [], 0)).toBe('none');
    expect(sanctionFor({ rule: 'abuse', severity: 1 }, [], 0)).toBe('limited');
    expect(sanctionFor(abuse, [], 0)).toBe('removed');
    expect(sanctionFor(abuse, [strike(2)], DAY)).toBe('lock_12h');
    expect(sanctionFor(abuse, [strike(2), strike(2)], DAY)).toBe('lock_7d');
    expect(sanctionFor(abuse, Array(4).fill(strike(2)), DAY)).toBe('suspended');
    expect(sanctionFor(abuse, Array(4).fill(strike(2)), 200 * DAY)).toBe('removed');
    expect(sanctionFor({ rule: 'violent_speech', severity: 3 }, [], 0)).toBe('lock_7d');
    expect(sanctionFor({ rule: 'violent_speech', severity: 3 }, [strike(3)], 0)).toBe('suspended');
    expect(sanctionFor({ rule: 'child_safety', severity: 2 }, [], 0)).toBe('suspended');
  });
  it('allows one appeal, only after a decision', () => {
    const item: ModerationCase = {
      id: 'c',
      accountId: 'a',
      openedAt: 0,
      dueAt: 1,
      reports: [],
      status: 'open'
    };
    const appeal = { type: 'appeal', at: 3, text: 'no', dueAt: 9 } as const;
    expect(advanceCase(item, appeal)).toBe(item);
    const decision = { sanction: 'removed', rule: 'abuse', severity: 2, at: 2, explanation: '' } as const;
    const decided = advanceCase(item, { type: 'decide', at: 2, decision });
    expect(decided.status).toBe('decided');
    const appealed = advanceCase(decided, appeal);
    const final = advanceCase(appealed, { type: 'answer', at: 9, granted: false });
    expect(final).toMatchObject({ status: 'final', appeal: { outcome: 'denied' } });
    expect(advanceCase(final, appeal)).toBe(final);
    expect(
      advanceCase(item, { type: 'decide', at: 2, decision: { ...decision, sanction: 'none' } }).status
    ).toBe('final');
  });
  it('shows notes only when most raters agree', () => {
    expect(noteStatus({ helpful: 3, notHelpful: 0 })).toBe('proposed');
    expect(noteStatus({ helpful: 30, notHelpful: 5 })).toBe('shown');
    expect(noteStatus({ helpful: 5, notHelpful: 30 })).toBe('rejected');
  });
});

describe('text', () => {
  it('counts characters like X', () => {
    expect(postLength('hello')).toBe(5);
    expect(postLength('see https://example.com/a/very/long/path?with=query')).toBe(27);
    expect(postLength('日本語')).toBe(6);
    expect(postLength('👨‍👩‍👧‍👦')).toBe(2);
  });
  it('cleans what a model typed', () => {
    expect(cleanText('"just this"')).toBe('just this');
    expect(cleanText('@ann: hi there', 'ann')).toBe('hi there');
    expect(cleanText('that is the whole joke picture:')).toBe('that is the whole joke');
    expect(cleanText('i took a picture: nothing on it')).toBe('i took a picture: nothing on it');
    expect(cleanText('x'.repeat(400)).length).toBeLessThanOrEqual(280);
  });
  it('reads links and operators', () => {
    expect(parseStatusUrl('https://twitter.com/NASA/status/123456')).toEqual({
      handle: 'NASA',
      id: '123456'
    });
    const q = parseQuery('from:@nasa "deep space" #moon -spam min_faves:10 filter:media rover');
    expect(q).toMatchObject({ from: 'nasa', phrases: ['deep space'], tags: ['moon'], without: ['spam'] });
    const post = {
      text: 'The rover saw deep space #moon',
      handle: 'NASA',
      createdAt: 0,
      likes: 11,
      reposts: 0,
      mediaKinds: ['image'],
      hasLink: false,
      isReply: false,
      verified: true
    };
    expect(matches(q, post)).toBe(true);
    expect(matches(q, { ...post, likes: 9 })).toBe(false);
    expect(matches(q, { ...post, text: `${post.text} spam` })).toBe(false);
  });
  it('finds what a headline trends as', () => {
    expect(phraseOf('Anthropic releases Claude Haiku 6')).toBe('Claude Haiku 6');
    expect(phraseOf('Acme Labs releases Nova 5')).toBe('Nova 5');
    expect(phraseOf('storm closes three data centers')).toBe('storm closes three');
  });
});

describe('reputation', () => {
  it('fades: attention within days, opinion within weeks', () => {
    const pulses = [{ at: 0, weight: 0.8, mood: -1 }];
    expect(buzzOf(pulses, 0)).toBeGreaterThan(0.7);
    expect(buzzOf(pulses, 6 * DAY)).toBeLessThan(0.05);
    expect(sentimentOf(pulses, DAY)).toBeLessThan(-0.7);
    expect(sentimentOf([], 0)).toBe(0);
  });
});

/* ------------------------------------------------- the whole network ------------------------------------------------ */

describe('living network', () => {
  beforeEach(() => openTestWorld());
  afterEach(closeTestWorld);

  it('opens an account and refuses taken or malformed usernames', async () => {
    expect(me()).toMatchObject({ handle: 'alex_builds', followers: 0, posts: 0, provenance: 'player' });
    expect((await checkHandle('NASA')).ok).toBe(false);
    expect((await checkHandle('ab')).ok).toBe(false);
    expect((await checkHandle('has space')).ok).toBe(false);
    expect((await checkHandle(allPeople()[0].handles.x as string)).ok).toBe(false);
    vi.spyOn(mirror, 'xProfile').mockResolvedValueOnce(profile({ handle: 'someone1' }));
    expect((await checkHandle('someone1')).ok).toBe(false);
    expect((await checkHandle('fresh_name_1')).ok).toBe(true);
  });

  it('never takes an unreachable source for an account that does not exist', async () => {
    const missing = (): string[] => Object.keys(life.get().missing);
    const fetching = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    expect(await openProfile('some_person_a')).toBeNull();
    expect(missing()).toEqual([]);
    expect(session.get().trouble['profile:some_person_a']).toMatch(/can’t be reached/);
    fetching.mockImplementation(async () => new Response('null'));
    expect(await openProfile('some_person_b')).toBeNull();
    expect(await openProfile('NASA')).toBeNull();
    expect(missing()).toEqual(['some_person_b']);
    expect(session.get().trouble['profile:some_person_b']).toBeUndefined();
    expect(session.get().trouble['profile:nasa']).toMatch(/can’t be reached/);
  });

  it('joins a real thread whose middle the source left out', () => {
    const at = clock.now() - DAY;
    const part = (id: Id, createdAt: number, replyToId?: Id): Id => {
      const post = writtenPost({ author: accountOfActor(allPeople()[0]), text: `part ${id}`, at: createdAt });
      putPosts([{ ...post, id, rootId: id, replyToId }]);
      return id;
    };
    const first = part('9001', at);
    part('9004', at + 2000, '9003');
    const last = part('9005', at + 3000, '9004');
    const older = part('8001', at - DAY);
    expect(asThreads([last, first, older])).toEqual([[first, '9004', last], [older]]);
  });

  it('answers a post over time: nested replies, notifications, numbers that survive an absence', async () => {
    world.answer = ({ prompt }) => {
      const [a, b] = handlesIn(prompt);
      return verdict({
        quality: 9,
        hook: 9,
        replies: [
          { by: a, kind: 'reply', to: 0, text: 'how much did it cost', appeal: 5, minutes: 2, feeling: 1 },
          { by: b, kind: 'reply', to: 1, text: 'asking the real question', appeal: 3, minutes: 5, feeling: 0 }
        ],
        likers: [a, b],
        followers: [a]
      });
    };
    const post = createPost({ text: 'I trained a small model on my own laptop, here is the script' });
    expect(repliesTo(post.id)).toHaveLength(0);
    await pass(12 * HOUR);
    const [reply] = repliesTo(post.id);
    expect(reply.text).toBe('how much did it cost');
    expect(repliesTo(reply.id).map((r) => r.text)).toEqual(['asking the real question']);
    expect(xNotifications.get().items.filter((n) => n.kind === 'reply')).toHaveLength(1);
    expect(getActor(reply.authorId)?.relation.familiarity).toBeGreaterThan(0);

    const early = viewPost(storedPost(post.id)!).metrics;
    await pass(5 * DAY);
    const late = viewPost(storedPost(post.id)!).metrics;
    expect(late.views).toBeGreaterThan(early.views);
    const { views, likes } = finalMetrics(storedPost(post.id)!);
    expect(late).toMatchObject({ views, likes });
  });

  it('counts the player’s own like and repost at once, and takes them back', () => {
    const author = accountOfActor(allPeople()[3]);
    const post = writtenPost({ author, text: 'morning', at: clock.now() - HOUR });
    putPosts([post]);
    const before = viewPost(storedPost(post.id)!).metrics;
    like(post.id);
    repost(post.id);
    const after = viewPost(storedPost(post.id)!);
    expect(after.metrics).toMatchObject({ likes: before.likes + 1, reposts: before.reposts + 1 });
    expect(after.viewer).toMatchObject({ liked: true, reposted: true });
    like(post.id);
    repost(post.id);
    expect(viewPost(storedPost(post.id)!).metrics.likes).toBe(before.likes);
  });

  it('shows plain views while Claude is away and judges the post later', async () => {
    world.answer = () => {
      throw new brainApi.BrainError('budget', 'empty');
    };
    const post = createPost({ text: 'anyone here' });
    await pass(20 * MINUTE);
    expect(storedPost(post.id)?.judgedAt).toBeUndefined();
    expect(viewPost(storedPost(post.id)!).metrics.likes).toBe(0);
    world.answer = () => verdict({ quality: 10, hook: 10 });
    await pass(3 * HOUR);
    expect(storedPost(post.id)?.judgedAt).toBeDefined();
  });

  it('refuses duplicates, empty and overlong posts', () => {
    createPost({ text: 'same' });
    expect(() => createPost({ text: 'same' })).toThrow(XError);
    expect(() => createPost({ text: '  ' })).toThrow(XError);
    expect(() => createPost({ text: 'x'.repeat(281) })).toThrow(XError);
  });

  it('removes abuse, locks repeat offenders and lifts it on appeal', async () => {
    world.answer = ({ task }) =>
      task === 'x.moderation'
        ? { verdicts: [{ case: 'case_1', rule: 'abuse', severity: 2, explanation: 'Targeted insult.' }] }
        : verdict({ quality: 1, hook: 1 });
    const offend = async (text: string): Promise<Id> => {
      const { id } = createPost({ text });
      fileReport({ postId: id, accountId: me()!.id, byId: 'p_someone', reason: 'abuse' });
      await pass(21 * HOUR);
      return id;
    };
    const first = await offend('insult one');
    expect(storedPost(first)?.status).toBe('removed');
    expect(postingBlock()).toBeNull();
    const second = createPost({ text: 'insult two' });
    fileReport({ postId: second.id, accountId: me()!.id, byId: 'p_someone', reason: 'violent_speech' });
    await pass(2 * HOUR);
    expect(postingBlock()).toMatchObject({ permanent: false });
    expect(() => createPost({ text: 'still here' })).toThrow(/locked/);

    world.answer = () => ({ overturn: true });
    const [latest] = casesAgainst();
    expect(appealCase(latest.id, 'It was a quote.').ok).toBe(true);
    expect(appealCase(latest.id, 'Again.').ok).toBe(false);
    await pass(2 * DAY);
    expect(storedPost(second.id)?.status).toBe('live');
    expect(postingBlock()).toBeNull();
    expect(moderation.get().strikes[me()!.id]).toHaveLength(1);
  });

  it('never lets a report touch a real post', async () => {
    const account = saveProfile(profile({}));
    putPosts([
      { ...writtenPost({ author: account, text: 'Liftoff', at: clock.now() - DAY }), provenance: 'mirrored' }
    ]);
    const [id] = Object.keys(posts.get().byId);
    report({ postId: id }, 'misleading');
    await pass(2 * DAY);
    expect(storedPost(id)?.status).toBe('live');
    expect(xNotifications.get().items[0]).toMatchObject({ kind: 'moderation', postId: id });
  });

  it('only lets organisations and very public people be spoken for', () => {
    expect(kindOfProfile(profile({}))).toEqual({ kind: 'org', simulatable: true });
    expect(kindOfProfile(profile({ handle: 'jane', verified: 'blue', followers: 900 }))).toEqual({
      kind: 'public_figure',
      simulatable: false
    });
    expect(kindOfProfile(profile({ handle: 'star', verified: 'blue', followers: 3e6 })).simulatable).toBe(
      true
    );
  });

  it('knows a small company from a person by how it describes itself', () => {
    const described = (bio: string, name = 'Somebody') =>
      kindOfProfile(profile({ handle: 'somebody', name, verified: 'none', followers: 49_000, bio }));
    const company = { kind: 'org', simulatable: true };
    const person = { kind: 'public_figure', simulatable: false };
    expect(
      described('Public Service Company\n\nFor Customer Service:\nDM us, use the MyJPS App, or call', 'JPS')
    ).toEqual(company);
    expect(described('We run the trains. Our customers get updates here, 24/7.')).toEqual(company);
    for (const bio of [
      'Engineer at Acme Inc. We love cats.',
      'Father of two. I sell cars. Customer service is everything!',
      'We are a family of five from Leeds.',
      'Bank of memories',
      'Founder of a small company. Our products are great.',
      ''
    ])
      expect(described(bio)).toEqual(person);
  });

  it('knows that the company on X is the one that sends the bills', () => {
    rememberActor({
      ...allPeople()[3],
      id: 'org:power.example',
      kind: 'org',
      name: 'Island Power Company Limited',
      real: true,
      handles: { email: 'power.example' },
      relation: { sentiment: -20, familiarity: 30, notes: [{ at: 1, text: 'Paid the March bill late.' }] }
    });
    const account = saveProfile(
      profile({
        handle: 'islandpower',
        name: 'Island Power',
        verified: 'none',
        followers: 4_000,
        bio: 'Our customers get help here. DM us.',
        website: 'https://www.power.example/'
      })
    );
    expect(account.actorId).toBe('org:power.example');
    expect(getActor('org:power.example')).toMatchObject({
      name: 'Island Power Company Limited',
      handles: { x: 'islandpower', email: 'power.example' },
      relation: { sentiment: -20 }
    });
  });

  it('brings a conversation to a post once', async () => {
    const author = accountOfActor(allPeople()[5]);
    const post = writtenPost({
      author,
      text: 'my cat learned to open the fridge',
      at: clock.now() - 5 * HOUR
    });
    putPosts([{ ...post, metrics: { ...post.metrics, replies: 20 } }]);
    const asked = vi.fn();
    world.answer = ({ prompt }) => {
      asked();
      const cast = handlesIn(prompt);
      return {
        newcomers: [],
        replies: Array.from({ length: 10 }, (_, i) => ({
          by: cast[i],
          to: i === 4 ? 1 : 0,
          text: `r${i}`,
          appeal: 4
        }))
      };
    };
    await enliven(post.id);
    await enliven(post.id);
    expect(asked).toHaveBeenCalledTimes(1);
    const now = repliesTo(post.id).length;
    expect(now).toBeGreaterThan(4);
    clock.advance(10 * MINUTE);
    expect(repliesTo(post.id).length).toBeGreaterThan(now);
    expect(repliesTo(post.id).every((r) => r.createdAt > post.createdAt)).toBe(true);
  });

  it('delivers direct messages with receipts, and blocks end them', async () => {
    const actor = allPeople().find((p) => accountOfActor(p).dms === 'open' && p.reach < 300)!;
    const account = accountOfActor(actor);
    world.answer = ({ task }) =>
      task === 'converse.x_dm'
        ? {
            decision: 'reply',
            delayMinutes: 3,
            messages: ['hey', 'who is this'],
            reaction: null,
            memory: 'They said hi.',
            sentimentDelta: 2,
            actions: []
          }
        : verdict();
    const input = { accountId: me()!.id, toId: account.id };
    // A stranger's message is not always opened: write until it is.
    for (let i = 0; i < 12 && dms.get().messages.every((m) => m.fromId !== account.id); i++) {
      await sendMessage({ ...input, text: `hi ${i}` });
      await pass(20 * MINUTE);
    }
    const theirs = dms.get().messages.filter((m) => m.fromId === account.id);
    expect(theirs.map((m) => m.text)).toEqual(['hey', 'who is this']);
    expect(dms.get().messages[0].seenAt).toBeDefined();
    block(account.id);
    await expect(sendMessage({ ...input, text: 'hello?' })).rejects.toThrow(/blocked/);
  });

  it('opens polls to votes until they close', async () => {
    const post = createPost({
      text: 'tabs or spaces',
      poll: { options: ['tabs', 'spaces'], durationMs: HOUR }
    });
    vote(post.id, 1);
    vote(post.id, 0);
    expect(viewPost(storedPost(post.id)!).poll?.playerVote).toBe(1);
    await pass(2 * HOUR);
    const closed = viewPost(storedPost(post.id)!).poll;
    await pass(DAY);
    expect(viewPost(storedPost(post.id)!).poll).toEqual(closed);
  });

  it('charges for promotion and turns it into views', async () => {
    const post = createPost({ text: 'new release out now' });
    await pass(HOUR);
    expect(boost(post.id, 5000, 2).ok).toBe(false);
    const account = openAccount({
      kind: 'checking',
      institution: 'chase',
      name: 'Checking',
      balanceCents: 6000
    });
    const before = finalMetrics(storedPost(post.id)!).views;
    expect(boost(post.id, 5000, 2, { accountId: account.id }).ok).toBe(true);
    expect(money.get().accounts[account.id].balanceCents).toBe(1000);
    expect(finalMetrics(storedPost(post.id)!).views - before).toBeGreaterThan(3000);
    expect(boost(post.id, 5000, 2, { accountId: account.id }).ok).toBe(false);
  });

  it('talks about one event once, however often it is announced', async () => {
    const written = vi.fn();
    world.answer = ({ task, prompt }) => {
      written(task);
      return {
        posts: handlesIn(prompt)
          .slice(0, 5)
          .map((by) => ({ by, kind: 'post', target: 0, text: 'about Nova 5', appeal: 3 }))
      };
    };
    const story = {
      key: 'a',
      title: 'Lab releases Nova 5',
      facts: '',
      importance: 0.3,
      about: 'rival' as const,
      phrase: 'Nova 5',
      announce: false
    };
    tell(story);
    tell({ ...story, key: 'b', phrase: 'Nova 5' });
    await pass(3 * MINUTE);
    expect(written).toHaveBeenCalledTimes(1);
  });

  it('has fans among those who talk about a name everybody knows, and nobody who asks for proof', async () => {
    const anthropic = orgActor(findOrg('anthropic.com')!);
    const asked: { task: string; prompt: string }[] = [];
    world.answer = (request) => {
      asked.push(request);
      const by = handlesIn(request.prompt).filter((handle) => handle !== 'AnthropicAI');
      const said = (who: string) => ({
        by: who,
        kind: 'post',
        target: 0,
        text: `about Anthropic, says ${who}`,
        appeal: 3
      });
      if (request.task === 'x.ambient') return { posts: [] };
      return request.task === 'x.story'
        ? { posts: [said(by[0]), said(by[1]), said('AnthropicAI')] }
        : verdict();
    };
    tell({
      key: 'opus',
      title: 'Anthropic releases Claude Opus 5.7',
      facts: 'Available now.',
      importance: 0.6,
      about: 'rival',
      phrase: 'Claude Opus 5.7',
      actorId: anthropic.id,
      announce: true
    });
    await pass(2 * MINUTE, 6);
    const story = asked.find(({ task }) => task === 'x.story')!.prompt;
    expect(story).toMatch(/<standing>[^]*takes for granted: what it makes[^]*is this event good news/);
    expect(story.match(/; FAN of Anthropic, /g)!.length).toBeGreaterThan(3);
    expect(story).toMatch(/At least \d+ of them are by FANS/);
    const about = Object.values(posts.get().byId).filter(({ text }) => text.startsWith('about Anthropic'));
    const first = about.toSorted((a, b) => a.createdAt - b.createdAt)[0];
    expect(accountById(first.authorId)?.handle).toBe('AnthropicAI');

    // An hour later it is one subject among many.
    clock.advance(HOUR);
    life.set((s) => void (s.lastAmbientAt = clock.now() - HOUR));
    await ambient(clock.now());
    const quiet = asked.find(({ task }) => task === 'x.ambient')!.prompt;
    expect(quiet).toMatch(/<known>\nAnthropic: everybody takes for granted/);
    expect(quiet).toMatch(/; FAN of Anthropic(?!,)/);
    expect(quiet).toMatch(/At most \d of them (is|are) about Anthropic/);
  });

  it('brings up by itself what the player made true, for as long as it goes on', async () => {
    const story: Story = {
      id: 'story_1',
      at: clock.now(),
      title: 'The government has its own Claude',
      words: [],
      since: clock.now() - 200 * DAY,
      sinceText: '2026',
      known: 'everybody',
      picked: [],
      facts: [
        { id: 'a', text: 'The government uses its own version of Claude every day.', of: '' },
        { id: 'b', text: 'The contract runs for three years.', of: 'Anthropic' }
      ],
      parties: [],
      calls: ['claude', 'government'],
      size: 0.6,
      accuses: false,
      grave: false,
      proof: [],
      came: [],
      headlineIds: []
    };
    stories.set((s) => void (s.items = [story]));
    const prompts: string[] = [];
    world.answer = ({ prompt }) => (prompts.push(prompt), { posts: [] });
    const round = async (): Promise<string> => {
      life.set((s) => void (s.lastAmbientAt = clock.now() - HOUR));
      await ambient(clock.now());
      return prompts.at(-1)!;
    };
    expect(talkedOf(clock.now(), () => true)).toHaveLength(1);
    const said = await Promise.resolve().then(async () => {
      const all: string[] = [];
      for (let i = 0; i < 6; i++) all.push(await round());
      return all.filter((prompt) => /still talk about it: The government uses its own version/.test(prompt));
    });
    expect(said.length).toBeGreaterThan(2);
    expect(said.join()).not.toMatch(/still talk about it:[^\n]*three years/);
    stories.set((s) => void (s.items[0].endedAt = clock.now()));
    expect(talkedOf(clock.now(), () => true)).toEqual([]);
  });

  it('forgets untouched ambient posts first', () => {
    const author = accountOfActor(allPeople()[7]);
    const old = writtenPost({ author, text: 'liked long ago', at: 1.7e12 });
    putPosts([
      old,
      ...Array.from({ length: 300 }, (_, i) => writtenPost({ author, text: `t${i}`, at: 1.71e12 + i }))
    ]);
    like(old.id);
    const mine = createPost({ text: 'mine' });
    const kept = prunePosts(posts.get().byId, 100);
    expect(Object.keys(kept).length).toBeLessThanOrEqual(100);
    expect(kept[old.id]).toBeDefined();
    expect(kept[mine.id]).toBeDefined();
  });

  it('adds waves without losing what was there', () => {
    const post = { ...writtenPost({ author: accountOfActor(allPeople()[0]), text: 'x', at: 0 }) };
    addWave(post, { at: 0, tau: 1000, views: 500 }, 0);
    addWave(post, { at: HOUR, tau: 1000, views: 500 }, HOUR);
    expect(post.waves).toHaveLength(1);
    expect(finalMetrics(post).views).toBe(1000);
    expect(accountById(post.authorId)).toBeDefined();
  });
});
