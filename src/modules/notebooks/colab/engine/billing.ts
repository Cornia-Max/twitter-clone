import { bus } from '@/kernel/bus';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { onTask, schedule } from '@/kernel/scheduler';
import { deliverEmail } from '@/world/comms';
import { cancelSubscription, charge, money, subscribe, usd } from '@/world/money';
import { fullDate } from '@/ui/format';
import { PLANS, UNIT_LIFETIME } from './plans';
import { settleColab } from './runtimes';
import { colab } from './store';
import type { Cents, Ms, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { PACKS, Tier } from './plans';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'notebooks.planEnd': { subscriptionId: string };
  }
}

export type PaidTier = Exclude<Tier, 'free'>;
type Bought = { ok: true } | { ok: false; message: string };

export const activeSubscription = (): { id: string; nextAt: Ms; status: string } | null => {
  const id = colab.get().subscriptionId;
  return (id && money.get().subscriptions[id]) || null;
};

function grantUnits(units: number, at: Ms): void {
  settleColab();
  colab.set((s) => {
    s.ledger.grants.push({ id: newId('cu'), units, left: units, at, expiresAt: at + UNIT_LIFETIME });
  });
}

function receipt(what: string, cents: Cents, units: number, at: Ms): void {
  deliverEmail({
    from: { name: 'Google Payments', email: 'payments-noreply@google.com' },
    subject: `Google Colab: Your payment of ${usd(cents)} was received`,
    text: `Thank you for your purchase.\n\n${what}\nTotal: ${usd(cents)}\nDate: ${fullDate(at)}\n\n${units} compute units were added to your account. They expire on ${fullDate(at + UNIT_LIFETIME)}.\n\nSee what is left under Runtime > View resources in any notebook.\n\nGoogle Colab`,
    category: 'updates',
    brand: 'colab',
    at
  });
}

/** Pay As You Go. */
export function buyUnits(pack: (typeof PACKS)[number], source: PaySource): Bought {
  const paid = charge({
    source,
    amountCents: pack.cents,
    merchant: 'GOOGLE *Colab',
    memo: `${pack.units} compute units`,
    category: 'compute',
    ref: 'colab:units'
  });
  if (!paid.ok) return paid;
  const now = clock.now();
  grantUnits(pack.units, now);
  receipt(`Colab Pay As You Go: ${pack.units} compute units`, pack.cents, pack.units, now);
  return { ok: true };
}

export function choosePlan(tier: PaidTier, source: PaySource): Bought {
  const plan = PLANS[tier];
  const old = colab.get().subscriptionId;
  const result = subscribe({
    merchant: 'GOOGLE *Colab',
    plan: plan.name,
    amountCents: plan.monthlyCents,
    interval: 'month',
    source,
    category: 'compute',
    ref: `colab:${tier}`
  });
  if (!result.ok) return result;
  const now = clock.now();
  colab.set((s) => {
    s.ledger.tier = tier;
    s.subscriptionId = result.subscription.id;
  });
  // The new plan is in place first, so the end of the old one changes nothing.
  if (old) cancelSubscription(old);
  grantUnits(plan.units, now);
  receipt(`${plan.name}, one month`, plan.monthlyCents, plan.units, now);
  return { ok: true };
}

/** Paid until the end of the month, then free again. Units that are left stay. */
export function cancelPlan(): void {
  const subscription = activeSubscription();
  if (!subscription) return;
  const until = subscription.nextAt;
  cancelSubscription(subscription.id);
  schedule('notebooks.planEnd', { subscriptionId: subscription.id }, { at: until, key: 'colab-plan-end' });
}

function endPlan(subscriptionId: string): void {
  if (colab.get().subscriptionId !== subscriptionId) return;
  settleColab();
  colab.set((s) => {
    s.ledger.tier = 'free';
    delete s.subscriptionId;
  });
}

const tierOf = (ref?: string): PaidTier | null =>
  ref === 'colab:pro' ? 'pro' : ref === 'colab:pro+' ? 'pro+' : null;

export const startBilling = (): Unsubscribe[] => [
  onTask('notebooks.planEnd', ({ subscriptionId }) => endPlan(subscriptionId)),
  bus.on('money.subscription', ({ subscription, event }) => {
    const tier = tierOf(subscription.ref);
    if (!tier || subscription.id !== colab.get().subscriptionId) return;
    if (event === 'renewed') {
      const at = clock.now();
      grantUnits(PLANS[tier].units, at);
      receipt(`${PLANS[tier].name}, one month`, subscription.amountCents, PLANS[tier].units, at);
    }
    // Nobody paid after several attempts. A plan the player ends runs until the day it is paid for.
    if (event === 'canceled' && subscription.failedAttempts > 0) endPlan(subscription.id);
  })
];
