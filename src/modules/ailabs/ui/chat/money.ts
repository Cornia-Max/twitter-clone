import { clock, HOUR, useNow } from '@/kernel/clock';
import { shortDate, timeOfDay } from '@/ui/format';
import { money } from '@/world/money';
import { allowance, planOf, refOf, subscriptionOf, terms } from '../../engine/chat/plans';
import { useApp } from './app';
import type { Ms } from '@/contracts/common';
import type { Subscription, Txn } from '@/contracts/money';
import type { Allowance } from '../../engine/chat/plans';
import type { Plan } from '../../engine/chat/products';

/** Renders again when a plan is paid, renewed or lost. */
export const useMoney = (): void => void money.use((s) => s.subscriptions);

export function usePlan(): { plan: Plan; subscription: Subscription | undefined; allowance: Allowance } {
  const { product, account } = useApp();
  const now = useNow(20_000);
  useMoney();
  terms.use((s) => s.generosity);
  return {
    plan: planOf(product.id, account),
    subscription: subscriptionOf(account),
    allowance: allowance(product.id, now)
  };
}

/** '4:00 PM', or with the day when that is not today. */
export const whenFree = (at: Ms): string =>
  at - clock.now() < 20 * HOUR ? timeOfDay(at) : `${shortDate(at)}, ${timeOfDay(at)}`;

export function useInvoices(): Txn[] {
  const { account } = useApp();
  const ref = account && refOf(account);
  const { txns } = money.use((s) => ({ txns: s.txns }));
  return ref
    ? txns.filter((txn) => txn.ref === ref && txn.status !== 'declined').sort((a, b) => b.at - a.at)
    : [];
}
