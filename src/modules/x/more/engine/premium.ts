import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { onTask, schedule } from '@/kernel/scheduler';
import { createSlice } from '@/kernel/slice';
import { currentCompany } from '@/world/company';
import { deliverEmail } from '@/world/comms';
import { record } from '@/world/journal';
import { cancelSubscription, money, subscribe, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { accountById, isMine, myId, patchAccount, postingBlock, systemNote, useMyId } from '../../engine';
import { AFFILIATE_MONTH, FREE_GROK, isOrgPlan, PLANS, priceOf } from './plans';
import type { ActResult } from '../../engine';
import type { Id, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource, Subscription } from '@/contracts/money';
import type { Interval, PlanId } from './plans';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    /** The period that was paid for is over. */
    'x.badge': { accountId: Id };
  }
}

export interface Membership {
  plan: PlanId;
  interval: Interval;
  subscriptionId: Id;
  since: Ms;
  /** Canceled: everything stays until the period that was paid for is over. */
  until?: Ms;
  /** Since when the check mark is there. */
  reviewedAt?: Ms;
  /** Accounts the organisation vouches for, each with its own subscription after the first. */
  affiliates?: { accountId: Id; subscriptionId?: Id }[];
}

export const premium = createSlice('x.premium', () => ({ byAccount: {} as Record<Id, Membership> }));

export const membershipOf = (accountId = myId()): Membership | undefined =>
  accountId ? premium.get().byAccount[accountId] : undefined;
export function useMembership(): Membership | undefined {
  const id = useMyId();
  return premium.use((s) => ({ m: id ? s.byAccount[id] : undefined })).m;
}
export const planOf = (accountId = myId()): PlanId | undefined => membershipOf(accountId)?.plan;
/** Articles, analytics and earning belong to Premium and up. */
export const isCreatorPlan = (plan: PlanId | undefined): boolean => !!plan && plan !== 'basic';
export const grokAllowance = (plan: PlanId | undefined): { grok: number; imagine: number } =>
  plan ? PLANS[plan] : FREE_GROK;

const engineTier = (plan: PlanId): 'basic' | 'premium' | 'plus' | 'org' => (isOrgPlan(plan) ? 'org' : plan);
const kindOf = (accountId: Id): string => `x-premium:${accountId}`;

/** What stands between the player and a subscription, in X's words. */
export function canSubscribe(plan: PlanId, accountId = myId()): ActResult {
  const account = accountById(accountId);
  if (!accountId || !account) return { ok: false, message: 'Log in to X to subscribe.' };
  if (postingBlock(accountId))
    return { ok: false, message: 'Your account isn’t eligible for Premium right now.' };
  if (isOrgPlan(plan) && !currentCompany())
    return {
      ok: false,
      message: 'Verified Organizations is for companies. Found one first, then apply with it.'
    };
  const now = membershipOf(accountId);
  if (now && !now.until && now.plan === plan) return { ok: false, message: 'You already have this plan.' };
  return { ok: true };
}

/** Pays the first period and opens the features. Changing plans replaces the old subscription. */
export function join(plan: PlanId, interval: Interval, source: PaySource, accountId = myId()): ActResult {
  const allowed = canSubscribe(plan, accountId);
  if (!allowed.ok || !accountId) return allowed;
  const paid = subscribe({
    merchant: 'X Corp.',
    plan: `X ${PLANS[plan].name}`,
    amountCents: priceOf(plan, interval),
    interval,
    source,
    category: 'software',
    ref: kindOf(accountId)
  });
  if (!paid.ok) return paid;
  const now = clock.now();
  const before = membershipOf(accountId);
  const { badge, name } = PLANS[plan];
  const kept = badge && before && PLANS[before.plan].badge === badge ? before.reviewedAt : undefined;
  premium.set((s) => {
    s.byAccount[accountId] = {
      plan,
      interval,
      subscriptionId: paid.subscription.id,
      since: before?.since ?? now,
      ...(badge && { reviewedAt: kept ?? now }),
      ...(isOrgPlan(plan) && { affiliates: before?.affiliates ?? [] })
    };
  });
  patchAccount(accountId, (a) => {
    a.plan = engineTier(plan);
    a.verified = badge ?? (a.affiliation ? 'blue' : 'none');
  });
  if (before && !before.until) cancelSubscription(before.subscriptionId);
  const account = accountById(accountId);
  const price = `${usd(priceOf(plan, interval))} per ${interval}`;
  systemNote(
    accountId,
    'system',
    badge
      ? `Welcome to ${name}. Your ${badge} checkmark is on your profile and next to every post of yours.`
      : `Welcome to ${name}. Your features are on.`
  );
  deliverEmail({
    from: { name: 'X', email: 'verify@x.com' },
    brand: 'x',
    subject: `Welcome to X ${PLANS[plan].name}`,
    text: `Thanks for subscribing, @${account?.handle}.\n\nPlan: X ${PLANS[plan].name}\nPrice: ${price}\nNext payment: ${new Date(paid.subscription.nextAt).toLocaleDateString('en-US', { dateStyle: 'long' })}\n\n${
      badge
        ? `Your ${badge} checkmark is on your profile now, and so is everything else in your plan.`
        : 'Your features are on now. Basic does not include a checkmark.'
    }\n\nWhat you get and where to find it: open Premium in the menu of X.\n\nYou can cancel at any time in Settings > Premium.`,
    category: 'updates'
  });
  record({
    text: `${playerName()} subscribed @${account?.handle} to X ${PLANS[plan].name} for ${price}.`,
    weight: 0.12,
    mine: true
  });
  return { ok: true };
}

/** X gives Premium to an account for a while: nothing is charged, and it runs out by itself. */
export function giftPremium(accountId: Id, months: number): Ms {
  const now = clock.now();
  const until = now + months * 30 * DAY;
  premium.set((s) => {
    s.byAccount[accountId] = {
      plan: 'premium',
      interval: 'month',
      subscriptionId: '',
      since: now,
      until,
      reviewedAt: now
    };
  });
  patchAccount(accountId, (a) => {
    a.plan = engineTier('premium');
    a.verified = PLANS.premium.badge ?? 'blue';
  });
  schedule('x.badge', { accountId }, { at: until, key: `x.premium.end:${accountId}` });
  systemNote(
    accountId,
    'system',
    'You have X Premium for free for now. Your blue checkmark is on your profile.'
  );
  return until;
}

export function leave(accountId = myId()): void {
  const membership = membershipOf(accountId);
  if (!accountId || !membership || membership.until) return;
  const until = money.get().subscriptions[membership.subscriptionId]?.nextAt ?? clock.now();
  premium.set((s) => void (s.byAccount[accountId].until = until));
  cancelSubscription(membership.subscriptionId);
  for (const { subscriptionId } of membership.affiliates ?? [])
    if (subscriptionId) cancelSubscription(subscriptionId);
  schedule('x.badge', { accountId }, { at: until, key: `x.premium.end:${accountId}` });
}

function end(accountId: Id, reason: string, at: Ms): void {
  const membership = membershipOf(accountId);
  if (!membership) return;
  for (const affiliate of membership.affiliates ?? []) dropBadge(affiliate.accountId);
  premium.set((s) => void delete s.byAccount[accountId]);
  dropBadge(accountId);
  systemNote(accountId, 'system', reason, undefined, at);
}
const dropBadge = (accountId: Id): void =>
  patchAccount(accountId, (a) => {
    delete a.plan;
    delete a.affiliation;
    a.verified = 'none';
  });

function runOut(accountId: Id, at: Ms): void {
  const membership = membershipOf(accountId);
  if (membership?.until && at >= membership.until)
    end(accountId, `Your X ${PLANS[membership.plan].name} subscription has ended.`, at);
}

/** In worlds from before, whoever had paid waited days for the check mark, or was turned down. They get it now. */
function settleWaiting(): void {
  for (const [accountId, membership] of Object.entries(premium.get().byAccount)) {
    const { badge, name } = PLANS[membership.plan];
    if (!badge || membership.reviewedAt || !accountById(accountId)) continue;
    premium.set((s) => void (s.byAccount[accountId].reviewedAt = clock.now()));
    patchAccount(accountId, (a) => void (a.verified = badge));
    systemNote(
      accountId,
      'system',
      `Your account is verified. The ${badge} checkmark of ${name} is on your profile now.`
    );
  }
}

/* ---------------------------------------------------- affiliates -------------------------------------------------- */

/** An organisation vouches for one of the player's other accounts: its logo appears next to that name. */
export function addAffiliate(accountId: Id, source?: PaySource): ActResult {
  const orgId = myId();
  const membership = membershipOf();
  const org = accountById(orgId);
  if (!orgId || !membership || !org || !isOrgPlan(membership.plan))
    return { ok: false, message: 'Only verified organizations can have affiliates.' };
  if (membership.plan === 'org_basic')
    return { ok: false, message: 'Affiliates come with Full Access. Upgrade your plan first.' };
  if (!isMine(accountId) || accountId === orgId)
    return { ok: false, message: 'Invitations can only be accepted by accounts of yours in this world.' };
  if (membership.affiliates?.some((a) => a.accountId === accountId))
    return { ok: false, message: 'This account is already affiliated.' };
  let subscriptionId: Id | undefined;
  if (membership.affiliates?.length) {
    if (!source) return { ok: false, message: 'Choose how to pay.' };
    const paid = subscribe({
      merchant: 'X Corp.',
      plan: `Affiliate @${accountById(accountId)?.handle}`,
      amountCents: AFFILIATE_MONTH,
      interval: 'month',
      source,
      category: 'software',
      ref: `x-affiliate:${accountId}`
    });
    if (!paid.ok) return paid;
    subscriptionId = paid.subscription.id;
  }
  premium.set((s) => void (s.byAccount[orgId].affiliates ??= []).push({ accountId, subscriptionId }));
  patchAccount(accountId, (a) => {
    a.verified = 'blue';
    a.affiliation = { name: org.name, avatarUrl: org.avatarUrl, handle: org.handle };
  });
  return { ok: true };
}

export function removeAffiliate(accountId: Id): void {
  const orgId = myId();
  const found = membershipOf()?.affiliates?.find((a) => a.accountId === accountId);
  if (!orgId || !found) return;
  if (found.subscriptionId) cancelSubscription(found.subscriptionId);
  premium.set((s) => {
    s.byAccount[orgId].affiliates = s.byAccount[orgId].affiliates?.filter((a) => a.accountId !== accountId);
  });
  const own = membershipOf(accountId);
  patchAccount(accountId, (a) => {
    delete a.affiliation;
    if (!own?.reviewedAt) a.verified = 'none';
  });
}

function onBill(subscription: Subscription, event: string): void {
  const accountId = Object.keys(premium.get().byAccount).find(
    (id) => premium.get().byAccount[id].subscriptionId === subscription.id
  );
  const membership = accountId ? membershipOf(accountId) : undefined;
  if (!accountId || !membership || membership.until) return;
  if (event === 'failed')
    systemNote(
      accountId,
      'system',
      `We couldn’t charge your payment method for X ${PLANS[membership.plan].name}. Update it to keep your features.`
    );
  if (event === 'canceled')
    end(
      accountId,
      `X ${PLANS[membership.plan].name} ended because the subscription was canceled.`,
      clock.now()
    );
}

export function startPremium(): Unsubscribe[] {
  settleWaiting();
  return [
    onTask('x.badge', ({ accountId }, task) => runOut(accountId, task.at)),
    bus.on('money.subscription', ({ subscription, event }) => onBill(subscription, event))
  ];
}
