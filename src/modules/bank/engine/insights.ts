import { clock, DAY } from '@/kernel/clock';
import { money } from '@/world/money';
import { chaseAccounts, isDeposit } from './accounts';
import { dayOf, eastern } from './calendar';
import { isCreditCard } from './credit-card';
import type { Cents, Ms } from '@/contracts/common';
import type { Txn, TxnCategory } from '@/contracts/money';

export const CATEGORY_NAMES: Record<TxnCategory, string> = {
  income: 'Income',
  sales: 'Sales',
  payout: 'Payouts',
  transfer: 'Transfers',
  compute: 'Cloud computing',
  hosting: 'Hosting',
  domains: 'Domains',
  payroll: 'Payroll',
  software: 'Software & subscriptions',
  shopping: 'Shopping',
  fees: 'Fees & interest',
  taxes: 'Taxes',
  legal: 'Legal services',
  marketing: 'Advertising',
  donation: 'Gifts & donations',
  investment: 'Investments',
  loan: 'Loan payments',
  interest: 'Fees & interest',
  refund: 'Refunds',
  utilities: 'Bills & utilities',
  hardware: 'Hardware',
  other: 'Everything else'
};
export const CATEGORY_COLOURS: Partial<Record<TxnCategory, string>> = {
  compute: '#0b6efd',
  hosting: '#12a594',
  domains: '#6b8afd',
  payroll: '#f0883e',
  software: '#8250df',
  shopping: '#d6336c',
  fees: '#868e96',
  interest: '#868e96',
  taxes: '#495057',
  legal: '#b08900',
  marketing: '#e8590c',
  donation: '#e64980',
  utilities: '#2f9e44',
  hardware: '#1098ad',
  loan: '#5c7cfa',
  other: '#adb5bd'
};

export interface Month {
  from: Ms;
  to: Ms;
  label: string;
}
export function monthOf(at: Ms, back = 0): Month {
  const { year, month } = dayOf(at);
  const from = eastern(year, month - back, 1);
  return {
    from,
    to: eastern(year, month - back + 1, 1),
    label: new Date(from + DAY).toLocaleDateString('en-US', { month: 'long', timeZone: 'America/New_York' })
  };
}

const NOT_SPENDING: TxnCategory[] = ['transfer', 'investment', 'income', 'sales', 'payout'];

/** Money in and out of the player's Chase accounts; moves between them and card payments are neither. */
export function spendingIn(month: Pick<Month, 'from' | 'to'>, owner?: 'personal' | 'business') {
  const accounts = chaseAccounts().filter(
    (a) => (isDeposit(a) || isCreditCard(a)) && (!owner || a.owner === owner)
  );
  const cards = new Set(accounts.filter(isCreditCard).map((a) => a.id));
  const ids = new Set(accounts.map((a) => a.id));
  const byCategory = new Map<TxnCategory, { cents: Cents; txns: Txn[] }>();
  let inCents = 0;
  let outCents = 0;
  for (const t of money.get().txns) {
    if (
      !ids.has(t.accountId) ||
      t.at < month.from ||
      t.at >= month.to ||
      t.status === 'declined' ||
      t.status === 'refunded'
    )
      continue;
    if (t.category === 'transfer' || (t.category === 'loan' && t.amountCents > 0)) continue;
    if (t.amountCents > 0) {
      if (!cards.has(t.accountId) && t.category !== 'refund') inCents += t.amountCents;
      continue;
    }
    if (NOT_SPENDING.includes(t.category)) continue;
    outCents -= t.amountCents;
    const key: TxnCategory = t.category === 'interest' ? 'fees' : t.category;
    const entry = byCategory.get(key) ?? { cents: 0, txns: [] };
    entry.cents -= t.amountCents;
    entry.txns.push(t);
    byCategory.set(key, entry);
  }
  return {
    inCents,
    outCents,
    categories: [...byCategory].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.cents - a.cents)
  };
}

export interface Snapshot {
  icon: 'spend' | 'income' | 'bill' | 'calendar';
  text: string;
  path: string;
}
/** One true sentence about today for the card at the top of the app. */
export function snapshot(now: Ms = clock.now(), format: (cents: Cents) => string): Snapshot | null {
  const this_ = monthOf(now);
  const before = monthOf(now, 1);
  const current = spendingIn({ from: this_.from, to: now + 1 });
  const last = spendingIn({ from: before.from, to: before.from + (now - this_.from) });
  if (last.outCents > 0 && current.outCents > 0) {
    const difference = current.outCents - last.outCents;
    return {
      icon: 'spend',
      text: `You've spent ${format(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than at this time in ${before.label}.`,
      path: '/plan/spending'
    };
  }
  const [top] = current.categories;
  if (top)
    return {
      icon: 'spend',
      text: `You've spent ${format(current.outCents)} in ${this_.label}, most of it on ${CATEGORY_NAMES[top.category].toLowerCase()}.`,
      path: '/plan/spending'
    };
  if (current.inCents)
    return {
      icon: 'income',
      text: `${format(current.inCents)} came into your accounts in ${this_.label}.`,
      path: '/plan/spending'
    };
  return null;
}
