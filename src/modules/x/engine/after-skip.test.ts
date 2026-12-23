import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { ambient } from './ambient';
import { feedOf, isBehind, refillFeed, showPending } from './feed';
import { importPosts, storedPost, viewPost } from './posts';
import { life, posts } from './state';
import { nextToRefresh } from './sync';
import { closeTestWorld, openTestWorld, verdict, world } from './test-world';
import type { MirrorXPost } from '@/contracts/mirror';

const REAL = Date.UTC(2026, 11, 23, 18);
/** A post as the mirror hands it over: with the id X gave it then, and its date moved into this world. */
const post = (written: number, extra: Partial<MirrorXPost> = {}): MirrorXPost => {
  const id = `${BigInt(written - 1_288_834_974_657) << 22n}`;
  return {
    id,
    handle: 'daily',
    name: 'Daily',
    avatarUrl: '',
    text: 'Something that is new today',
    createdAt: clock.fromReal(written),
    likes: 100,
    reposts: 10,
    replies: 5,
    views: 10_000,
    media: [],
    sourceUrl: `https://x.com/daily/status/${id}`,
    ...extra
  };
};
const dateOf = (source: MirrorXPost): number => storedPost(source.id)!.createdAt;

beforeEach(async () => {
  vi.useFakeTimers({ now: REAL, toFake: ['Date'] });
  await openTestWorld();
  world.answer = () => verdict();
});
afterEach(async () => {
  await closeTestWorld();
  vi.useRealTimers();
});

it('shows what is on X now as old as it is, and leaves what was read before the skip where it was', () => {
  const read = post(REAL - 3 * HOUR);
  importPosts([read]);
  clock.advance(7 * DAY);
  const [older, newer, other, old] = [
    post(REAL - 5 * HOUR),
    post(REAL - HOUR),
    post(REAL - 2 * HOUR, { handle: 'weekly' }),
    post(REAL - 30 * DAY, { handle: 'weekly' })
  ];
  importPosts([older, read, newer, other, old]);
  expect(dateOf(read)).toBe(REAL - 3 * HOUR);
  // Its author has written something since that was here already.
  expect(dateOf(older)).toBe(REAL - 5 * HOUR);
  expect(clock.now() - dateOf(newer)).toBe(HOUR);
  expect(clock.now() - dateOf(other)).toBe(2 * HOUR);
  expect(dateOf(old)).toBe(REAL - 30 * DAY);
  // Read again later it stays.
  clock.advance(DAY);
  importPosts([newer]);
  expect(clock.now() - dateOf(newer)).toBe(DAY + HOUR);
});

it('never dates a post later than what answers or quotes it', () => {
  const parent = post(REAL - 4 * HOUR, { handle: 'first' });
  const answer = post(REAL - 3 * HOUR, { replyToId: parent.id });
  importPosts([answer]);
  clock.advance(7 * DAY);
  importPosts([parent]);
  expect(dateOf(parent)).toBe(REAL - 4 * HOUR);
});

it('never counts backwards under a post when it is read again', () => {
  const source = post(REAL - HOUR);
  importPosts([source]);
  clock.advance(7 * DAY);
  const shown = viewPost(storedPost(source.id)!).metrics;
  expect(shown.views).toBeGreaterThan(10_000);
  importPosts([{ ...source, views: 10_200, likes: 101 }]);
  const again = viewPost(storedPost(source.id)!).metrics;
  expect(again.views).toBeGreaterThanOrEqual(shown.views);
  expect(again.likes).toBeGreaterThanOrEqual(shown.likes);
});

it('writes the posts of the last hours again when the first attempt was lost', async () => {
  life.set((s) => void (s.lastAmbientAt = clock.now()));
  clock.advance(7 * DAY);
  const before = life.get().lastAmbientAt;
  let calls = 0;
  world.answer = ({ prompt }) => {
    calls++;
    if (calls === 1) throw new Error('page closed');
    const by = /<cast>\n@?(\w+)/.exec(prompt)?.[1] ?? '';
    return {
      posts: [
        {
          by,
          kind: 'post',
          target: 0,
          text: 'Back from the shops',
          appeal: 3,
          gif: '',
          picture: '',
          sketch: ''
        }
      ]
    };
  };
  await ambient(clock.now()).catch(() => undefined);
  expect(life.get().lastAmbientAt).toBe(before);
  vi.setSystemTime(Date.now() + 5 * MINUTE);
  await ambient(clock.now());
  expect(calls).toBe(2);
  expect(life.get().lastAmbientAt).toBeGreaterThan(before + 6 * DAY);
});

it('starts a new page after days that were skipped', () => {
  const some = (from: number, count: number, name: string): string[] =>
    importPosts(
      Array.from({ length: count }, (_, i) => post(from - i * 7 * MINUTE, { handle: `${name}${i}`, name }))
    );
  const old = some(REAL - 3 * HOUR, 30, 'old');
  refillFeed('foryou');
  expect(feedOf('foryou')!.ids.length).toBeGreaterThan(20);
  clock.advance(7 * DAY);
  some(REAL - MINUTE, 20, 'new');
  refillFeed('foryou');
  showPending('foryou');
  const { ids } = feedOf('foryou')!;
  expect(ids.length).toBeGreaterThan(9);
  expect(ids.filter((id) => old.includes(id))).toEqual([]);
});

it('notices that the top of a timeline is from another day', () => {
  const source = post(REAL - HOUR);
  importPosts([source]);
  expect(isBehind([source.id])).toBe(false);
  clock.advance(7 * DAY);
  expect(isBehind([source.id])).toBe(true);
  expect(isBehind([])).toBe(false);
  posts.set((s) => void (s.byId[source.id].createdAt = clock.now() - HOUR));
  expect(isBehind([source.id])).toBe(false);
  expect(nextToRefresh(5).length).toBe(5);
});
