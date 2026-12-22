import { clock, DAY } from '@/kernel/clock';
import { money, refund, usd } from '@/world/money';
import { planOf, REFUND_DAYS } from '../../../engine/hosted/plans';
import { HOSTING_NS } from '../../../engine/hosted/zone';
import { closeHosting } from '../../../engine/hosted/open';
import { accounts, hostedLogs, stageOf } from '../../../engine/hosted/state';
import {
  boxesOf,
  boxTrouble,
  closeMail,
  isRunning,
  mailPlan,
  recordState,
  services
} from '../../../engine/hosted/mailboxes';
import type { Ability } from '@/contracts/actors';
import type { Cents } from '@/contracts/common';

const date = (at: number): string => new Date(at).toDateString();

/** What the support desk sees of hosting and email in the account of whoever writes. */
export function productFacts(): string[] {
  return [
    ...accounts().map((a) => {
      const errors = (hostedLogs.get().errors[a.id] ?? []).slice(-3);
      return `Hosting ${planOf(a.plan).name} for ${a.domain}: ${stageOf(a)}${a.suspended ? ` (${a.suspended.reason})` : ''}, server ${a.server}, IP ${a.ip}, cPanel user ${a.username}, bought ${date(a.createdAt)} for ${usd(a.paidCents)}, runs until ${date(a.expiresAt)}, auto-renew ${a.autoRenew ? 'on' : 'off'}. Sites: ${a.domains.map((d) => `${d.name} in ${d.root}`).join(', ')}. Its nameservers: ${HOSTING_NS.join(' ')}.${errors.length ? ` Last errors: ${errors.map((e) => JSON.stringify(e)).join(' ')}` : ''}`;
    }),
    ...services().map((s) => {
      const missing = recordState(s.domain).filter(({ live }) => !live);
      return `Private Email ${mailPlan(s.plan).name} for ${s.domain}: ${isRunning(s, clock.now()) ? 'running' : 'ended'}, until ${date(s.expiresAt)}, bought ${date(s.createdAt)}. Mailboxes: ${
        boxesOf(s.id)
          .map((b) => `${b.email}${boxTrouble(b) ? ` (${boxTrouble(b)})` : ''}`)
          .join(', ') || 'none'
      }. Records not visible: ${missing.map(({ record }) => `${record.type} ${record.name} ${record.value}`).join('; ') || 'none'}.`;
    })
  ];
}

interface Cancellable {
  id: string;
  what: string;
  cents: Cents;
  end: () => void;
}

const cancellable = (): Cancellable[] => {
  const since = clock.now() - REFUND_DAYS * DAY;
  return [
    ...accounts()
      .filter((a) => a.createdAt > since)
      .map((a) => ({
        id: a.id,
        what: `hosting ${planOf(a.plan).name} for ${a.domain}`,
        cents: a.paidCents,
        order: a.orderId,
        end: () => closeHosting(a.id)
      })),
    ...services()
      .filter((s) => s.createdAt > since)
      .map((s) => ({
        id: s.id,
        what: `Private Email ${mailPlan(s.plan).name} for ${s.domain}`,
        cents: s.paidCents,
        order: s.orderId,
        end: () => closeMail(s.id)
      }))
  ].map(({ order, ...rest }) => ({
    ...rest,
    end: () => {
      const txn = money
        .get()
        .txns.find((t) => t.ref === `namecheap:${order}` && t.amountCents < 0 && t.status !== 'refunded');
      if (txn && rest.cents) refund(txn.id, rest.cents);
      rest.end();
    }
  }));
};

/** Hosting and email go back within 30 days of the purchase, with their files and mailboxes. */
export function cancelAbility(): Ability | null {
  const list = cancellable();
  if (!list.length) return null;
  const find = (text?: string): Cancellable | undefined => list.find(({ id }) => id === text?.trim());
  return {
    id: 'cancel_hosting_product',
    what: `cancel hosting or Private Email within ${REFUND_DAYS} days of the purchase and give the money back. All its files or mailboxes are deleted at once: say so and let the customer confirm before you do it. text: the id. Possible: ${list.map(({ id, what, cents }) => `${id}: ${what}, ${usd(cents)}`).join('; ')}`,
    allow: ({ text }) => (find(text) ? true : 'needs the id of one of the listed products'),
    run: ({ text }) => {
      const product = find(text);
      if (!product) return 'Nothing was cancelled.';
      product.end();
      return `Namecheap cancelled ${product.what} and gave ${usd(product.cents)} back.`;
    }
  };
}
