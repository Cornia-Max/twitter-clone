import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { mirror } from '@/mirror';
import * as fans from '@/world/fans';
import { setHolding } from '@/world/holdings';
import { accountById, me, saveProfile } from './accounts';
import { companyAccount } from './companies';
import { hastenReactions } from './hasten';
import { finalMetrics, followersAt } from './metrics';
import { createPost } from './publish';
import { standingOf } from './reputation';
import { accounts, life, posts, xNotifications } from './state';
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
import type { Id } from '@/contracts/common';
import type { StoredPost } from './types';

const lab = profile({
  handle: 'deepseek_ai',
  id: '7',
  name: 'DeepSeek',
  followers: 1_000_000,
  verified: 'gold'
});

/** The board gives the player the chair, or takes it away. */
async function chair(control: boolean): Promise<Id> {
  const { actorId } = saveProfile(lab);
  setHolding({
    companyId: actorId!,
    ...{ name: 'DeepSeek', share: 0, costCents: 0, since: clock.now(), control },
    seat: { title: 'Chief Executive Officer', since: clock.now() }
  });
  await pass(2000, 4);
  return actorId!;
}
const onTheWay = (id: Id): number => {
  const { followers, growth } = accounts.get().byId[id];
  return followersAt(followers, growth, Number.POSITIVE_INFINITY);
};

beforeEach(async () => {
  await openTestWorld();
  vi.spyOn(mirror, 'xProfile').mockImplementation(async (handle) =>
    handle.toLowerCase() === 'deepseek_ai' ? lab : null
  );
});
afterEach(() => {
  vi.useRealTimers();
  closeTestWorld();
});

it('is followed for the chair in the first days, and by more over the weeks', async () => {
  const own = me()!.id;
  expect(me()!.followers).toBeLessThan(5);
  await chair(true);
  expect(accountById(own)!.followers).toBeLessThan(1000);
  // The place vouches for its head: its logo stands next to the name.
  expect(accountById(own)).toMatchObject({ verified: 'blue', affiliation: { handle: 'deepseek_ai' } });
  await pass(5 * DAY, 40);
  const soon = accountById(own)!.followers;
  expect(soon).toBeGreaterThan(18_000);
  expect(soon).toBeLessThan(60_000);
  // Some of them have a name, and the notification counts the others.
  const news = xNotifications
    .get()
    .items.filter(({ kind, accountId }) => kind === 'follow' && accountId === own);
  expect(news.length).toBeGreaterThan(0);
  expect(news.reduce((sum, { others = 0 }) => sum + others, 0)).toBeGreaterThan(10_000);
  await pass(30 * DAY, 30);
  expect(accountById(own)!.followers).toBeGreaterThan(soon + 5000);
  // Whoever has the chair already gets nobody twice.
  const before = onTheWay(own);
  await chair(true);
  expect(onTheWay(own)).toBe(before);
});

it('loses some of them with the chair, and nobody comes for it any more', async () => {
  const own = me()!.id;
  const id = await chair(true);
  await pass(4 * DAY, 40);
  const [then, planned] = [accountById(own)!.followers, onTheWay(own)];
  expect(planned).toBeGreaterThan(then + 5000);
  await chair(false);
  expect(companyAccount(id)).toBeUndefined();
  expect(accountById(own)).toMatchObject({ verified: 'none' });
  expect(accountById(own)!.affiliation).toBeUndefined();
  expect(onTheWay(own)).toBeLessThan(then);
  expect(onTheWay(own)).toBeGreaterThan(then * 0.6);
  expect(accounts.get().byId[own].growth!.some(({ placeId }) => placeId)).toBe(false);
});

it('gives it to somebody who sat there before this was thought of', async () => {
  const own = me()!.id;
  await chair(true);
  life.set((s) => void (s.heads = {}));
  accounts.set((s) => {
    s.byId[own].followers = 12;
    s.byId[own].growth = [];
  });
  const next = await reopen();
  const state = await import('./state');
  await next.pass(2000, 4);
  expect(state.life.get().heads).not.toEqual({});
  expect(state.accounts.get().byId[own].growth!.length).toBeGreaterThan(0);
  next.closeTestWorld();
});

it('does not wait for an answer about the place that never comes', async () => {
  vi.spyOn(fans, 'comeUnder').mockReturnValue(new Promise(() => {}));
  const own = me()!.id;
  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true });
  await chair(true);
  expect(onTheWay(own)).toBeLessThan(5);
  await vi.advanceTimersByTimeAsync(MINUTE);
  expect(onTheWay(own)).toBeGreaterThan(18_000);
});

it('is read by those who follow the place, who are not counted as followers', async () => {
  const own = me()!.id;
  expect(standingOf(own).office).toBe(0);
  const id = await chair(true);
  expect(standingOf(own)).toMatchObject({ office: 250_000 });
  expect(standingOf(own).followers).toBeLessThan(1000);
  // The place itself has only its own.
  expect(standingOf(companyAccount(id)!.id).office).toBe(0);
  world.answer = () => verdict({ quality: 5, hook: 5 });
  const post = createPost({ text: 'First week in the job. I have a lot to learn.' });
  await pass(5 * MINUTE, 10);
  const { views, likes } = finalMetrics(posts.get().byId[post.id]);
  expect(views).toBeGreaterThan(8000);
  expect(likes).toBeGreaterThan(60);
});

it('lets the numbers under the replies keep pace with the post they stand under', async () => {
  await chair(true);
  world.answer = ({ prompt }) => {
    const [first, second] = handlesIn(prompt);
    const line = { kind: 'reply', to: 0, appeal: 9, feeling: 1, gif: '', minutes: 1 };
    return verdict({
      quality: 9,
      hook: 9,
      replies: [
        { ...line, by: first, text: 'Read all of it, twice' },
        { ...line, by: second, text: 'Nobody here expected that' }
      ]
    });
  };
  const post = createPost({ text: 'We are doubling what everybody gets for the same money.' });
  await pass(MINUTE);
  const under = (): StoredPost[] =>
    Object.values(posts.get().byId).filter(({ replyToId }) => replyToId === post.id);
  const own = me()!.id;
  const lasting = accounts.get().byId[own].growth!.filter(({ placeId }) => placeId);
  expect(under().length).toBeGreaterThan(0);
  expect(under().some(({ waves }) => waves!.some(({ tau }) => tau > HOUR / 2))).toBe(true);
  const end = under().map((reply) => finalMetrics(reply).likes);
  hastenReactions(0);
  const waves = under().flatMap((reply) => reply.waves!.map((wave) => ({ ...wave, born: reply.createdAt })));
  expect(Math.max(...waves.map(({ tau }) => tau))).toBeLessThan(MINUTE);
  for (const { at, born } of waves) expect(at).toBeGreaterThanOrEqual(born);
  expect(under().map((reply) => finalMetrics(reply).likes)).toEqual(end);
  // People who come for the chair take their weeks, however fast others answer.
  expect(accounts.get().byId[own].growth!.filter(({ placeId }) => placeId)).toEqual(lasting);
});
