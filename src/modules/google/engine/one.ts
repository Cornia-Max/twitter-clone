import { setMethodOnFile } from '@/world/methods';
import { cancelSubscription, money, subscribe } from '@/world/money';
import type { Cents } from '@/contracts/common';
import type { PaySource, Subscription } from '@/contracts/money';

export interface OnePlan {
  name: string;
  storageGb: number;
  monthlyCents: Cents;
  /** Comes with Gemini and is bought there. */
  withGemini?: boolean;
}

/** Everything Google One sells, whichever page it is bought on. */
export const ONE_PLANS: OnePlan[] = [
  { name: 'Basic', storageGb: 100, monthlyCents: 199 },
  { name: 'Standard', storageGb: 200, monthlyCents: 299 },
  { name: 'Google AI Plus', storageGb: 400, monthlyCents: 499, withGemini: true },
  { name: 'Premium', storageGb: 2000, monthlyCents: 999 },
  { name: 'Google AI Pro', storageGb: 5000, monthlyCents: 1999, withGemini: true },
  { name: 'Google AI Ultra', storageGb: 20_000, monthlyCents: 9999, withGemini: true }
];

const MERCHANT = 'Google One';
const planIn = (subscription: Subscription): OnePlan | undefined =>
  ONE_PLANS.filter(({ name }) => subscription.plan.includes(name)).sort(
    (a, b) => b.storageGb - a.storageGb
  )[0];

/** The largest membership that is paid for. */
export function membership(): { plan: OnePlan; subscription: Subscription } | undefined {
  return Object.values(money.get().subscriptions)
    .filter(({ merchant, status }) => merchant === MERCHANT && status !== 'canceled')
    .flatMap((subscription) => {
      const plan = planIn(subscription);
      return plan ? [{ plan, subscription }] : [];
    })
    .sort((a, b) => b.plan.storageGb - a.plan.storageGb)[0];
}

/** Buys a storage plan. The one before ends, unless it belongs to Gemini. */
export function joinOne(plan: OnePlan, source: PaySource): string | null {
  const before = membership();
  const paid = subscribe({
    merchant: MERCHANT,
    plan: `${plan.name} (${plan.storageGb < 1000 ? `${plan.storageGb} GB` : `${plan.storageGb / 1000} TB`})`,
    amountCents: plan.monthlyCents,
    interval: 'month',
    source,
    category: 'software',
    ref: 'google-one'
  });
  if (!paid.ok) return paid.message;
  if (before && !before.plan.withGemini) cancelSubscription(before.subscription.id);
  setMethodOnFile('google', source);
  return null;
}
