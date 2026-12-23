import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { hurry, pendingTasks } from '@/kernel/scheduler';
import { officialOf } from '@/world/governments';
import { accountOfActor, me } from './accounts';
import { chanceOfRead } from './dm-rules';
import { sendMessage } from './dms';
import { comeBy } from './famous';
import { feedOf, prependOwn, showPending } from './feed';
import { finalMetrics } from './metrics';
import { allPeople, castLine, recalled } from './population';
import { putPosts, storedPost, writtenPost } from './posts';
import { createPost } from './publish';
import { accounts, dms, feeds } from './state';
import { closeTestWorld, openTestWorld, pass, verdict, world } from './test-world';
import type { StoredAccount } from './types';

/* What an ordinary person with a handful of followers meets on X. */

beforeEach(async () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 15), toFake: ['Date'] });
  await openTestWorld();
});
afterEach(() => {
  closeTestWorld();
  vi.useRealTimers();
});

const famous = (followers: number): StoredAccount => {
  const account: StoredAccount = {
    ...accountOfActor(allPeople()[0]),
    id: 'x_somebody_famous',
    handle: 'somebody_famous',
    name: 'Somebody Famous',
    provenance: 'mirrored',
    followers
  };
  accounts.set((s) => void (s.byId[account.id] = account));
  return account;
};

describe('a real account answers', () => {
  it('and its followers do everything readers do, not only like', async () => {
    const real = famous(110_000_000);
    const post = createPost({ text: 'nobody at my bakery knows what congress did this month' });
    comeBy({
      postId: post.id,
      accountId: real.id,
      handle: real.handle,
      does: 'reply',
      text: 'ok',
      at: clock.now()
    });
    await pass(2 * MINUTE);
    const { views, likes, reposts, quotes, bookmarks } = finalMetrics(storedPost(post.id)!);
    expect(views).toBeGreaterThan(100_000);
    expect(reposts).toBeGreaterThan(likes * 0.03);
    expect(bookmarks).toBeGreaterThan(likes * 0.01);
    expect(quotes).toBeGreaterThan(0);
    const { followers } = me()!;
    await pass(DAY);
    expect(me()!.followers - followers).toBeGreaterThan(views * 0.0001);
    expect(me()!.followers - followers).toBeLessThan(views * 0.002);
  });
});

describe('a message nobody has opened', () => {
  it('is looked at again later, and at once for whoever does not want to wait', async () => {
    const actor = allPeople().find(
      (p) => accountOfActor(p).dms === 'open' && !officialOf(p.handles.x ?? '')
    )!;
    const account = accountOfActor(actor);
    accounts.set((s) => {
      s.byId[account.id] = { ...account, followers: 40_000_000 };
    });
    const asked = vi.fn();
    world.answer = ({ task }) => {
      if (task === 'converse.x_dm') asked();
      return verdict();
    };
    await sendMessage({ accountId: me()!.id, toId: account.id, text: 'hello?' });
    await pass(MINUTE);
    if (asked.mock.calls.length) return;
    const waiting = () => pendingTasks('x.dm.answer');
    expect(waiting()).toHaveLength(1);
    expect(waiting()[0].at).toBeGreaterThan(clock.now() + HOUR);
    hurry(['x.dm.answer'], 0);
    expect(waiting()[0].at).toBeLessThanOrEqual(clock.now() + MINUTE);
    expect(dms.get().messages).toHaveLength(1);
    // Nobody goes through the same request for ever.
    await pass(12 * DAY);
    expect(waiting()).toHaveLength(0);
  });
  it('lies on the desk of a company sooner than with a star', () => {
    const stranger = {
      ...{ accepted: false, follows: false, reach: 1_200_000, familiarity: 0, sentiment: 0 },
      ...{ playerFollowers: 20, playerVerified: false, buzz: 0 }
    };
    expect(chanceOfRead({ ...stranger, kind: 'org' })).toBeGreaterThan(0.3);
    expect(chanceOfRead({ ...stranger, kind: 'public_figure' })).toBeLessThan(0.2);
  });
});

describe('what somebody remembers', () => {
  const notes = [
    'answered "do 50 pushups right now" with "bro i watched the pushups, all fifty"',
    'said that the puppy behind the bakery is called Biscuit',
    'followed the player on X',
    'answered "cereal at 4am" with "yes"',
    'answered "home alone 2" with "no"'
  ].map((text, at) => ({ at, text }));
  it('comes back when it is about that', () => {
    expect(recalled(notes)).toHaveLength(3);
    expect(recalled(notes, 'who remembers the puppy behind the bakery')).toContain(notes[1].text);
    expect(recalled(notes, 'did the pushups again, watched by nobody')[0]).toBe(notes[0].text);
    const actor = { ...allPeople()[1], relation: { sentiment: 10, familiarity: 12, notes } };
    expect(castLine(actor, 'zach', { about: 'the puppy behind the bakery' })).toContain('Biscuit');
  });
});

it('"For you" is not a list of what the player wrote', () => {
  const id = me()!.id;
  for (const text of ['one', 'two', 'three']) prependOwn(createPost({ text }).id, id);
  const own = (): number =>
    (feedOf('foryou')?.ids ?? []).filter((one) => storedPost(one)?.authorId === id).length;
  expect(own()).toBe(1);
  clock.advance(2 * HOUR);
  const other = writtenPost({ author: accountOfActor(allPeople()[2]), text: 'new', at: clock.now() });
  putPosts([other]);
  feeds.set((s) => void (s.byAccount[id].foryou!.pending = [other.id]));
  showPending('foryou');
  expect(own()).toBe(0);
});
