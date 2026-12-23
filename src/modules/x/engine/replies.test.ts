import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrainError } from '@/brain';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { mirror } from '@/mirror';
import { noteAbout, rememberActor } from '@/world/actors';
import { secrets } from '@/world/settings';
import { accountById, accountOfActor, joinedAt, saveProfile, voiceFrom } from './accounts';
import { ambient } from './ambient';
import { beatsOf, moveFollowers } from './consequences';
import { onePointEach, samePoint } from './crowd';
import { allPeople, castLine } from './population';
import {
  bystanderWave,
  importPosts,
  putPosts,
  quotesOf,
  repliesTo,
  withoutNotes,
  writtenPost
} from './posts';
import { createPost } from './publish';
import { accounts, life, posts, xNotifications } from './state';
import { closeTestWorld, handlesIn, openTestWorld, pass, profile, verdict, world } from './test-world';
import { delayOf, enliven, showMore, showQuotes } from './threads';
import type { MirrorXPost } from '@/contracts/mirror';
import type { Said } from './crowd';
import type { StoredPost } from './types';

vi.mock('@/world/pictures', () => ({ draw: vi.fn(), look: vi.fn(async () => {}), shown: vi.fn() }));

const WORDS = ['oven', 'ferry', 'socks', 'violin', 'gravel', 'lemon', 'anchor', 'candle', 'tunnel', 'pepper'];
/** Everybody asked says something of their own; what was asked is kept. */
function listen(): string[] {
  const prompts: string[] = [];
  let said = 0;
  world.answer = ({ prompt }) => {
    prompts.push(prompt);
    const written = handlesIn(prompt).map((by) => ({
      by,
      to: 0,
      text: `${WORDS[said % 10]} ${WORDS[(said * 3 + 1) % 10]} ${said++}`,
      with: 'words',
      what: '',
      appeal: 4,
      kind: 'reply',
      feeling: 0
    }));
    return verdict({ replies: written, comments: written, posts: [] });
  };
  return prompts;
}
const real = (patch: Partial<MirrorXPost> = {}): MirrorXPost => ({
  id: '1900000000000000001',
  handle: 'NASA',
  name: 'NASA',
  avatarUrl: '',
  text: 'The rover found a lake under the ice.',
  createdAt: clock.now() - 5 * HOUR,
  media: [],
  likes: 5000,
  reposts: 900,
  replies: 400,
  sourceUrl: 'https://x.com/NASA/status/1900000000000000001',
  ...patch
});
const theirs = (text: string, metrics: Partial<StoredPost['metrics']>, age = 2 * HOUR): StoredPost => {
  const post = writtenPost({ author: accountOfActor(allPeople()[5]), text, at: clock.now() - age });
  putPosts([{ ...post, metrics: { ...post.metrics, ...metrics } }]);
  return post;
};

beforeEach(async () => {
  await openTestWorld();
  vi.spyOn(mirror, 'xReplies').mockResolvedValue([]);
  vi.spyOn(mirror, 'xProfile').mockResolvedValue(null);
});
afterEach(closeTestWorld);

describe('replies under what others post', () => {
  it('are about that post: nobody there has the player in mind', async () => {
    const prompts = listen();
    createPost({ text: 'zebraphone costs 900 dollars from today' });
    for (const actor of allPeople()) {
      rememberActor(actor);
      noteAbout(actor.id, 'argued about the zebraphone', -10, 30);
    }
    saveProfile(profile({}));
    importPosts([real()]);
    const before = prompts.length;
    await enliven('1900000000000000001');
    expect(prompts.length).toBeGreaterThan(before);
    expect(prompts.slice(before).join('\n')).not.toMatch(/zebraphone|alex_builds/);
    expect(repliesTo('1900000000000000001').length).toBeGreaterThan(5);
  });

  it('are there for every number, also under a comment, and none are paid for where the number is 0', async () => {
    const prompts = listen();
    const quiet = theirs('good night', {});
    await enliven(quiet.id);
    expect(prompts).toHaveLength(0);
    const post = theirs('my cat learned to open the fridge', { replies: 6, views: 900 });
    await enliven(post.id);
    expect(repliesTo(post.id).length).toBeGreaterThanOrEqual(5);
    const comment = writtenPost({
      author: accountOfActor(allPeople()[7]),
      text: 'mine opens doors',
      at: clock.now() - HOUR,
      replyTo: post
    });
    putPosts([{ ...comment, metrics: { ...comment.metrics, replies: 4 } }]);
    await enliven(comment.id);
    expect(repliesTo(comment.id).length).toBeGreaterThan(2);
    // Only who wrote the comment comes back to it.
    const speakers = repliesTo(comment.id)
      .map(({ authorId }) => authorId)
      .filter((id) => id !== comment.authorId);
    expect(repliesTo(post.id).filter(({ authorId }) => speakers.includes(authorId))).toEqual([]);
  });

  it('also stand under the real posts of a company the player runs now', async () => {
    listen();
    const { id } = saveProfile(profile({}));
    importPosts([real()]);
    accounts.set((s) => void (s.byId[id].isPlayer = true));
    await enliven('1900000000000000001');
    expect(repliesTo('1900000000000000001').length).toBeGreaterThan(5);
  });

  it('of an old post are from the days after it, by people who were on X', async () => {
    listen();
    saveProfile(profile({}));
    const createdAt = clock.now() - 3000 * DAY;
    importPosts([real({ createdAt })]);
    await enliven('1900000000000000001');
    const found = repliesTo('1900000000000000001');
    for (const reply of found) {
      expect(reply.createdAt - createdAt).toBeLessThan(60 * DAY);
      expect(accountById(reply.authorId)!.joinedAt).toBeLessThan(createdAt + DAY);
    }
    const older = allPeople().filter((actor) => joinedAt(actor) < createdAt + DAY).length;
    expect(found.length).toBeGreaterThanOrEqual(Math.min(3, older));
  });

  it('come soon after it, most of them', () => {
    expect(delayOf(0.5)).toBeLessThan(3 * HOUR);
    expect(delayOf(0.9)).toBeLessThan(2 * DAY);
    expect(delayOf(1)).toBeLessThan(6 * DAY);
  });

  it('stand under a comment many people liked', () => {
    const wave = bystanderWave({
      actor: { reach: 1000 },
      appeal: 0.9,
      at: clock.now(),
      crowd: 900_000,
      seed: 'a'
    });
    expect(wave.replies).toBeGreaterThan(0);
  });
});

describe('quotes', () => {
  it('can be read, of the own post and of others', async () => {
    listen();
    const own = createPost({ text: 'prices double tomorrow' });
    clock.advance(2 * HOUR);
    const post = theirs('hats are back', { quotes: 5, replies: 3 });
    posts.set((s) => void (s.byId[own.id].metrics.quotes = 6));
    for (const { id } of [own, post]) {
      const talk = repliesTo(id).length;
      await showQuotes(id);
      expect(quotesOf(id).length).toBeGreaterThan(2);
      expect(quotesOf(id).every(({ createdAt }) => createdAt <= clock.now())).toBe(true);
      expect(repliesTo(id)).toHaveLength(talk);
    }
  });
});

describe('one point each', () => {
  const say = (point: string, text: string): Said => ({ by: 'a', to: 0, appeal: 3, point, text });

  it('is made once, also when it comes back in other words or later', () => {
    const kept = onePointEach([
      say('nobody asked for a new font', 'a'),
      say('nobody asked for a new font', 'b'),
      say('my rent doubled too', 'c'),
      say('a new font nobody asked for', 'd')
    ]);
    expect(kept.map(({ text }) => text)).toEqual(['a', '', 'c', '']);
    expect(onePointEach([say('rent doubled for me too', 'later')], ['my rent doubled too'])[0].text).toBe('');
    expect(samePoint('doubts the numbers', 'misses the old logo')).toBe(false);
  });

  it('is kept with the comment and shown to those who come later', async () => {
    const post = theirs('hats are back', { replies: 9, views: 3000 });
    world.answer = ({ prompt }) =>
      verdict({
        replies: handlesIn(prompt)
          .slice(0, 2)
          .map((by, i) => ({
            by,
            point: ['grandfather wore one', 'hair looks bad after'][i],
            to: 0,
            text: WORDS[i],
            with: 'words',
            what: '',
            appeal: 3
          }))
      });
    await enliven(post.id);
    expect(repliesTo(post.id)).toHaveLength(2);
    const prompts = listen();
    await showMore(post.id);
    expect(prompts[0]).toMatch(/<points_made>\n[^<]*grandfather wore one/);
  });
});

describe('what a person writes', () => {
  it('leaves out the notes on how they write', () => {
    const voice = 'lowercase, many commas, a joke at the end';
    expect(withoutNotes('this is wild, honestly, many commas, a joke at the end', voice)).toBe(
      'this is wild, honestly'
    );
    expect(withoutNotes('cheap, fast, good', voice)).toBe('cheap, fast, good');
    const author = accountOfActor(allPeople()[3]);
    expect(writtenPost({ author, text: 'no idea why,', at: 0 }).text).toBe('no idea why');
    expect(castLine({ ...allPeople()[3], interests: ['chess', 'chess'] })).toMatch(/into chess[^,]/);
  });

  it('a famous voice is made of own words, not of what they passed on', () => {
    const latest = [
      real({ id: '1', text: 'RT @SpaceX: Falcon 9 has landed again tonight', repostOfId: '9' }),
      real({ id: '2', text: 'the moon should be a state' }),
      real({ id: '3', text: '@somebody Hi, sorry to hear that. Please send us a DM' })
    ];
    const voice = voiceFrom(profile({ latest }), 'public_figure');
    expect(voice).toContain('moon');
    expect(voice).not.toContain('sorry');
    expect(voice).not.toContain('Falcon');
  });
});

describe('the hours the player was away', () => {
  it('are filled by people who do not know yet what the player did afterwards', async () => {
    const prompts = listen();
    life.set((s) => void (s.lastAmbientAt = clock.now()));
    clock.advance(9 * HOUR);
    createPost({ text: 'zebraphone costs 900 dollars from today' });
    prompts.length = 0;
    await ambient(clock.now());
    expect(prompts.length).toBeGreaterThan(0);
    expect(prompts.join('\n')).not.toMatch(/zebraphone/);
  });
});

describe('being told', () => {
  it('of likes again and again, not once and then at the end', () => {
    expect(beatsOf(3)).toEqual([1, 2, 3]);
    const beats = beatsOf(4000);
    expect(beats[0]).toBe(1);
    expect(beats.length).toBeGreaterThan(5);
    expect(beats.length).toBeLessThan(12);
  });

  it('of followers: those without a name are counted along', async () => {
    const post = createPost({ text: 'hello' });
    moveFollowers(
      posts.get().byId[post.id],
      { at: clock.now(), tau: HOUR, follows: 400, unfollows: 0 },
      { joining: [], leaving: [] }
    );
    await pass(9 * HOUR, 12);
    const told = xNotifications.get().items.filter(({ kind }) => kind === 'follow');
    const people = told.reduce((sum, n) => sum + n.actorIds.length + (n.others ?? 0), 0);
    expect(people).toBeGreaterThan(330);
    expect(people).toBeLessThanOrEqual(400);
  });

  it('nobody waits an hour once Claude can answer again', async () => {
    world.answer = () => {
      throw new BrainError('budget', 'spent');
    };
    createPost({ text: 'anyone there?' });
    await pass(2 * MINUTE);
    const waiting = pendingTasks('x.judge');
    expect(waiting).toHaveLength(1);
    expect(waiting[0].at).toBeGreaterThan(clock.now() + 5 * MINUTE);
    secrets.set((s) => void (s.anthropicKey = ''));
    await pass(1000, 1);
    listen();
    secrets.set((s) => void (s.anthropicKey = 'sk-ant-new'));
    await pass(5000);
    expect(pendingTasks('x.judge')).toHaveLength(0);
  });
});
