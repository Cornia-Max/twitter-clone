import { money } from '@/world/money';
import type { MoneyAccount, PaymentCard, Subscription, Txn } from '@/contracts/money';

interface MoneyState {
  accounts: Record<string, MoneyAccount>;
  cards: Record<string, PaymentCard>;
  txns: Txn[];
  subscriptions: Record<string, Subscription>;
}
/** Everything about money, re-read whenever any of it changes. `pick` may build new objects. */
export function useMoney<T>(pick: (s: MoneyState) => T): T {
  const state = money.use((s) => s) as MoneyState;
  return pick(state);
}
