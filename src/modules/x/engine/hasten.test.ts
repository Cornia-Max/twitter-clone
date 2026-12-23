import { afterEach, beforeEach, expect, it } from 'vitest';
import { clock, HOUR, MINUTE, SECOND } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { hastenReactions } from './hasten';
import { addWave, finalMetrics, metricsAt } from './metrics';
import { patchPost, repliesTo, storedPost } from './posts';
import { createPost } from './publish';
import { posts } from './state';
import { closeTestWorld, handlesIn, openTestWorld, pass, verdict, world } from './test-world';
import type { StoredPost } from './types';

beforeEach(() => openTestWorld());
afterEach(closeTestWorld);

const written = (id: string): StoredPost[] =>
  Object.values(posts.get().byId).filter((post) => post.rootId === id && post.id !== id);

it('brings what people make of a post into the time the player wants to wait, in the same order', async () => {
  world.answer = ({ prompt }) => {
    const [first, second, third] = handlesIn(prompt);
    const line = { kind: 'reply', appeal: 5, feeling: 1, gif: '' };
    return verdict({
      quality: 9,
      hook: 9,
      replies: [
        { ...line, by: first, to: 0, text: 'Which GPU did you use?', minutes: 20 },
        { ...line, by: second, to: 1, text: 'He said so above, an A100', minutes: 90 },
        { ...line, by: third, to: 0, text: 'Nice, saving this', minutes: 240 }
      ]
    });
  };
  const post = createPost({ text: 'Trained a small model on one rented A100 in four hours. Notes below.' });
  await pass(MINUTE);
  const now = clock.now();
  const before = written(post.id).toSorted((a, b) => a.createdAt - b.createdAt);
  expect(before.length).toBeGreaterThan(1);
  expect(before.at(-1)!.createdAt).toBeGreaterThan(now + 10 * MINUTE);
  const end = finalMetrics(storedPost(post.id)!);

  hastenReactions(MINUTE);
  const after = written(post.id).toSorted((a, b) => a.createdAt - b.createdAt);
  expect(after.map(({ id }) => id)).toEqual(before.map(({ id }) => id));
  expect(after.at(-1)!.createdAt).toBeLessThanOrEqual(clock.now() + MINUTE);
  // The notification comes with the reply, not before and not after it.
  const arrivals = pendingTasks('x.arrive');
  expect(arrivals.length).toBeGreaterThan(0);
  for (const { at, payload } of arrivals) expect(at).toBe(storedPost(payload.postId)!.createdAt);

  // The same number of people like it in the end, only sooner.
  const { metrics, waves } = storedPost(post.id)!;
  expect(finalMetrics(storedPost(post.id)!).likes).toBe(end.likes);
  expect(metricsAt(metrics, waves, clock.now() + 2 * MINUTE).views).toBeGreaterThan(end.views * 0.95);

  await pass(2 * MINUTE);
  expect(repliesTo(post.id).length).toBeGreaterThan(0);
  const planned = structuredClone(posts.get().byId);
  hastenReactions(MINUTE);
  expect(posts.get().byId).toEqual(planned);
});

it('lets the numbers of a loud post climb where everybody can watch, also when answers come at once', () => {
  const post = createPost({ text: 'Claude is free for every nurse in the country from today.' });
  const now = clock.now();
  const loud = { views: 1_100_000, likes: 17_003, reposts: 4501, replies: 0, quotes: 77, bookmarks: 1301 };
  patchPost(post.id, (p) => addWave(p, { at: now, tau: 6 * HOUR, ...loud }, now));
  const end = finalMetrics(storedPost(post.id)!);

  hastenReactions(0);
  const { metrics, waves } = storedPost(post.id)!;
  const seen = (after: number): number => metricsAt(metrics, waves, now + after).views / end.views;
  expect(seen(5 * SECOND)).toBeLessThan(0.05);
  expect(seen(30 * SECOND)).toBeGreaterThan(0.2);
  expect(seen(2 * MINUTE)).toBeGreaterThan(0.9);
  expect(finalMetrics(storedPost(post.id)!)).toEqual(end);

  // The next second finds nothing left to do.
  const planned = structuredClone(storedPost(post.id));
  hastenReactions(0);
  expect(storedPost(post.id)).toEqual(planned);
});
