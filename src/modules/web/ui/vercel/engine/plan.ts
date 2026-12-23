import { bus } from '@/kernel/bus';
import { clock, DAY, useNow } from '@/kernel/clock';
import { tryService } from '@/kernel/services';
import { agreedPrice } from '@/world/account-desk/plans';
import { deliverEmail, greeting } from '@/world/comms';
import { setMethodOnFile } from '@/world/methods';
import { cancelSubscription, charge, money, nextRenewal, subscribe, usd } from '@/world/money';
import { runtimeLogs, web } from '../../../engine';
import { invocations, vercel } from './state';
import { addUp, exhausted, overageCents, PRO_PRICE, warningFor, weigh } from './usage';
import type {} from '@/contracts/events';
import type { PaySource, Subscription, Txn } from '@/contracts/money';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { HostingProject } from '@/contracts/web';
import type { Amounts, Plan } from './usage';

const MERCHANT = 'Vercel Inc.';
const REF = 'vercel:pro';
const TRIAL = 14 * DAY;
/** The list price, or what Vercel has agreed with this customer. */
export const proPrice = (): Cents => agreedPrice(MERCHANT, PRO_PRICE);

export const dayOf = (at: Ms): string => new Date(at).toLocaleDateString('en-CA');

export const proSubscription = (): Subscription | undefined => {
  const id = vercel.get().subscriptionId;
  const subscription = id ? money.get().subscriptions[id] : undefined;
  return subscription?.status === 'canceled' ? undefined : subscription;
};
export const currentPlan = (): Plan => (proSubscription() ? 'pro' : 'hobby');

export function usePlan(): { plan: Plan; subscription?: Subscription } {
  const { id } = vercel.use((s) => ({ id: s.subscriptionId }));
  const { subscription } = money.use((s) => ({ subscription: id ? s.subscriptions[id] : undefined }));
  const active = subscription && subscription.status !== 'canceled' ? subscription : undefined;
  return { plan: active ? 'pro' : 'hobby', subscription: active };
}

export function upgrade(source: PaySource, trial: boolean): string | null {
  if (proSubscription()) return null;
  const now = clock.now();
  const useTrial = trial && !vercel.get().trialUsed;
  const price = proPrice();
  const started = subscribe({
    merchant: MERCHANT,
    plan: 'Vercel Pro',
    amountCents: PRO_PRICE,
    interval: 'month',
    source,
    category: 'hosting',
    ref: REF,
    ...(useTrial && { trialUntil: now + TRIAL })
  });
  if (!started.ok) return started.message;
  setMethodOnFile('vercel', source);
  vercel.set((s) => {
    s.subscriptionId = started.subscription.id;
    s.proSince = now;
    s.trialUsed ||= useTrial;
  });
  deliverEmail({
    from: { name: 'Vercel', email: 'invoice+statements@vercel.com' },
    brand: 'vercel',
    subject: useTrial ? 'Your Vercel Pro trial has started' : 'Welcome to Vercel Pro',
    text: `${greeting()}

${
  useTrial
    ? `Your 14-day Pro trial has started. Your payment method is charged ${usd(price)} on ${new Date(now + TRIAL).toLocaleDateString('en-US', { dateStyle: 'long' })} unless you downgrade before that day.`
    : `Your team is now on the Pro plan. We charged ${usd(price)} to your payment method; the next invoice follows on ${new Date(started.subscription.nextAt).toLocaleDateString('en-US', { dateStyle: 'long' })}.`
}

Usage and invoices: https://vercel.com/dashboard/settings/billing`,
    category: 'updates'
  });
  return null;
}

/** Ends Pro at once, as the dashboard does; usage beyond the credit is still due. */
export function downgrade(): void {
  const subscription = proSubscription();
  if (!subscription) return;
  settle(subscription, vercel.get().proSince ?? subscription.startedAt, clock.now());
  cancelSubscription(subscription.id);
}

export function changeMethod(source: PaySource): void {
  setMethodOnFile('vercel', source);
  const subscription = proSubscription();
  if (subscription)
    money.set((s) => {
      s.subscriptions[subscription.id].source = source;
    });
}

/* ------------------------------------------------------- usage ---------------------------------------------------- */

const monthStart = (now: Ms): Ms => {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth()).getTime();
};

/** The running billing period: from the last invoice on Pro, by calendar month on Hobby. */
export function billingPeriod(now = clock.now()): { from: Ms; to: Ms } {
  const subscription = proSubscription();
  const since = vercel.get().proSince;
  if (subscription && since) return { from: since, to: subscription.nextAt };
  const from = monthStart(now);
  return { from, to: nextRenewal(from, 'month') };
}

/** Counts new function calls of the runtime log, which itself only keeps the last few hundred lines. */
export function countInvocations(): void {
  const logs = runtimeLogs.get().byProject;
  const { lastId } = invocations.get();
  const fresh = Object.entries(logs).filter(([id, list]) => list[0] && list[0].id !== lastId[id]);
  if (!fresh.length) return;
  invocations.set((s) => {
    for (const [id, list] of fresh) {
      const seen = list.findIndex((entry) => entry.id === s.lastId[id]);
      const days = (s.days[id] ??= {});
      for (const entry of seen < 0 ? list : list.slice(0, seen))
        if (entry.source !== 'browser' && entry.status !== undefined) {
          const day = dayOf(entry.at);
          days[day] = (days[day] ?? 0) + 1;
        }
      s.lastId[id] = list[0].id;
    }
  });
}

const callsBetween = (projectId: Id, from: Ms, to: Ms): number => {
  const [first, last] = [dayOf(from), dayOf(to)];
  return Object.entries(invocations.get().days[projectId] ?? {})
    .filter(([day]) => day >= first && day <= last)
    .reduce((sum, [, n]) => sum + n, 0);
};

export function projectUsage(project: HostingProject, from: Ms, to: Ms): Amounts {
  const [traffic] = tryService('web')?.traffic(project.id, { from, to, buckets: 1 }) ?? [];
  const crowd = weigh(project, traffic ?? { visitors: 0, pageviews: 0, signups: 0 });
  const calls = callsBetween(project.id, from, to);
  return {
    ...crowd,
    requests: crowd.requests + calls,
    invocations: crowd.invocations + calls,
    builds: project.deployments
      .filter(({ createdAt }) => createdAt >= from && createdAt < to)
      .reduce((sum, { log }) => sum + Math.max(0, (log.at(-1)?.at ?? 0) - (log[0]?.at ?? 0)), 0)
  };
}

export const teamUsage = (from: Ms, to: Ms): Amounts =>
  addUp(Object.values(web.get().projects).map((project) => projectUsage(project, from, to)));

export function usePeriodUsage(): { from: Ms; to: Ms; used: Amounts } {
  const now = useNow(60_000);
  web.use((s) => ({ projects: s.projects }));
  const { from, to } = billingPeriod(now);
  return { from, to, used: teamUsage(from, now) };
}

/** Bills on-demand usage of a period that has ended. Returns what was paid. */
function settle(subscription: Subscription, from: Ms, to: Ms): Cents {
  const over: Cents = overageCents(teamUsage(from, to));
  if (over <= 0) return 0;
  const paid = charge({
    source: subscription.source,
    amountCents: over,
    merchant: MERCHANT,
    memo: 'On-demand usage',
    category: 'hosting',
    ref: REF,
    at: to
  });
  if (!paid.ok)
    deliverEmail({
      from: { name: 'Vercel', email: 'invoice+statements@vercel.com' },
      brand: 'vercel',
      subject: 'Payment failed for your Vercel invoice',
      text: `We could not collect ${usd(over)} for on-demand usage: ${paid.message}

Update your payment method: https://vercel.com/dashboard/settings/billing`,
      category: 'updates',
      important: true,
      at: to
    });
  return paid.ok ? over : 0;
}

function sendReceipt(over: Cents, at: Ms): void {
  const total = usd(PRO_PRICE + over);
  deliverEmail({
    from: { name: 'Vercel Inc.', email: 'invoice+statements@vercel.com' },
    brand: 'vercel',
    subject: `Your receipt from Vercel Inc. for ${total}`,
    text: `${greeting()}

We received your payment of ${total}.

Vercel Pro: ${usd(PRO_PRICE)}${over ? `\nOn-demand usage beyond the included credit: ${usd(over)}` : ''}

Your invoices: https://vercel.com/dashboard/settings/billing`,
    category: 'updates',
    at
  });
}

export const startPlan = (): (() => void) =>
  bus.on('money.subscription', ({ subscription, event }) => {
    if (subscription.id !== vercel.get().subscriptionId) return;
    if (event === 'renewed') {
      const until = clock.now();
      sendReceipt(settle(subscription, vercel.get().proSince ?? subscription.startedAt, until), until);
      vercel.set((s) => void (s.proSince = until));
    } else if (event === 'canceled') vercel.set((s) => void (s.proSince = null));
  });

/** Tells the owner once per billing period how far the usage has come. */
export function warnOfUsage(now: Ms): void {
  const { from } = billingPeriod(now);
  // Nobody is warned of a second amount once the first one has paused everything.
  if (reachedLimit(now)) return;
  const warning = warningFor(currentPlan(), teamUsage(from, now));
  const key = `${from}:${warning?.id}`;
  if (!warning || vercel.get().warned.includes(key)) return;
  vercel.set((s) => void (s.warned = [key, ...s.warned].slice(0, 20)));
  deliverEmail({
    from: { name: 'Vercel', email: 'notifications@vercel.com' },
    brand: 'vercel',
    subject: warning.subject,
    text: `${warning.text}

See the usage of each project: https://vercel.com/dashboard/usage`,
    category: 'updates',
    important: true,
    at: now
  });
}

/** The limit a Hobby account has used up in this month, if any. */
export const reachedLimit = (now: Ms): string | undefined =>
  currentPlan() === 'pro' ? undefined : exhausted(teamUsage(monthStart(now), now))?.name;

export const invoicesIn = (txns: Txn[]): Txn[] =>
  txns.filter(({ ref, status, amountCents }) => ref === REF && status !== 'declined' && amountCents < 0);
