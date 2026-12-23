import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { cancelTask, pendingTasks } from '@/kernel/scheduler';
import { agreements } from '@/world/agreements';
import { converse, getActor, rememberActor } from '@/world/actors';
import { issueCard, money, openAccount } from '@/world/money';
import { mirror } from '@/mirror';
import {
  accountById,
  addWave,
  createPost,
  me,
  myId,
  patchAccount,
  patchPost,
  putPosts,
  storedPost
} from '../../engine';
import { allPeople } from '../../engine/population';
import { posts, xNotifications } from '../../engine/state';
import { auction, campaignOf, ads, launch, resultsAt } from './ads';
import { newArticle, publishArticle, readingMinutes, writeArticle } from './articles';
import {
  answerMember,
  communities,
  communityOf,
  communityPosts,
  createCommunity,
  deleteCommunity,
  discoverCommunities
} from './communities';
import { creatorOf, earnings, requirements, setPayoutAccount, startEarning } from './creator';
import { createFolder, folders, listPosts, lists, moveToFolder, saveList, toggleMember } from './lists';
import {
  brandMark,
  brandsPerDay,
  brandWrites,
  mentionsAny,
  partners,
  postWorth,
  scoutBrands
} from './partners';
import { join, leave, membershipOf, planOf, premium, startPremium } from './premium';
import { xPowers } from './powers';
import { deactivate, setProtected } from './privacy';
import {
  findSpaces,
  hostSpace,
  keepTalking,
  leaveSpace,
  listenersAt,
  spaceOf,
  spaces,
  speak
} from './spaces';
import { organicViews, seriesOf, totalsOf } from './stats';
import { startMore } from './index';
// Last: it remembers what a new world looks like, with everything above in it.
import { closeTestWorld, openTestWorld, pass, verdict, world } from '../../engine/test-world';
import type { Agreement } from '@/contracts/agreements';
import type { StoredPost } from '../../engine';
import type { Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

const OFFER = {
  company: 'Lumadesk',
  product: 'Lamps for people who work at night.',
  tone: 'friendly',
  followers: 900,
  colour: '#113355',
  message: 'Hi, we make desk lamps and liked your post.',
  subject: 'A lamp for you',
  opening: 300,
  wants: 'One post that shows the lamp by Friday.',
  catch: 'They want to approve the text.',
  signedBy: 'Mara Lind'
};
let stops: Unsubscribe[] = [];
beforeEach(async () => {
  await openTestWorld();
  world.answer = ({ task }) => (task === 'x.brands' ? OFFER : verdict());
  stops = startMore();
});
afterEach(() => {
  for (const stop of stops) stop();
  closeTestWorld();
});

const balance = (id: string): number => money.get().accounts[id].balanceCents;
const mine = (): string => myId() as string;
/** A checking account with a card. */
function wallet(cents: number): { source: PaySource; accountId: string } {
  const account = openAccount({
    kind: 'checking',
    institution: 'chase',
    name: 'Checking',
    balanceCents: cents
  });
  const card = issueCard({ accountId: account.id, kind: 'debit', label: 'Debit' });
  return { source: { cardId: card.id }, accountId: account.id };
}
/** A post of the player seen this often, all of it long ago enough to have arrived. */
function seen(id: string, views: number, daysAgo: number, patch: Partial<StoredPost> = {}): void {
  const at = clock.now() - daysAgo * DAY;
  putPosts([
    {
      id,
      authorId: mine(),
      text: `Post ${id}`,
      media: [],
      createdAt: at,
      metrics: { likes: 0, reposts: 0, replies: 0, quotes: 0, bookmarks: 0, views: 0 },
      waves: [
        {
          at,
          tau: HOUR,
          views,
          likes: Math.round(views / 50),
          reposts: 0,
          replies: 0,
          quotes: 0,
          bookmarks: 0
        }
      ],
      provenance: 'player',
      status: 'live',
      whoCanReply: 'everyone',
      judgedAt: at,
      ...patch
    } as StoredPost
  ]);
}

describe('premium', () => {
  it('charges and gives the features and the check mark in the same moment, without a photo too', async () => {
    const { source, accountId } = wallet(50_000);
    expect(join('premium', 'month', source)).toEqual({ ok: true });
    expect(balance(accountId)).toBe(50_000 - 800);
    expect(me()).toMatchObject({ plan: 'premium', verified: 'blue' });
    expect(xNotifications.get().items.some(({ text }) => text?.includes('blue checkmark'))).toBe(true);
    await pass(3 * DAY);
    expect(me()?.verified).toBe('blue');
  });
  it('takes the check mark away when the plan has none', () => {
    const { source } = wallet(50_000);
    join('premium', 'month', source);
    join('basic', 'month', source);
    expect(me()).toMatchObject({ plan: 'basic', verified: 'none' });
    join('plus', 'month', source);
    expect(me()?.verified).toBe('blue');
  });
  it('gives it to those who had paid and were still waiting for a review', () => {
    const { source } = wallet(50_000);
    join('premium', 'month', source);
    patchAccount(mine(), (a) => void (a.verified = 'none'));
    premium.set((s) => {
      delete s.byAccount[mine()].reviewedAt;
      Object.assign(s.byAccount[mine()], { reviewAt: clock.now() + DAY });
    });
    startPremium().forEach((stop) => stop());
    expect(me()?.verified).toBe('blue');
    expect(membershipOf()?.reviewedAt).toBeDefined();
  });
  it('keeps everything until the paid period is over after canceling', async () => {
    const { source } = wallet(50_000);
    join('basic', 'month', source);
    leave();
    await pass(20 * DAY);
    expect(planOf()).toBe('basic');
    await pass(15 * DAY);
    expect(planOf()).toBeUndefined();
    expect(me()?.plan).toBeUndefined();
  });
  it('says no to a card without money and to a company plan without a company', () => {
    const { source } = wallet(100);
    expect(join('plus', 'year', source).ok).toBe(false);
    expect(join('org_basic', 'month', source).ok).toBe(false);
    expect(membershipOf()).toBeUndefined();
  });
});

describe('numbers', () => {
  it('spreads views over the days they came in and adds up again', () => {
    seen('101', 9000, 3);
    seen('102', 1000, 10);
    const series = seriesOf(mine(), 28);
    expect(series).toHaveLength(28);
    expect(totalsOf(series).views).toBe(10_000);
    expect(totalsOf(seriesOf(mine(), 7)).views).toBe(9000);
  });
  it('counts promoted posts out of what X pays for', () => {
    seen('101', 9000, 3);
    seen('102', 5000, 3, { promoted: true });
    expect(organicViews(mine(), clock.now() - 28 * DAY, clock.now())).toBe(9000);
  });
});

describe('earning', () => {
  it('holds the published bar and then pays into the bank', async () => {
    const { source, accountId } = wallet(50_000);
    expect(startEarning('revenue').ok).toBe(false);
    join('premium', 'month', source);
    patchAccount(mine(), (a) => {
      a.verified = 'blue';
      a.followers = 60_000;
    });
    seen('101', 6_000_000, 5);
    expect(requirements(mine(), 'revenue').every(({ met }) => met)).toBe(true);
    expect(startEarning('revenue').ok).toBe(false);
    setPayoutAccount(accountId);
    expect(startEarning('revenue').ok).toBe(true);
    const from = clock.now();
    clock.advance(1000);
    seen('102', 8_000_000, 0);
    const before = balance(accountId);
    await pass(16 * DAY);
    // The payout falls into the last step of that time and may still be on its way.
    const [payout] = await vi.waitFor(() => {
      const { payouts } = creatorOf();
      expect(payouts).not.toHaveLength(0);
      return payouts;
    }, 20_000);
    const paid = payout.revenueCents + payout.subscriptionCents;
    expect(paid).toBeGreaterThan(4000);
    expect(balance(accountId) - before).toBe(paid);
    expect(earnings(mine(), from, from + DAY).impressions).toBeGreaterThan(0);
  });
});

describe('ads', () => {
  const base = {
    seed: 'a',
    cents: 5000,
    objective: 'reach' as const,
    audience: { region: 'worldwide' as const, topics: [] },
    quality: 0.5,
    fits: false,
    day: 0,
    link: false
  };
  it('sells fewer views to rich regions and brings followers when asked for them', () => {
    const { views } = auction(base);
    expect(views).toBeGreaterThan(6000);
    expect(views).toBeLessThan(25_000);
    expect(auction({ ...base, audience: { region: 'us', topics: [] } }).views).toBeLessThan(views);
    const sum = (objective: 'reach' | 'followers'): number =>
      Array.from({ length: 60 }, (_, i) =>
        auction({ ...base, seed: `s${i}`, objective, cents: 50_000 })
      ).reduce((total, day) => total + day.follows, 0);
    expect(sum('followers')).toBeGreaterThan(sum('reach'));
  });
  it('charges day by day, shows the post to strangers and stops by itself', async () => {
    const { source, accountId } = wallet(50_000);
    seen('101', 100, 3);
    const audience = { region: 'worldwide' as const, topics: [] };
    expect(
      launch({ postId: '101', objective: 'reach', audience, dailyCents: 1000, days: 2, source })
    ).toEqual({
      ok: true
    });
    const [id] = Object.keys(ads.get().items);
    await pass(4 * DAY, 12);
    const campaign = campaignOf(id);
    expect(campaign?.status).toBe('ended');
    expect(balance(accountId)).toBe(50_000 - 2000);
    expect(resultsAt(campaign!).views).toBeGreaterThan(1500);
    expect(storedPost('101')?.promoted).toBe(true);
  });
  it('pauses when the card is declined', async () => {
    const { source } = wallet(700);
    seen('101', 100, 3);
    launch({
      postId: '101',
      objective: 'reach',
      audience: { region: 'worldwide', topics: [] },
      dailyCents: 600,
      days: 3,
      source
    });
    await pass(3 * DAY, 9);
    expect(Object.values(ads.get().items)[0].status).toBe('paused');
    expect(xNotifications.get().items.some(({ text }) => text?.includes('couldn’t charge'))).toBe(true);
  });
});

describe('partnerships', () => {
  it('leaves small accounts alone and writes to large ones more often', () => {
    expect(brandsPerDay(9000, 1)).toBe(0);
    expect(brandsPerDay(60_000, 0)).toBeLessThan(0.15);
    expect(brandsPerDay(5_000_000, 0)).toBeGreaterThan(1);
    expect(brandsPerDay(1e9, 1)).toBeLessThanOrEqual(2.5);
  });
  it('brings the few offers that count when weeks are skipped', () => {
    seen('loud', 40_000_000, 1);
    const offers = (from: number): number => {
      let count = 0;
      for (let half = 0; half < 28; half++) {
        scoutBrands(mine(), from + half * 12 * HOUR);
        for (const { id } of pendingTasks('x.brands')) {
          cancelTask(id);
          count++;
        }
      }
      return count;
    };
    const lived = offers(clock.now());
    const speed = vi.spyOn(clock, 'speed').mockReturnValue(0);
    const skipped = offers(clock.now() + 14 * DAY);
    speed.mockRestore();
    expect(lived).toBeGreaterThan(6);
    expect(skipped).toBeGreaterThan(1);
    expect(skipped).toBeLessThan(5);
  });
  it('knows a brand under any spelling', () => {
    expect(mentionsAny('Trying @LumaDesk this week', ['Luma Desk'])).toBe(true);
    expect(mentionsAny('Trying a desk this week', ['Luma Desk'])).toBe(false);
  });
  it('draws a safe logo', () => {
    const mark = decodeURIComponent(brandMark('<script>', 'red;"onload='));
    expect(mark).not.toMatch(/script|onload/);
    expect(mark).toContain('>S<');
  });
  it('is worth what has been seen, not what the newest post may still get', () => {
    const at = clock.now();
    seen('new', 0, 0);
    patchPost('new', (p) => addWave(p, { at, tau: 6 * HOUR, views: 40_000 }, at));
    expect(postWorth(mine(), at + MINUTE).views).toBeLessThan(500);
    expect(postWorth(mine(), at + 3 * DAY).views).toBeGreaterThan(39_000);
  });
  it('lets a brand write with a budget that fits the reach', async () => {
    vi.spyOn(mirror, 'domain').mockResolvedValue({ registered: false } as never);
    for (let i = 0; i < 5; i++) seen(`10${i}`, 80_000, i + 1);
    expect(postWorth(mine())).toMatchObject({ views: 80_000, low: 96_000, high: 256_000 });
    await brandWrites(mine(), clock.now());
    const [approach] = partners.get().approaches;
    const brand = getActor(approach.actorId);
    expect(approach.name).toBe('Lumadesk');
    expect(brand).toMatchObject({ kind: 'org', real: false });
    expect(brand?.relation.notes.at(-1)?.text).toMatch(/approve the text/);
  });
  it('labels the post a signed contract pays for', async () => {
    agreements.set((s) => {
      s.items.a1 = {
        id: 'a1',
        status: 'signed',
        counterpartyName: 'Lumadesk',
        offeredAt: clock.now(),
        obligations: [
          {
            id: 'o1',
            by: 'player',
            status: 'open',
            text: 'One post',
            check: { kind: 'x_post', mentions: ['Lumadesk'] }
          },
          {
            id: 'o2',
            by: 'counterparty',
            status: 'open',
            text: '$300',
            check: { kind: 'payment', amountCents: 30_000 }
          }
        ]
      } as unknown as Agreement;
    });
    const plain = createPost({ text: 'Nothing to see here' });
    const paid = createPost({ text: 'Working late with the @lumadesk lamp' });
    expect(storedPost(plain.id)?.paidBy).toBeUndefined();
    expect(storedPost(paid.id)?.paidBy).toBe('Lumadesk');
  });
});

describe('communities', () => {
  const form = {
    name: 'Tiny models',
    purpose: 'People who train small models at home',
    rules: ['Be kind.'],
    access: 'approval' as const
  };
  it('start with their founder; whoever asks waits for a moderator', async () => {
    patchAccount(mine(), (a) => void (a.followers = 4000));
    const made = createCommunity(form);
    if (typeof made === 'string') throw new Error(made);
    expect(typeof createCommunity(form)).toBe('string');
    await pass(4 * DAY);
    const asking = Object.keys(communityOf(made.id)?.requests ?? {});
    expect(asking.length).toBeGreaterThan(0);
    answerMember(made.id, asking[0], true);
    expect(communityOf(made.id)?.named[asking[0]]).toBeDefined();
  });
  it('keep their posts to themselves', () => {
    const made = createCommunity({ ...form, access: 'open' });
    if (typeof made === 'string') throw new Error(made);
    const post = createPost({ text: 'Hello club', communityId: made.id });
    expect(communityPosts(made.id).map(({ id }) => id)).toEqual([post.id]);
    expect(listPosts([mine()])).not.toContain(post.id);
    deleteCommunity(made.id);
    expect(communities.get().byId[made.id]).toBeUndefined();
  });
});

describe('lists, folders and articles', () => {
  it('show the newest posts of their members', () => {
    seen('101', 10, 3);
    seen('102', 10, 1);
    const id = saveList({ name: 'Me', description: '', private: true });
    toggleMember(id as string, mine());
    expect(listPosts(lists.get().items[id as string].memberIds)).toEqual(['102', '101']);
  });
  it('keep a bookmark in one folder, for subscribers only', () => {
    expect(createFolder('Papers').ok).toBe(false);
    join('basic', 'month', wallet(10_000).source);
    const a = createFolder('Papers').id as string;
    const b = createFolder('Later').id as string;
    moveToFolder('1', a);
    moveToFolder('1', b);
    expect(folders.get().items[a].postIds).toEqual([]);
    expect(folders.get().items[b].postIds).toEqual(['1']);
  });
  it('publish an article once it says something', () => {
    join('premium', 'month', wallet(10_000).source);
    const id = newArticle() as string;
    writeArticle(id, { title: 'Small is fine', body: 'Too short.' });
    expect(() => publishArticle(id)).toThrow();
    writeArticle(id, { body: 'Small models are fine for most things people do all day. '.repeat(5) });
    const post = publishArticle(id);
    expect(storedPost(post.id)?.article?.title).toBe('Small is fine');
    expect(readingMinutes('word '.repeat(900))).toBeGreaterThanOrEqual(3);
  });
});

describe('privacy', () => {
  it('hides a deactivated account and erases it after a month', async () => {
    const id = mine();
    const post = createPost({ text: 'Goodbye' });
    deactivate();
    expect(accountById(id)?.deactivatedAt).toBeDefined();
    await pass(31 * DAY);
    expect(posts.get().byId[post.id]?.status ?? 'deleted').toBe('deleted');
  });
  it('protects posts', () => {
    setProtected(true);
    expect(me()?.protected).toBe(true);
    setProtected(false);
    expect(me()?.protected).toBeFalsy();
  });
});

describe('spaces', () => {
  const handles = (prompt: string): string[] => [...prompt.matchAll(/^@(\w+): /gm)].map(([, h]) => h);
  it('finds rooms, and lines are said one after the other', async () => {
    world.answer = ({ task, prompt }) => {
      const [a, b] = handles(prompt);
      if (task === 'x.spaces')
        return { rooms: [{ title: 'late night evals', host: a, speakers: [a, b], listeners: 40 }] };
      if (task === 'x.space')
        return {
          lines: [
            { by: a, text: 'I do not trust averages.' },
            { by: b, text: 'Why not?' }
          ]
        };
      return verdict();
    };
    await findSpaces([]);
    const [room] = Object.values(spaces.get().byId);
    expect(room.speakerIds).not.toContain(room.hostId);
    expect(listenersAt(room, clock.now())).toBeGreaterThan(5);
    await keepTalking(room.id);
    const lines = spaceOf(room.id)?.lines ?? [];
    expect(lines).toHaveLength(2);
    expect(lines[1].at).toBeGreaterThan(lines[0].at + 1000);
  });
  it('ends with its host, and what was not said yet is never said', () => {
    const room = hostSpace('small models');
    if (typeof room === 'string') throw new Error(room);
    speak(room.id, 'Anybody here?');
    expect(spaceOf(room.id)?.lines).toHaveLength(1);
    clock.advance(1000);
    leaveSpace();
    expect(spaceOf(room.id)?.endsAt).toBeLessThanOrEqual(clock.now());
    expect(spaces.get().joined).toBeNull();
  });
});

it('keeps money whole', () => {
  expect(
    Object.values(money.get().accounts).every(({ balanceCents }) => Number.isInteger(balanceCents))
  ).toBe(true);
});

describe('who answers a post of the player', () => {
  const answers = (postId: string) =>
    Object.values(posts.get().byId).filter(({ replyToId, quoteId }) => [replyToId, quoteId].includes(postId));
  it('has their say under it once, whatever way the idea comes to them', async () => {
    const post = createPost({ text: 'my grandma sells apple pie for 4 dollars' });
    const actor = rememberActor(allPeople()[0]);
    const power = xPowers(actor).find(({ id }) => id === 'answer_on_x')!;
    expect(await power.run({ text: 'a beautiful price' })).toContain('a beautiful price');
    expect(await power.run({ text: 'a beautiful price' })).toBe('');
    expect(await power.run({ text: 'quote: look at this' })).toBe('');
    expect(answers(post.id)).toHaveLength(1);
  });
  it('does not answer in public a second time while answering in public', async () => {
    createPost({ text: 'my grandma sells apple pie for 4 dollars' });
    const actor = rememberActor(allPeople()[0]);
    const prompts: Record<string, string> = {};
    world.answer = ({ task, prompt }) => {
      prompts[task] = prompt;
      return { decision: 'ignore', delayMinutes: 0, messages: [], reaction: null, memory: '', actions: [] };
    };
    for (const channel of ['x_public', 'email'] as const)
      await converse({
        actorId: actor.id,
        channel,
        transcript: [{ from: 'player', text: 'what does a pie cost?', at: clock.now() }]
      });
    expect(prompts['converse.x_public']).toContain('report_on_x');
    expect(prompts['converse.x_public']).not.toContain('answer_on_x');
    expect(prompts['converse.email']).toContain('answer_on_x');
  });
});

it('hangs pictures above Communities one by one, and goes on next time when the archive has had enough', async () => {
  const niche = (name: string) => ({
    ...{ name, purpose: 'People who love it.', rules: ['Be kind'], size: 5000, photo: name.toLowerCase() },
    approval: false
  });
  world.answer = ({ task }) =>
    task === 'x.communities'
      ? { communities: ['r/Night trains', 'Sourdough', 'Tide tables', 'Origami'].map(niche) }
      : verdict();
  let left = 2;
  let atOnce = 0;
  const images = vi.spyOn(mirror, 'images').mockImplementation(async (query) => {
    expect(++atOnce).toBe(1);
    await Promise.resolve();
    atOnce--;
    if (left-- <= 0) return [];
    const picture = {
      url: `https://photos.example/${query}.jpg`,
      title: query,
      credit: 'A. Visitor, CC BY 4.0'
    };
    return [{ ...picture, thumbUrl: picture.url, width: 1600, height: 900 }] as never;
  });
  const settled = (): Promise<unknown> => new Promise((done) => setTimeout(done, 20));
  const pictured = () => Object.values(communities.get().byId).filter(({ bannerUrl }) => bannerUrl);
  await discoverCommunities([]);
  await settled();
  expect(Object.values(communities.get().byId).map(({ name }) => name)).toContain('Night trains');
  expect(pictured()).toHaveLength(2);
  expect(pictured()[0].credit).toContain('CC BY');
  expect(images).toHaveBeenCalledTimes(3);
  left = 9;
  await discoverCommunities([]);
  await settled();
  expect(pictured()).toHaveLength(4);
});
