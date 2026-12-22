import { clock, DAY } from '@/kernel/clock';
import { money, refund, usd } from '@/world/money';
import type { Ability } from '@/contracts/actors';
import type { Txn } from '@/contracts/money';
import type { Ms } from '@/contracts/common';

/** Payments to a merchant that can still go back, newest first. */
export const payments = (match: (txn: Txn) => boolean, within: Ms): Txn[] => {
  const now = clock.now();
  return money
    .get()
    .txns.filter(
      (t) => t.amountCents < 0 && t.status !== 'refunded' && t.status !== 'declined' && now - t.at < within
    )
    .filter(match);
};

export const paymentLine = (t: Txn): string =>
  `${t.id}: ${usd(-t.amountCents)} on ${new Date(t.at).toDateString()}, ${t.memo ?? t.merchant}`;

/** Lets a help desk give back one of these payments, in full or in part. */
export function refundAbility({
  merchant,
  match,
  days,
  rule,
  after
}: {
  merchant: string;
  match: (txn: Txn) => boolean;
  days: number;
  /** The product's own refund policy, for whoever decides. */
  rule: string;
  after?: (txn: Txn) => void;
}): Ability | null {
  const open = payments(match, days * DAY);
  if (!open.length) return null;
  return {
    id: `refund_${merchant.toLowerCase().replace(/[^a-z]/g, '')}`,
    what: `give back a payment to ${merchant}. ${rule} text: the id of the payment. amount: dollars, or nothing for all of it. Payments: ${open.slice(0, 8).map(paymentLine).join('; ')}`,
    allow: ({ text, amount }) => {
      const txn = open.find(({ id }) => id === text?.trim());
      if (!txn) return 'needs the id of one of the listed payments';
      return amount !== undefined && (amount <= 0 || amount * 100 > -txn.amountCents)
        ? 'cannot give back more than was paid'
        : true;
    },
    run: ({ text, amount }) => {
      const txn = open.find(({ id }) => id === text?.trim());
      const back = txn && refund(txn.id, amount === undefined ? undefined : Math.round(amount * 100));
      if (!txn || !back) return 'The payment could not be given back.';
      after?.(txn);
      return `${merchant} gave ${usd(back.amountCents)} back to the player.`;
    }
  };
}
