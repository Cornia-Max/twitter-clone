import { afterEach, beforeEach, expect, it } from 'vitest';
import { clock, MINUTE } from '@/kernel/clock';
import { crowd } from '@/world/personas';
import { accountOfActor, me } from './accounts';
import { createPost } from './publish';
import { patchPost, putPosts, repliesTo, writtenPost } from './posts';
import { personOf } from './population';
import { inPlace, threadOf } from './selectors';
import { posts } from './state';
import { closeTestWorld, openTestWorld } from './test-world';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { StoredPost } from './types';

let own: StoredPost;
let people: Actor[] = [];
const now = (): number => clock.now() + MINUTE;
const texts = (ids: Id[]): string[] => ids.map((id) => posts.get().byId[id].text);
/** A comment with so many likes. */
function comment(
  by: number,
  text: string,
  likes: number,
  under: StoredPost = own,
  at = clock.now()
): StoredPost {
  const reply = writtenPost({ author: accountOfActor(people[by]), text, at, replyTo: under });
  reply.metrics.likes = likes;
  putPosts([reply]);
  return reply;
}
const post = (text: string, replyToId?: Id): StoredPost => {
  const { id } = createPost({ text, replyToId });
  return posts.get().byId[id];
};
const like = (post: StoredPost, likes: number): void =>
  patchPost(post.id, (p) => void (p.metrics.likes = likes));

beforeEach(async () => {
  await openTestWorld();
  own = post('We just opened our office in Kingston');
  people = Object.keys(crowd.get().lives)
    .slice(0, 8)
    .flatMap((id) => personOf(id) ?? []);
});
afterEach(closeTestWorld);

it('leaves comments where they are while somebody reads them, however the likes grow', () => {
  const first = comment(0, 'first', 90);
  const second = comment(1, 'second', 40);
  const page = threadOf(own, now());
  expect(texts(page.groups.map(([id]) => id))).toEqual(['first', 'second']);

  like(second, 5000);
  comment(2, 'late and loved', 9000);
  const later = threadOf(own, now(), { shown: page });
  expect(texts(later.groups.map(([id]) => id))).toEqual(['first', 'second', 'late and loved']);
  // Whoever opens the page afresh sees the best first.
  expect(texts(threadOf(own, now()).groups.map(([id]) => id))).toEqual(['late and loved', 'second', 'first']);
  expect(first.id).toBe(later.groups[0][0]);
});

it('keeps the answer that stands under a comment', () => {
  const first = comment(0, 'first', 90);
  const answer = comment(1, 'answer', 3, first);
  const page = threadOf(own, now());
  expect(texts(page.groups[0])).toEqual(['first', 'answer']);
  comment(2, 'better answer', 800, first);
  expect(threadOf(own, now(), { shown: page }).groups[0][1]).toBe(answer.id);
  expect(texts(threadOf(own, now()).groups[0])).toEqual(['first', 'better answer']);
});

it('puts what the player writes on top at once, and drops what was deleted', () => {
  const first = comment(0, 'first', 90);
  comment(1, 'second', 40);
  const page = threadOf(own, now());
  post('thank you all', own.id);
  patchPost(first.id, (p) => void (p.status = 'deleted'));
  const later = threadOf(own, now(), { shown: page });
  expect(texts(later.groups.map(([id]) => id))).toEqual(['thank you all', 'second']);
  expect(repliesTo(own.id, now()).some(({ authorId }) => authorId === me()?.id)).toBe(true);
});

it('holds new comments back in an order the player chose', () => {
  comment(0, 'old', 1, own, clock.now() - MINUTE);
  const page = threadOf(own, now(), { order: 'recent' });
  comment(1, 'new', 1);
  const later = threadOf(own, now(), { order: 'recent', shown: page });
  expect(texts(later.groups.map(([id]) => id))).toEqual(['old']);
  expect(later.waiting).toBe(1);
  const again = threadOf(own, now(), { order: 'recent' });
  expect(texts(again.groups.map(([id]) => id))).toEqual(['new', 'old']);
  expect(again.waiting).toBe(0);
});

it('sorts by likes when asked to', () => {
  comment(0, 'few', 2);
  comment(1, 'many', 700);
  const page = threadOf(own, now(), { order: 'likes' });
  expect(texts(page.groups.map(([id]) => id))).toEqual(['many', 'few']);
});

it('splits an order into own, kept and new', () => {
  expect(inPlace(['a', 'b'], [], () => true)).toEqual({ own: [], kept: [], fresh: ['a', 'b'] });
  expect(inPlace(['x', 'b', 'a', 'me'], ['a', 'gone', 'b'], (id) => id === 'me')).toEqual({
    own: ['me'],
    kept: ['a', 'b'],
    fresh: ['x']
  });
});
