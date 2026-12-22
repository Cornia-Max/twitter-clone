import { afterEach, beforeEach, expect, it } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { pendingTasks } from '@/kernel/scheduler';
import { hastenReactions } from './hasten';
import { finalMetrics, metricsAt } from './metrics';
import { repliesTo, storedPost } from './posts';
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
