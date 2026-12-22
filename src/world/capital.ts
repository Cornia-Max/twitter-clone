import { clock } from '@/kernel/clock';
import { deliverEmail, receiveSms } from './comms';
import { credit, issueCard, liquidCents, money, openAccount, usd } from './money';
import { player } from './player';
import type { Cents, Id } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';

/* The player's own money: what a world begins with, and what they add later in Settings. It is booked as a transfer,
   which is no income to anybody: not to the tax office, not in the books, not in what a lender counts as revenue. */

/** What a world can start with, and what the cash of a running one can be brought up to. */
export const CAPITAL: Cents[] = [100_000_000, 400_000_000, 14_000_000_000];
export const MOST_CAPITAL: Cents = 1_000_000_000_000;

/** What the bank gives a customer with this much on their credit card. */
export const cardLimitFor = (cents: Cents): Cents =>
  cents >= 10_000_000_000 ? 10_000_000 : cents >= 400_000_000 ? 5_000_000 : 2_500_000;

/** '$140,000,000': whole amounts without their cents. */
export const inDollars = (cents: Cents): string => usd(cents).replace(/\.00$/, '');

/** A wire into the player's account, and what the bank says about it. */
export function wireIn({
  account,
  cents,
  memo,
  ref,
  more = ''
}: {
  account: MoneyAccount;
  cents: Cents;
  memo: string;
  ref: string;
  /** What else the bank has to say in its mail. */
  more?: string;
}): boolean {
  const booked = credit({
    accountId: account.id,
    amountCents: cents,
    merchant: 'Incoming domestic wire',
    memo,
    category: 'transfer',
    ref
  });
  if (!booked) return false;
  const last4 = account.number.slice(-4);
  receiveSms({
    thread: '24273',
    threadName: 'Chase',
    body: `Chase: You received a wire transfer of ${usd(cents)} in account ending in ${last4}.`
  });
  deliverEmail({
    from: { name: 'Chase', email: 'no.reply.alerts@chase.com' },
    brand: 'chase',
    subject: `You received a wire transfer of ${usd(cents)}`,
    text: `You received a wire transfer.\n\nAmount: ${usd(cents)}\nTo: ${account.name} (...${last4})\nReceived: ${new Date(clock.now()).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}\n\nThe money is available now.${more && `\n\n${more}`}`,
    category: 'updates'
  });
  return true;
}

const ADDED = 'setup:added';

/** Where it arrives: the player's own checking account at Chase, the oldest that is in use. */
export function mainChecking(
  accounts: Record<Id, MoneyAccount> = money.get().accounts
): MoneyAccount | undefined {
  return Object.values(accounts)
    .filter((a) => a.kind === 'checking' && a.owner === 'personal' && a.institution === 'chase')
    .filter((a) => a.status === 'active')
    .sort((a, b) => a.openedAt - b.openedAt)[0];
}

/**
 * Brings what the player has in all their accounts up to `target`. Asked for twice, the second time finds nothing
 * missing; it never takes anything away. Returns what arrived.
 */
export function bringCashTo(target: Cents): Cents {
  const goal = Math.min(MOST_CAPITAL, Math.round(target));
  const missing = goal - liquidCents();
  if (!(missing > 0)) return 0;
  let account = mainChecking();
  if (!account) {
    // Lost with a bankruptcy, or closed.
    account = openAccount({ kind: 'checking', institution: 'chase', name: 'Total Checking' });
    issueCard({ accountId: account.id, kind: 'debit', label: 'Chase Debit' });
  }
  const limit = cardLimitFor(goal);
  const card = Object.values(money.get().accounts).find(
    (a) =>
      a.kind === 'credit' &&
      a.institution === 'chase' &&
      a.owner === 'personal' &&
      a.status === 'active' &&
      (a.creditLimitCents ?? 0) < limit
  );
  const came = wireIn({
    account,
    cents: missing,
    memo: 'Own funds',
    ref: ADDED,
    more: card && `We have also raised the credit limit of your ${card.name} to ${inDollars(limit)}.`
  });
  if (!came) return 0;
  if (card) money.set((s) => void (s.accounts[card.id].creditLimitCents = limit));
  player.set((s) => void (s.me && (s.me.startingCapitalCents += missing)));
  return missing;
}

/** '140000000', '$140,000,000', '140M', '1.5 billion' in cents. Null when it is no amount. */
export function readAmount(text: string): Cents | null {
  const [, digits, unit = ''] =
    /^\$?\s*([\d,]*\.?\d+|[\d,]+\.?)\s*(k|thousand|m|mn|million|mio|b|bn|billion)?\s*(?:usd|dollars?)?$/i.exec(
      text.trim()
    ) ?? [];
  const value = digits === undefined ? NaN : Number(digits.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  const times = { k: 1e3, t: 1e3, m: 1e6, b: 1e9 }[unit[0]?.toLowerCase() ?? ''] ?? 1;
  return Math.round(value * times * 100);
}
