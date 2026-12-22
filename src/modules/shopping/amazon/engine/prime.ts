import { clock, DAY } from '@/kernel/clock';
import { cancelSubscription, money, subscribe } from '@/world/money';
import type { Cents, Ms } from '@/contracts/common';
import type { PaySource, Subscription } from '@/contracts/money';

export const PRIME: Record<'month' | 'year', { cents: Cents; label: string }> = {
  month: { cents: 14_99, label: '$14.99/month' },
  year: { cents: 139_00, label: '$139/year' }
};
export const TRIAL: Ms = 30 * DAY;
const REF = 'amazon:prime';

const all = (): Subscription[] => Object.values(money.get().subscriptions).filter(({ ref }) => ref === REF);

export interface PrimeStatus {
  /** Free delivery and member prices apply. */
  active: boolean;
  trial: boolean;
  /** A payment failed: benefits are on hold. */
  paused: boolean;
  plan?: 'month' | 'year';
  /** Next payment, or the last day when it was cancelled. */
  until?: Ms;
  canceled: boolean;
  /** Has never had the free month. */
  trialAvailable: boolean;
  subscription?: Subscription;
}

export function primeStatus(now: Ms = clock.now()): PrimeStatus {
  const subscriptions = all().sort((a, b) => b.startedAt - a.startedAt);
  const newest = subscriptions.find(({ status }) => status !== 'canceled') ?? subscriptions[0];
  if (!newest) return { active: false, trial: false, paused: false, canceled: false, trialAvailable: true };
  const canceled = newest.status === 'canceled';
  const paused = newest.status === 'past_due';
  // Whoever cancels keeps what is paid for; a membership that ended because nobody paid is over.
  const running = canceled ? newest.failedAttempts === 0 && now < newest.nextAt : !paused;
  return {
    active: running,
    trial: running && !!newest.trialUntil && now < newest.trialUntil,
    paused,
    canceled,
    trialAvailable: false,
    ...(running || paused
      ? { plan: newest.interval === 'year' ? ('year' as const) : ('month' as const), until: newest.nextAt }
      : {}),
    subscription: newest
  };
}

export const isPrime = (now?: Ms): boolean => primeStatus(now).active;

export function usePrime(): PrimeStatus {
  money.use((s) => Object.values(s.subscriptions).filter(({ ref }) => ref === REF));
  return primeStatus();
}

export function joinPrime(
  plan: 'month' | 'year',
  source: PaySource
): { ok: true } | { ok: false; message: string } {
  const status = primeStatus();
  if (status.active && !status.canceled) return { ok: true };
  const trial = status.trialAvailable;
  const result = subscribe({
    merchant: 'Amazon Prime',
    plan: plan === 'year' ? 'Prime annual membership' : 'Prime monthly membership',
    amountCents: PRIME[plan].cents,
    interval: plan,
    source,
    category: 'shopping',
    ref: REF,
    ...(trial && { trialUntil: clock.now() + TRIAL })
  });
  return result.ok ? { ok: true } : result;
}

export function leavePrime(): void {
  const { subscription } = primeStatus();
  if (subscription && subscription.status !== 'canceled') cancelSubscription(subscription.id);
}
