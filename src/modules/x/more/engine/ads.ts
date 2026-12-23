import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { clamp, rng } from '@/kernel/rng';
import { cancelTask, onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { newId } from '@/kernel/ids';
import { charge, usd } from '@/world/money';
import {
  accountById,
  addFollowers,
  addWave,
  isMine,
  myId,
  patchPost,
  postingBlock,
  storedPost,
  systemNote,
  useMyId
} from '../../engine';
import { collectVotes } from '../../engine/consequences';
import { poisson } from '../../engine/impact';
import { progress } from '../../engine/metrics';
import type { ActResult, StoredPost, Topic, Wave } from '../../engine';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.ads.day': { id: Id };
  }
}

export const OBJECTIVES = {
  reach: { name: 'Reach', text: 'Show your post to as many people as possible.' },
  engagement: { name: 'Engagements', text: 'Get more likes, replies and reposts.' },
  followers: { name: 'Followers', text: 'Find people who want to hear more from you.' },
  website: { name: 'Website traffic', text: 'Send people to the link in your post.' }
} as const;
export type Objective = keyof typeof OBJECTIVES;
export const REGIONS = {
  worldwide: { name: 'Worldwide', people: 550e6, price: 0.55 },
  us: { name: 'United States', people: 95e6, price: 1.35 },
  europe: { name: 'Europe', people: 100e6, price: 1 },
  asia: { name: 'Asia Pacific', people: 190e6, price: 0.5 },
  latam: { name: 'Latin America', people: 85e6, price: 0.4 }
} as const;
export type Region = keyof typeof REGIONS;

export interface AdAudience {
  region: Region;
  /** Empty: everybody. */
  topics: Topic[];
}
export interface AdDay {
  at: Ms;
  spendCents: Cents;
  tau: Ms;
  views: number;
  engagements: number;
  clicks: number;
  follows: number;
}
export interface Campaign {
  id: Id;
  accountId: Id;
  postId: Id;
  objective: Objective;
  audience: AdAudience;
  dailyCents: Cents;
  days: number;
  source: PaySource;
  createdAt: Ms;
  startsAt: Ms;
  results: AdDay[];
  status: 'review' | 'active' | 'paused' | 'ended' | 'rejected';
  why?: string;
}
export const ads = createSlice('x.ads', () => ({ items: {} as Record<Id, Campaign> }));
export const useCampaigns = (): Campaign[] => {
  const id = useMyId();
  return ads
    .use((s) => Object.values(s.items).filter((c) => c.accountId === id))
    .toSorted((a, b) => b.createdAt - a.createdAt);
};
export const campaignOf = (id: Id): Campaign | undefined => ads.get().items[id];
const patch = (id: Id, change: Partial<Campaign>): void =>
  ads.set((s) => void (s.items[id] && Object.assign(s.items[id], change)));

export const audienceSize = ({ region, topics }: AdAudience): number =>
  Math.round(REGIONS[region].people * (topics.length ? Math.min(0.8, topics.length * 0.07) : 1));

/** How strangers will take it: the best guess is how they took it for free. */
export const qualityOf = (post: StoredPost | undefined): number => {
  const organic = post?.waves?.find(({ views }) => views > 0);
  return organic && post?.judgedAt ? clamp((organic.likes / organic.views) * 14, 0.1, 1) : 0.35;
};

/** One day in the auction. Narrow audiences and dull ads cost more per view; every further day wears the ad out. */
export function auction(input: {
  seed: string;
  cents: Cents;
  objective: Objective;
  audience: AdAudience;
  quality: number;
  fits: boolean;
  day: number;
  link: boolean;
}): Omit<AdDay, 'at' | 'spendCents' | 'tau'> {
  const { objective, audience, quality, day } = input;
  const r = rng(`ads:${input.seed}`);
  const narrow = audience.topics.length ? 1.25 + 0.5 / audience.topics.length : 1;
  const chosen = { reach: 0.8, engagement: 1.1, followers: 1.3, website: 1.25 }[objective];
  const worn = 1 + day * 0.03;
  const cpm =
    r.float(560, 1000) * REGIONS[audience.region].price * narrow * chosen * worn * (1.35 - 0.5 * quality);
  const views = Math.round((input.cents / cpm) * 1000);
  const interest = (input.fits ? 1.5 : audience.topics.length ? 0.6 : 1) / worn;
  const pull = (kind: Objective): number => (objective === kind ? 2.4 : objective === 'reach' ? 0.7 : 1);
  return {
    views,
    engagements: poisson(views * (0.001 + 0.008 * quality) * interest * pull('engagement'), r),
    clicks: input.link ? poisson(views * (0.0006 + 0.004 * quality) * interest * pull('website'), r) : 0,
    follows: poisson(views * 0.00025 * (0.3 + quality) * interest * pull('followers'), r)
  };
}

/** What the money would probably buy, as the range X shows next to the budget. */
export function estimate(
  input: Pick<Campaign, 'objective' | 'audience' | 'dailyCents' | 'days'>,
  post?: StoredPost
): [number, number] {
  const { dailyCents, days, ...rest } = input;
  const { views } = auction({
    seed: 'estimate',
    cents: dailyCents * days,
    quality: qualityOf(post),
    fits: !!post?.topic && input.audience.topics.includes(post.topic),
    day: days / 2,
    link: false,
    ...rest
  });
  return [Math.round(views * 0.65), Math.round(views * 1.4)];
}

export function launch(
  input: Pick<Campaign, 'postId' | 'objective' | 'audience' | 'dailyCents' | 'days' | 'source'>,
  accountId = myId()
): ActResult {
  const post = storedPost(input.postId);
  if (!accountId || !post || !isMine(post.authorId))
    return { ok: false, message: 'Only your own posts can be promoted.' };
  if (post.status !== 'live')
    return { ok: false, message: 'This post isn’t eligible: it doesn’t follow X Ads policies.' };
  if (accountById(accountId)?.protected) return { ok: false, message: 'Protected posts can’t be promoted.' };
  if (postingBlock(accountId)) return { ok: false, message: 'Your account isn’t eligible for X Ads.' };
  if (!(input.dailyCents >= 500)) return { ok: false, message: 'The minimum budget is $5.00 a day.' };
  if (input.objective === 'website' && !linkIn(post))
    return { ok: false, message: 'Website traffic needs a post with a link in it.' };
  const now = clock.now();
  const id = newId('ad');
  // A first look at the card, like every ad platform does, so a dead one is noticed before the ad runs.
  const startsAt = now + rng(id).float(8, 40) * MINUTE;
  ads.set((s) => {
    s.items[id] = { ...input, id, accountId, createdAt: now, startsAt, results: [], status: 'review' };
  });
  schedule('x.ads.day', { id }, { at: startsAt, key: `x.ads:${id}` });
  return { ok: true };
}
const linkIn = (post: StoredPost): boolean => !!post.card || /https?:\/\/\S+/.test(post.text);

export function pauseCampaign(id: Id): void {
  if (campaignOf(id)?.status !== 'active') return;
  cancelTask(`x.ads:${id}`);
  patch(id, { status: 'paused', why: undefined });
}
export function resumeCampaign(id: Id, source?: PaySource): void {
  const campaign = campaignOf(id);
  if (campaign?.status !== 'paused') return;
  const last = campaign.results.at(-1);
  patch(id, { status: 'active', why: undefined, ...(source && { source }) });
  schedule('x.ads.day', { id }, { at: Math.max(clock.now(), (last?.at ?? 0) + DAY), key: `x.ads:${id}` });
}
export function endCampaign(id: Id): void {
  cancelTask(`x.ads:${id}`);
  if (campaignOf(id)?.status !== 'ended') patch(id, { status: 'ended', why: 'Ended by you' });
}

function runDay(id: Id, at: Ms): void {
  const campaign = campaignOf(id);
  if (!campaign || (campaign.status !== 'active' && campaign.status !== 'review')) return;
  const { accountId, postId, results, days } = campaign;
  const post = storedPost(postId);
  if (results.length >= days) return patch(id, { status: 'ended', why: 'Finished' });
  if (!post || post.status !== 'live' || postingBlock(accountId)) {
    patch(id, { status: 'rejected', why: 'The post is no longer eligible for X Ads.' });
    systemNote(
      accountId,
      'system',
      'Your ad was stopped: the post is no longer eligible for X Ads.',
      postId,
      at
    );
    return;
  }
  const paid = charge({
    source: campaign.source,
    amountCents: campaign.dailyCents,
    merchant: 'X Ads',
    memo: `Promoted post, day ${results.length + 1} of ${days}`,
    category: 'marketing',
    ref: `x-ad:${id}`,
    at
  });
  if (!paid.ok) {
    patch(id, { status: 'paused', why: paid.message });
    systemNote(
      accountId,
      'system',
      `Your ad is paused because we couldn’t charge ${usd(campaign.dailyCents)}: ${paid.message}`,
      postId,
      at
    );
    return;
  }
  const result = auction({
    seed: `${id}:${results.length}`,
    cents: campaign.dailyCents,
    objective: campaign.objective,
    audience: campaign.audience,
    quality: qualityOf(post),
    fits: !!post.topic && campaign.audience.topics.includes(post.topic),
    day: results.length,
    link: linkIn(post)
  });
  const tau = 7 * HOUR;
  const r = rng(`ads:split:${id}:${results.length}`);
  const likes = Math.round(result.engagements * r.float(0.7, 0.88));
  const rest = result.engagements - likes;
  const wave: Wave = {
    at,
    tau,
    views: result.views,
    likes,
    reposts: Math.round(rest * 0.35),
    replies: 0,
    quotes: 0,
    bookmarks: rest - Math.round(rest * 0.35)
  };
  patchPost(postId, (p) => {
    addWave(p, wave, at);
    collectVotes(p, wave);
    p.promoted = true;
  });
  addFollowers(accountId, result.follows, at, tau, { postId });
  ads.set((s) => {
    const item = s.items[id];
    item.status = 'active';
    item.results.push({ at, tau, spendCents: campaign.dailyCents, ...result });
  });
  schedule('x.ads.day', { id }, { at: at + DAY, key: `x.ads:${id}` });
}

export interface AdTotals {
  spendCents: Cents;
  views: number;
  engagements: number;
  clicks: number;
  follows: number;
}
/** Results so far: a day's views arrive over the day. */
export function resultsAt(campaign: Campaign, now = clock.now()): AdTotals {
  const sum: AdTotals = { spendCents: 0, views: 0, engagements: 0, clicks: 0, follows: 0 };
  for (const day of campaign.results) {
    const share = progress(day.at, day.tau, now);
    sum.spendCents += day.spendCents;
    for (const key of ['views', 'engagements', 'clicks', 'follows'] as const) sum[key] += day[key] * share;
  }
  for (const key of ['views', 'engagements', 'clicks', 'follows'] as const) sum[key] = Math.round(sum[key]);
  return sum;
}

export const startAds = (): Unsubscribe[] => [onTask('x.ads.day', ({ id }, task) => runDay(id, task.at))];
