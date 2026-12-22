import { bus } from '@/kernel/bus';
import { clock, DAY, WEEK } from '@/kernel/clock';
import { chaos, clamp, rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { credit, money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import {
  accountById,
  isMine,
  myId,
  postingBlock,
  postsBy,
  storedPost,
  systemNote,
  useMyId
} from '../../engine';
import { poisson } from '../../engine/impact';
import { isCreatorPlan, planOf } from './premium';
import { organicViews, verifiedFollowers } from './stats';
import type { ActResult } from '../../engine';
import type { Cents, Id, Ms, Unsubscribe } from '@/contracts/common';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'x.payout': { accountId: Id; from: Ms };
  }
}

export const NEEDED = { verifiedFollowers: 500, impressions: 5_000_000 };
/** Subscriptions open earlier than the revenue share. */
export const SUBS_NEEDED = { followers: 2000, impressions: 0 };
export const SUB_PRICES: Cents[] = [299, 499, 999, 1999];
/** What payment processing leaves of a subscription. */
export const SUB_SHARE = 0.97;
const PERIOD = 2 * WEEK;
const MINIMUM: Cents = 3000;

export interface Payout {
  id: Id;
  at: Ms;
  from: Ms;
  to: Ms;
  impressions: number;
  revenueCents: Cents;
  subscriptionCents: Cents;
  /** Carried over because it was below the minimum, or no account could take it. */
  held?: string;
}
export interface Creator {
  revenueSince?: Ms;
  subsSince?: Ms;
  subPriceCents: Cents;
  payoutAccountId?: Id;
  /** Followers who started paying, and when they stopped. */
  subscribers: { at: Ms; until?: Ms }[];
  payouts: Payout[];
  owedCents: Cents;
}
export const creators = createSlice('x.creators', () => ({ byAccount: {} as Record<Id, Creator> }));
const BLANK: Creator = { subPriceCents: 499, subscribers: [], payouts: [], owedCents: 0 };
export const creatorOf = (accountId = myId()): Creator =>
  (accountId && creators.get().byAccount[accountId]) || BLANK;
export function useCreator(): Creator {
  const id = useMyId();
  return creators.use((s) => ({ c: (id && s.byAccount[id]) || BLANK })).c;
}
const change = (accountId: Id, run: (creator: Creator) => void): void =>
  creators.set((s) => run((s.byAccount[accountId] ??= structuredClone(BLANK))));

export interface Requirement {
  label: string;
  now: number;
  needed: number;
  met: boolean;
}
/** The rules as X publishes them, with where the account stands. */
export function requirements(accountId: Id, kind: 'revenue' | 'subs', now = clock.now()): Requirement[] {
  const plan = isCreatorPlan(planOf(accountId));
  const row = (label: string, has: number, needed: number): Requirement => ({
    label,
    now: has,
    needed,
    met: has >= needed
  });
  const recent = postsBy(accountId, now).filter(({ createdAt }) => now - createdAt < 30 * DAY).length;
  return kind === 'revenue'
    ? [
        row('Subscribed to Premium, Premium+ or a business plan', plan ? 1 : 0, 1),
        row('Verified followers', verifiedFollowers(accountId), NEEDED.verifiedFollowers),
        row(
          'Organic impressions in the last 3 months',
          organicViews(accountId, now - 90 * DAY, now),
          NEEDED.impressions
        )
      ]
    : [
        row('Subscribed to Premium, Premium+ or a business plan', plan ? 1 : 0, 1),
        row('Followers', accountById(accountId)?.followers ?? 0, SUBS_NEEDED.followers),
        row('Posts in the last 30 days', recent, 5)
      ];
}
const eligible = (accountId: Id, kind: 'revenue' | 'subs'): boolean =>
  requirements(accountId, kind).every(({ met }) => met) && !postingBlock(accountId);

export function setPayoutAccount(moneyAccountId: Id, accountId = myId()): void {
  if (accountId) change(accountId, (c) => void (c.payoutAccountId = moneyAccountId));
}

export function startEarning(kind: 'revenue' | 'subs', priceCents?: Cents, accountId = myId()): ActResult {
  if (!accountId) return { ok: false, message: 'Log in to X first.' };
  if (!eligible(accountId, kind))
    return { ok: false, message: 'Your account doesn’t meet the requirements yet.' };
  const { payoutAccountId } = creatorOf(accountId);
  if (!payoutAccountId || money.get().accounts[payoutAccountId]?.status !== 'active')
    return { ok: false, message: 'Choose a bank account for your payouts first.' };
  const now = clock.now();
  const running = creatorOf(accountId).revenueSince ?? creatorOf(accountId).subsSince;
  change(accountId, (c) => {
    if (kind === 'revenue') c.revenueSince = now;
    else {
      c.subsSince = now;
      c.subPriceCents = priceCents ?? c.subPriceCents;
    }
  });
  if (!running)
    schedule('x.payout', { accountId, from: now }, { at: now + PERIOD, key: `x.payout:${accountId}` });
  record({
    text: `${playerName()} started earning on X with @${accountById(accountId)?.handle}: ${kind === 'revenue' ? 'ad revenue sharing' : 'paid subscriptions'}.`,
    weight: 0.25,
    mine: true
  });
  return { ok: true };
}
export function stopEarning(kind: 'revenue' | 'subs', accountId = myId()): void {
  if (!accountId) return;
  const now = clock.now();
  change(accountId, (c) => {
    if (kind === 'revenue') delete c.revenueSince;
    else {
      delete c.subsSince;
      for (const one of c.subscribers) one.until ??= now;
    }
  });
}

/** X never publishes the rate. It moves with the ad market and with who is watching. */
export const ratePerMillion = (accountId: Id, from: Ms): Cents =>
  Math.round(rng(`rev:${accountId}:${from}`).float(650, 1350));

export const activeSubscribers = (creator: Creator, at = clock.now()): number =>
  creator.subscribers.filter((s) => s.at <= at && (s.until === undefined || s.until > at)).length;

/** What a period earned. Monthly subscriptions are counted by the days they were paid for. */
export function earnings(
  accountId: Id,
  from: Ms,
  to: Ms
): { impressions: number; revenueCents: Cents; subscriptionCents: Cents } {
  const creator = creatorOf(accountId);
  const start = Math.max(from, creator.revenueSince ?? Infinity);
  const impressions = start < to ? organicViews(accountId, start, to) : 0;
  const days = creator.subscribers.reduce(
    (sum, s) => sum + Math.max(0, Math.min(to, s.until ?? to) - Math.max(from, s.at)) / DAY,
    0
  );
  return {
    impressions,
    revenueCents: Math.round((impressions / 1e6) * ratePerMillion(accountId, from)),
    subscriptionCents: Math.round((days / 30) * creator.subPriceCents * SUB_SHARE)
  };
}

export const nextPayout = (accountId: Id): { from: Ms; at: Ms } | null => {
  const creator = creatorOf(accountId);
  const since = Math.min(creator.revenueSince ?? Infinity, creator.subsSince ?? Infinity);
  if (!Number.isFinite(since)) return null;
  const from = Math.max(creator.payouts[0]?.to ?? 0, since);
  return { from, at: from + PERIOD };
};

function pay(accountId: Id, from: Ms, at: Ms): void {
  const creator = creatorOf(accountId);
  const result = earnings(accountId, from, at);
  const total = creator.owedCents + result.revenueCents + result.subscriptionCents;
  const blocked = postingBlock(accountId)?.permanent;
  const sent =
    !blocked && total >= MINIMUM && creator.payoutAccountId
      ? credit({
          accountId: creator.payoutAccountId,
          amountCents: total,
          merchant: 'X Corp.',
          memo: 'Creator payout',
          category: 'income',
          ref: `x-payout:${accountId}:${from}`,
          at
        })
      : null;
  const held = sent
    ? undefined
    : blocked
      ? 'The account is suspended'
      : total < MINIMUM
        ? `Below the ${usd(MINIMUM)} minimum, added to the next payout`
        : 'Your bank account could not take the payment';
  change(accountId, (c) => {
    c.owedCents = sent ? 0 : total;
    c.payouts = [{ id: `pay_${from}`, at, from, to: at, ...result, held }, ...c.payouts].slice(0, 80);
  });
  if (sent) {
    systemNote(
      accountId,
      'payout',
      `You got paid! You earned ${usd(total)} from your original content.`,
      undefined,
      at
    );
    deliverEmail({
      from: { name: 'X Creators', email: 'creators@x.com' },
      brand: 'x',
      subject: `Your payout of ${usd(total)} is on its way`,
      text: `Hi ${accountById(accountId)?.name},\n\nYour creator payout for ${new Date(from).toLocaleDateString('en-US')} to ${new Date(at).toLocaleDateString('en-US')} has been sent to your bank account.\n\nAd revenue share: ${usd(result.revenueCents)}\nSubscriptions: ${usd(result.subscriptionCents)}\nTotal: ${usd(total)}`,
      category: 'updates',
      at
    });
  }
  if (creator.revenueSince || creator.subsSince)
    schedule('x.payout', { accountId, from: at }, { at: at + PERIOD, key: `x.payout:${accountId}` });
}

/** A good post turns a few of those who follow anyway into people who pay. */
function onJudged(postId: Id, quality: number): void {
  const post = storedPost(postId);
  if (!post || !isMine(post.authorId)) return;
  const creator = creatorOf(post.authorId);
  const now = clock.now();
  if (!creator.subsSince) return;
  const followers = accountById(post.authorId)?.followers ?? 0;
  const already = activeSubscribers(creator);
  // Rarely more than one in fifty followers ever pays, and fewer when it is dear.
  const room = clamp(followers * 0.02 - already, 0, 1e6);
  const mean = room * 0.012 * quality ** 2 * (499 / creator.subPriceCents) ** 0.8;
  const joined = Math.min(400, poisson(mean, chaos));
  const leaving = poisson(already * 0.01 * (1.2 - quality), chaos);
  if (!joined && !leaving) return;
  change(post.authorId, (c) => {
    for (const one of c.subscribers.filter((s) => s.until === undefined).slice(0, leaving))
      one.until = now + chaos.float(1, 28) * DAY;
    for (let i = 0; i < joined; i++) c.subscribers.push({ at: now + chaos.float(0.05, 20) * 3_600_000 });
  });
  if (joined)
    systemNote(
      post.authorId,
      'payout',
      `${joined === 1 ? 'Someone is' : `${joined} people are`} subscribing to you after your post.`,
      postId
    );
}

export const startCreators = (): Unsubscribe[] => [
  onTask('x.payout', ({ accountId, from }, task) => pay(accountId, from, task.at)),
  bus.on('x.judged', ({ postId, quality }) => onJudged(postId, quality))
];
