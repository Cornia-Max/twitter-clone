import { money } from '@/world/money';
import { ORGS } from '@/world/orgs';
import type { MoneyAccount } from '@/contracts/money';

export const institutionName = (id: string): string =>
  ORGS.find((o) => o.domain.split('.')[0] === id)?.name ??
  id.replace(/(^|[-_ ])\w/g, (c) => c.toUpperCase()).replace(/[-_]/g, ' ');

/** Accounts at a bank that can receive payouts. */
export const useBankAccounts = (): MoneyAccount[] =>
  money.use((s) =>
    Object.values(s.accounts).filter(
      (a) => (a.kind === 'checking' || a.kind === 'savings') && a.status !== 'closed'
    )
  );
export function useBankLabel(accountId: string | undefined): string {
  const { account } = money.use((s) => ({ account: accountId ? s.accounts[accountId] : undefined }));
  return account
    ? `${institutionName(account.institution)} •••• ${account.number.slice(-4)}`
    : 'STRIPE TEST BANK •••• 6789';
}
