import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { rng } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { cancelSubscription, money, subscribe } from '@/world/money';
import { record } from '@/world/journal';
import { playerName } from '@/world/player';
import { linkedin } from './state';
import type { Cents, Unsubscribe } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { Premium } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'people.inmails': Record<string, never>;
  }
}

export const PREMIUM: Record<
  Premium['plan'],
  { name: string; cents: Cents; inmails: number; for: string; points: string[] }
> = {
  career: {
    name: 'Premium Career',
    cents: 2999,
    inmails: 5,
    for: 'Get hired and get ahead',
    points: [
      '5 InMail credits a month',
      'See everybody who viewed your profile in the last 90 days',
      'See how many people applied to a job'
    ]
  },
  business: {
    name: 'Premium Business',
    cents: 5999,
    inmails: 15,
    for: 'Grow your business and your network',
    points: [
      '15 InMail credits a month',
      'See everybody who viewed your profile in the last 90 days',
      'Unlimited searches for people',
      'Business insights on company pages'
    ]
  },
  recruiter: {
    name: 'Recruiter Lite',
    cents: 16999,
    inmails: 30,
    for: 'Find and contact the right people',
    points: [
      '30 InMail credits a month',
      'Search for people who are open to work',
      'Recommended people for your job posts'
    ]
  }
};
const TRIAL = 30;

export function startPlan(
  plan: Premium['plan'],
  source: PaySource
): { ok: true } | { ok: false; message: string } {
  const before = linkedin.get().premium;
  const trial = !linkedin.get().trialUsed;
  const started = subscribe({
    merchant: 'LinkedIn',
    plan: PREMIUM[plan].name,
    amountCents: PREMIUM[plan].cents,
    interval: 'month',
    source,
    category: 'software',
    ...(trial && { trialUntil: clock.now() + TRIAL * DAY })
  });
  if (!started.ok) return started;
  if (before) cancelSubscription(before.subscriptionId);
  linkedin.set((s) => {
    s.trialUsed = true;
    s.premium = {
      plan,
      subscriptionId: started.subscription.id,
      since: clock.now(),
      inmails: Math.max(before?.inmails ?? 0, PREMIUM[plan].inmails),
      refilledAt: clock.now()
    };
  });
  schedule('people.inmails', {}, { in: 30 * DAY, key: 'people:inmails' });
  record({ text: `${playerName()} subscribed to LinkedIn ${PREMIUM[plan].name}.`, weight: 0.05, mine: true });
  return { ok: true };
}
export function endPlan(): void {
  const { premium } = linkedin.get();
  if (!premium) return;
  cancelSubscription(premium.subscriptionId);
  linkedin.set((s) => void (s.premium = null));
}
export const planEnds = (premium: Premium): number | undefined =>
  money.get().subscriptions[premium.subscriptionId]?.nextAt;

export const startPremium = (): Unsubscribe[] => [
  bus.on('money.subscription', ({ subscription, event }) => {
    if (event === 'canceled' && linkedin.get().premium?.subscriptionId === subscription.id)
      linkedin.set((s) => void (s.premium = null));
  }),
  onTask('people.inmails', (_, task) => {
    const { premium } = linkedin.get();
    if (!premium) return;
    // Unused credits stay for three months.
    linkedin.set((s) => {
      const each = PREMIUM[premium.plan].inmails;
      s.premium!.inmails = Math.min(each * 3, s.premium!.inmails + each);
      s.premium!.refilledAt = task.at;
    });
    schedule(
      'people.inmails',
      {},
      { at: task.at + 30 * DAY + rng(task.at).int(0, 60) * 1000, key: 'people:inmails' }
    );
  })
];
