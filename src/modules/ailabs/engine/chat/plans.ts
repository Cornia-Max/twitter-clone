import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { createSlice } from '@/kernel/slice';
import { accountsState, currentAccount, updateAccount } from '@/world/accounts';
import { deliverEmail, mailboxAt } from '@/world/comms';
import { cancelSubscription, money, subscribe, usd } from '@/world/money';
import { describeSource } from '@/ui/payment-sources';
import { heldUp } from '@/world/levers';
import { PRODUCTS } from '@/world/levers/ties';
import { PRODUCT_LIST } from './products';
import { productOf } from './rules';
import { deskKey, deskOf } from './store';
import type { SimAccount } from '@/contracts/identity';
import type { PaySource, Subscription } from '@/contracts/money';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Plan, ProductId } from './products';

/** What a maker changed about the limits of its app. 1 is what the plans promise. */
export const terms = createSlice('ailabs_terms', () => ({
  generosity: {} as Partial<Record<ProductId, number>>,
  /** Announcements shown inside the app, newest first. */
  news: [] as { id: string; product: ProductId; title: string; text: string; at: Ms }[]
}));

export const refOf = (account: SimAccount): string => `ailabs:${account.service}:${account.id}`;
export const subscriptionOf = (account: SimAccount | null): Subscription | undefined =>
  account
    ? Object.values(money.get().subscriptions)
        .filter(
          (sub) => sub.ref === refOf(account) && (sub.status !== 'canceled' || paidUntil(sub) > clock.now())
        )
        .sort((a, b) => b.startedAt - a.startedAt)[0]
    : undefined;
/** Cancelling stops the renewal; what was paid for stays until then. Renewals that never went through end at once. */
export const paidUntil = (sub: Subscription): Ms => (sub.failedAttempts > 0 ? 0 : sub.nextAt);

export function planOf(product: ProductId, account = currentAccount(product)): Plan {
  const { plans } = productOf(product);
  const sub = subscriptionOf(account);
  const id = sub && (account?.data?.plan as string | undefined);
  return plans.find((plan) => plan.id === id) ?? plans[0];
}

export function choosePlan(
  product: ProductId,
  planId: string,
  source: PaySource,
  yearly = false
): { ok: true } | { ok: false; message: string } {
  const account = currentAccount(product);
  const { plans, merchant, name, maker, mailFrom } = productOf(product);
  const plan = plans.find((entry) => entry.id === planId);
  if (!account || !plan || !plan.monthlyCents) return { ok: false, message: 'Sign in to choose a plan.' };
  // Stripe has closed the account of the maker: nobody can pay there by card.
  if (heldUp('payouts', PRODUCTS.find(({ service }) => service === product)?.domain ?? '')?.mode === 'closed')
    return {
      ok: false,
      message: `${maker} cannot take card payments at the moment. Please try again later.`
    };
  const before = subscriptionOf(account);
  const amountCents = yearly && plan.yearlyCents ? plan.yearlyCents : plan.monthlyCents;
  const result = subscribe({
    merchant,
    plan: plan.name.startsWith(name) || plan.name.startsWith('Google') ? plan.name : `${name} ${plan.name}`,
    amountCents,
    interval: yearly && plan.yearlyCents ? 'year' : 'month',
    source,
    category: 'software',
    ref: refOf(account)
  });
  if (!result.ok) return result;
  if (before && before.status !== 'canceled') cancelSubscription(before.id);
  updateAccount(account.id, { data: { ...account.data, plan: plan.id, planSince: clock.now() } });
  const paidWith = describeSource(source)?.title;
  deliverEmail({
    from: { name: maker, email: mailFrom },
    to: mailboxAt(account.email) ?? undefined,
    brand: product,
    subject: `Your receipt from ${maker}`,
    text: [
      `${result.subscription.plan}`,
      `Amount paid: ${usd(amountCents)}`,
      `Date paid: ${new Date(clock.now()).toLocaleDateString('en-US', { dateStyle: 'long' })}`,
      paidWith && `Payment method: ${paidWith}`,
      `Your plan renews on ${new Date(result.subscription.nextAt).toLocaleDateString('en-US', { dateStyle: 'long' })} until you cancel it in the settings.`
    ]
      .filter(Boolean)
      .join('\n\n'),
    category: 'updates'
  });
  return { ok: true };
}

export function cancelPlan(product: ProductId): void {
  const sub = subscriptionOf(currentAccount(product));
  if (sub && sub.status !== 'canceled') cancelSubscription(sub.id);
}

const WINDOW = 5 * HOUR;
const WEEK = 7 * DAY;
export interface Allowance {
  /** 0..1 of the five-hour and the weekly limit. */
  window: number;
  week: number;
  blocked: boolean;
  /** When the limit that is reached lets the next message through. */
  freeAt: Ms;
}

/** Limits count what answers cost at list prices, so an expensive model uses them up faster. */
export function allowance(product: ProductId, now: Ms = clock.now()): Allowance {
  const { used } = deskOf(deskKey(product));
  const plan = planOf(product);
  const factor = terms.get().generosity[product] ?? 1;
  const state = (span: Ms, most: number | null): { share: number; freeAt: Ms } => {
    if (most === null) return { share: 0, freeAt: now };
    const inside = used.filter(({ at }) => at > now - span).sort((a, b) => a.at - b.at);
    const limit = most * factor;
    let sum = inside.reduce((total, { usd: cost }) => total + cost, 0);
    const share = sum / limit;
    let freeAt = now;
    for (const { at, usd: cost } of inside) {
      if (sum < limit) break;
      sum -= cost;
      freeAt = at + span;
    }
    return { share, freeAt };
  };
  const window = state(WINDOW, plan.perWindow);
  const week = state(WEEK, plan.perWeek);
  return {
    window: Math.min(1, window.share),
    week: Math.min(1, week.share),
    blocked: window.share >= 1 || week.share >= 1,
    freeAt: Math.max(window.freeAt, week.freeAt)
  };
}

export const announceIn = (product: ProductId, title: string, text: string, at: Ms): void =>
  terms.set((s) => {
    s.news = [{ id: newId('new'), product, title, text, at }, ...s.news].slice(0, 40);
  });

/** Renewals and failed cards are told by email, by whoever sells the plan. */
export const startPlans = (): Unsubscribe =>
  bus.on('money.subscription', ({ subscription, event }) => {
    const [prefix, service, accountId] = (subscription.ref ?? '').split(':');
    const product = PRODUCT_LIST.find(({ id }) => id === service);
    const account = accountsState.get().accounts[accountId];
    if (prefix !== 'ailabs' || !product || !account || event === 'started') return;
    const day = (at: Ms): string => new Date(at).toLocaleDateString('en-US', { dateStyle: 'long' });
    const replaced =
      event === 'canceled' &&
      subscriptionOf(account)?.id !== subscription.id &&
      planOf(product.id, account).monthlyCents > 0;
    if (replaced) return;
    const words = {
      renewed: {
        subject: `Your receipt from ${product.maker}`,
        text: `${subscription.plan} was renewed for ${usd(subscription.amountCents)}. The next payment is due on ${day(subscription.nextAt)}.`
      },
      failed: {
        subject: `Your payment to ${product.maker} was unsuccessful`,
        text: `We could not charge ${usd(subscription.amountCents)} for ${subscription.plan}. We will try again on ${day(subscription.nextAt)}. Update your payment method in the settings to keep your plan.`
      },
      canceled: {
        subject: `Your ${product.name} plan has been canceled`,
        text:
          subscription.failedAttempts > 0
            ? `${subscription.plan} ended because we could not collect the payment. Your account is on the Free plan now.`
            : `${subscription.plan} will not renew. You can use it until ${day(subscription.nextAt)}.`
      }
    }[event];
    deliverEmail({
      from: { name: product.maker, email: product.mailFrom },
      to: mailboxAt(account.email) ?? undefined,
      brand: product.id,
      ...words,
      category: 'updates',
      important: event === 'failed'
    });
  });
