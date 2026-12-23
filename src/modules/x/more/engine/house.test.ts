import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import { getActor } from '@/world/actors';
import { enact, perform } from '@/world/deeds';
import { setHolding } from '@/world/holdings';
import { powersOf } from '@/world/powers';
import { accountById, accountOfCompany, saveProfile } from '../../engine/accounts';
import { importPosts, postsBy, putPosts, storedPost, writtenPost } from '../../engine/posts';
import { actionsOf, relationsOf } from '../../engine/state';
import { closeTestWorld, openTestWorld, pass, profile, world } from '../../engine/test-world';
import { housePowers, meant, numberOf } from './house';
import { startPowers } from './powers';
import type { Unsubscribe } from '@/contracts/common';
import type { MirrorXPost } from '@/contracts/mirror';

const deep = profile({
  handle: 'deepseek_ai',
  id: '7',
  name: 'DeepSeek',
  bio: 'Unravel the mystery of AGI with curiosity.',
  followers: 1_000_000,
  verified: 'blue'
});
const nasa = profile({ handle: 'NASA', id: '9' });
const real = (n: number, text: string, handle = 'deepseek_ai'): MirrorXPost => ({
  id: `190000000000000${1000 + n}`,
  handle,
  name: handle,
  avatarUrl: '',
  text,
  createdAt: clock.now() - n * HOUR,
  media: [],
  likes: 5000,
  reposts: 900,
  replies: 400,
  sourceUrl: `https://x.com/${handle}/status/190000000000000${1000 + n}`
});

let stops: Unsubscribe[] = [];
let firm = '';
beforeEach(async () => {
  await openTestWorld();
  stops = startPowers();
  vi.spyOn(mirror, 'xProfile').mockImplementation(async (handle) =>
    handle.toLowerCase() === 'deepseek_ai' ? deep : handle.toLowerCase() === 'nasa' ? nasa : null
  );
  firm = saveProfile(deep).actorId!;
  setHolding({
    companyId: firm,
    name: 'DeepSeek',
    share: 0.8,
    costCents: 1,
    since: clock.now(),
    control: true
  });
  await pass(2000, 4);
  importPosts([
    real(2, 'DeepSeek-V4 is here.'),
    real(5, 'Peak-hour prices go up by 20% from Monday.'),
    real(9, 'We are hiring in Hangzhou.')
  ]);
});
afterEach(() => {
  for (const stop of stops) stop();
  closeTestWorld();
});

const account = () => accountById(accountOfCompany(firm)!.id)!;
const order = (id: string, args: { text?: string; amount?: number }) =>
  perform(firm, id, args, clock.now(), true);
const standing = () => postsBy(account().id).filter(({ status }) => status === 'live');

it('is only there when the head of the company orders it', async () => {
  const ids = housePowers(getActor(firm)!).map(({ id }) => id);
  expect(ids).toEqual(
    expect.arrayContaining(['delete_on_x', 'pin_on_x', 'answer_from_x', 'boost_from_x', 'profile_on_x'])
  );
  expect(powersOf(getActor(firm)!, 'alone').some(({ id }) => ids.includes(id))).toBe(false);
  expect(await perform(firm, 'delete_on_x', { text: '1002' })).toHaveProperty('refused');
  expect(standing()).toHaveLength(3);
  // Nobody else has their hands on the account.
  setHolding({ companyId: firm, name: 'DeepSeek', share: 0, costCents: 0, since: 0, control: false });
  await pass(2000, 4);
  expect(housePowers(getActor(firm)!)).toEqual([]);
});

it('finds the post that is meant by number, by "the last two" and by words that stand in it', () => {
  const list = standing();
  const [v4, prices, jobs] = list;
  expect(meant(list, { text: `${numberOf(prices)}` })).toEqual([prices]);
  expect(meant(list, { amount: numberOf(jobs) })).toEqual([jobs]);
  expect(meant(list, { text: 'the last two posts' })).toEqual([v4, prices]);
  expect(meant(list, { text: 'our latest post' })).toEqual([v4]);
  expect(meant(list, { text: '“peak-hour prices go up”' })).toEqual([prices]);
  expect(meant(list, { text: `the one about hiring: ${jobs.text}` })).toEqual([jobs]);
  expect(meant(list, { text: 'the post just written' })).toEqual([v4]);
  expect(meant(list, { text: 'something nobody ever wrote' })).toEqual([]);
});

it('deletes posts, also a real one, which is only gone in this world', async () => {
  const [v4, prices] = standing();
  const done = await order('delete_on_x', { text: `${numberOf(v4)}, ${numberOf(prices)}` });
  expect(done).toMatchObject({ public: true });
  expect('done' in done && done.done).toContain(
    'deleted 2 posts of @deepseek_ai on X: "DeepSeek-V4 is here."'
  );
  expect(standing().map(({ text }) => text)).toEqual(['We are hiring in Hangzhou.']);
  expect(storedPost(v4.id)).toMatchObject({ status: 'deleted', text: v4.text });
  expect(await order('delete_on_x', { text: `${numberOf(v4)}` })).toHaveProperty('refused');
});

it('pins, changes the pinned post and takes it off', async () => {
  const [v4, prices] = standing();
  await order('pin_on_x', { amount: numberOf(prices) });
  expect(account().pinnedPostId).toBe(prices.id);
  await order('pin_on_x', { amount: numberOf(prices) });
  expect(account().pinnedPostId).toBe(prices.id);
  await order('pin_on_x', { text: 'DeepSeek-V4 is here' });
  expect(account().pinnedPostId).toBe(v4.id);
  await order('pin_on_x', { text: prices.text, amount: 0 });
  expect(account().pinnedPostId).toBe(prices.id);
  await order('pin_on_x', { amount: 0 });
  expect(account().pinnedPostId).toBeUndefined();
});

it('posts like the player would from the same account, a thread too, and hears when X says no', async () => {
  const first = await order('post_on_x', { text: 'We are lowering our prices today.' });
  expect('done' in first && first.done).toMatch(
    /posted on X as @deepseek_ai: .*https:\/\/x\.com\/deepseek_ai/
  );
  expect(standing()[0]).toMatchObject({ text: 'We are lowering our prices today.', provenance: 'simulated' });
  const again = await order('post_on_x', { text: 'We are lowering our prices today.' });
  expect(again).toEqual({ refused: 'X answered: Whoops! You already said that.' });

  await order('post_on_x', { text: 'One.\n---\nTwo.\n---\nThree.' });
  const thread = standing().filter(({ text }) => /^(One|Two|Three)\.$/.test(text));
  expect(thread).toHaveLength(3);
  expect(new Set(thread.map(({ rootId }) => rootId)).size).toBe(1);
});

it('edits what is fresh, and only that', async () => {
  await order('post_on_x', { text: 'We are lowring our prices.' });
  const [post] = standing();
  await order('edit_on_x', { amount: numberOf(post), text: 'We are lowering our prices.' });
  expect(storedPost(post.id)?.text).toBe('We are lowering our prices.');
  clock.advance(2 * HOUR);
  expect(housePowers(getActor(firm)!).some(({ id }) => id === 'edit_on_x')).toBe(false);
});

it('answers, quotes, reposts, likes and follows as the company', async () => {
  importPosts([real(1, 'We are going back to the Moon.', 'NASA')]);
  const answer = await order('answer_from_x', { amount: 0, text: '@NASA: take us with you' });
  expect('done' in answer && answer.done).toContain(
    'answered @NASA on X as @deepseek_ai: "take us with you"'
  );
  const moon = postsBy('x_nasa')[0];
  expect(standing()[0]).toMatchObject({ replyToId: moon.id, text: 'take us with you' });
  await order('answer_from_x', { amount: 0, text: '@NASA: quote: this is why we do it' });
  expect(standing()[0]).toMatchObject({ quoteId: moon.id, text: 'this is why we do it' });

  await order('boost_from_x', { text: 'repost @NASA' });
  await order('boost_from_x', { text: 'like @NASA' });
  expect(actionsOf(account().id).reposted[moon.id]).toBeTruthy();
  expect(actionsOf(account().id).liked[moon.id]).toBeTruthy();
  await order('boost_from_x', { text: 'undo repost @NASA' });
  expect(actionsOf(account().id).reposted[moon.id]).toBeUndefined();

  await order('people_from_x', { text: 'follow @NASA' });
  await order('people_from_x', { text: 'follow @NASA' });
  expect(relationsOf(account().id).following.x_nasa).toBeTruthy();
  expect(await order('people_from_x', { text: 'unfollow @NASA, follow @nobody_here_xyz' })).toMatchObject({
    done: expect.stringContaining('unfollowed @NASA, found no @nobody_here_xyz')
  });
  expect(relationsOf(account().id).following.x_nasa).toBeUndefined();
});

it('sees what people wrote to the company and answers by number', async () => {
  const somebody = saveProfile(nasa);
  const at = clock.now() - 3 * MINUTE;
  putPosts([writtenPost({ author: somebody, text: 'is V4 down?', at, replyTo: standing()[0] })]);
  const power = housePowers(getActor(firm)!).find(({ id }) => id === 'answer_from_x')!;
  expect(power.what).toContain('is V4 down?');
  const asked = postsBy(somebody.id)[0];
  await order('answer_from_x', { amount: numberOf(asked), text: 'Back in ten minutes.' });
  expect(standing()[0]).toMatchObject({ replyToId: asked.id, text: 'Back in ten minutes.' });
});

it('changes the profile, one line for each thing', async () => {
  const done = await order('profile_on_x', { text: 'bio: Now part of Tidepool.\nlocation: "Kingston"' });
  expect('done' in done && done.done).toContain('bio "Now part of Tidepool.", location "Kingston"');
  expect(account()).toMatchObject({ bio: 'Now part of Tidepool.', location: 'Kingston', name: 'DeepSeek' });
});

it('carries out an order given in words and says what was done and what not', async () => {
  const [v4] = standing();
  let asked = '';
  world.answer = ({ task, prompt }) => {
    if (task !== 'world.referee') return {};
    asked = prompt;
    return {
      check: 'their own post',
      possible: true,
      outcome: 'DeepSeek took down its announcement.',
      effects: [
        { id: 'delete_on_x', amount: null, text: `${numberOf(v4)}` },
        { id: 'delete_on_x', amount: null, text: 'words nobody wrote' }
      ],
      public: true,
      importance: 0.2,
      headline: null,
      kind: 'other',
      touches: [],
      later: [],
      towardsPlayer: 0
    };
  };
  const done = await enact(firm, 'delete the post about V4', { ordered: true });
  expect(asked).toContain(`${numberOf(v4)} (`);
  expect(done?.did).toEqual([expect.stringContaining('deleted 1 post of @deepseek_ai')]);
  expect(done?.failed).toEqual(['it does not say which post of the account is meant']);
  expect(storedPost(v4.id)?.status).toBe('deleted');
});
