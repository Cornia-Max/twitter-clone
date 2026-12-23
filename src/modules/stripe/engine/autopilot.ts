import { bus } from '@/kernel/bus';
import { clock, DAY } from '@/kernel/clock';
import { oneLine, quoted } from '@/brain/quote';
import { addSource, arrived } from '@/world/autopilot';
import { inHomeTime } from '@/world/brief';
import { companies } from '@/world/company';
import { usd } from '@/world/money';
import {
  acceptDispute,
  disputeOf,
  EVIDENCE,
  evidenceFor,
  REASONS,
  saveEvidence,
  submitEvidence
} from './disputes';
import { refundable, refundPayment } from './payments';
import { flows, getMerchant, paymentOf } from './state';
import type { Ms, Unsubscribe } from '@/contracts/common';
import type { Act, Matter } from '@/world/autopilot';
import type { Dispute, Payment } from './types';

/* Customers who paid, for the deputy of the company: refunds and disputes. */

const day = (at: Ms): string => inHomeTime(at, { month: 'short', day: 'numeric' });
const isOurs = (companyId: string): boolean =>
  !!companies.get().items[companyId] && (getMerchant()?.companyId ?? companyId) === companyId;

/** What this person paid and could get back, newest first. */
function paidBy(address: string | undefined, actorId: string | undefined): Payment[] {
  const { payments, customers } = flows.get();
  const mail = address?.toLowerCase();
  return payments
    .filter(
      (p) =>
        p.live &&
        refundable(p) > 0 &&
        ((!!mail && p.email.toLowerCase() === mail) ||
          (!!actorId && !!p.customerId && customers[p.customerId]?.actorId === actorId))
    )
    .sort((a, b) => b.at - a.at)
    .slice(0, 3);
}

function refund(matter: Matter): Act[] {
  const paid = paidBy(matter.address, matter.actorId);
  if (!paid.length) return [];
  const which = (pick?: string): Payment => paid.find(({ id }) => id === pick) ?? paid[0];
  const sum = ({ cents, pick }: { cents?: number; pick?: string }): number => {
    const most = refundable(which(pick));
    return Math.min(cents ?? most, most);
  };
  return [
    {
      id: 'refund',
      area: 'customers',
      cents: sum,
      // Money that has been booked back is gone. Until then it can be called off.
      wait: 90_000,
      what: `gives money back for a payment of theirs, as much as "usd" says, all of it without. "pick" is the payment: ${paid.map((p) => `${p.id} (${usd(refundable(p))}, ${oneLine(p.description || 'payment')}, ${day(p.at)})`).join('; ')}`,
      run: (input, on) => {
        const payment = which(input.pick);
        const cents = sum(input);
        if (!on()) throw new Error('Called off.');
        const result = refundPayment(payment.id, cents, 'requested_by_customer');
        if (!result.ok) throw new Error(result.message);
        return { cents, app: 'stripe', path: `/payments/${payment.id}` };
      }
    }
  ];
}

function dispute(d: Dispute): Matter {
  const payment = paymentOf(d.paymentId);
  const field = evidenceFor(d.reason).find((key) => key !== 'product_description') ?? 'uncategorized_text';
  return {
    id: `sale:dispute:${d.id}`,
    area: 'customers',
    title: `${payment?.name || payment?.email || 'A customer'} disputes ${usd(d.amountCents)}`,
    address: payment?.email,
    at: d.openedAt,
    dueAt: d.dueAt,
    stamp: d.status,
    facts: `${oneLine(`Their bank took back ${usd(d.amountCents)} for "${payment?.description || 'a payment'}" of ${payment ? day(payment.at) : 'earlier'}. Reason: ${REASONS[d.reason].meaning} Whoever answers with facts by ${day(d.dueAt)} may win it back; who does not, loses it. Wanted as evidence: ${EVIDENCE[field].label}.`)}\n<they_told_their_bank>\n${quoted(d.claim)}\n</they_told_their_bank>`,
    story: d.claim,
    theirs: '',
    app: 'stripe',
    path: `/disputes/${d.id}`,
    acts: [
      {
        id: 'fight',
        area: 'customers',
        what: 'hands in evidence, written in "text": only facts that stand here. Final, there is one try',
        run: ({ text = '' }, on) => {
          if (!text.trim()) throw new Error('There was no evidence to hand in.');
          if (!on()) throw new Error('Called off.');
          saveEvidence(d.id, { ...disputeOf(d.id)?.evidence, [field]: text });
          submitEvidence(d.id);
          return {};
        }
      },
      {
        id: 'accept',
        area: 'customers',
        what: 'accepts it: the money stays with the customer. Right when they are right',
        run: (_, on) => {
          if (!on()) throw new Error('Called off.');
          acceptDispute(d.id);
          return {};
        }
      }
    ]
  };
}

export const startAutopilotSales = (): Unsubscribe[] => [
  addSource({
    id: 'sale',
    list: ({ companyId }) =>
      isOurs(companyId)
        ? flows
            .get()
            .disputes.filter(({ live, status }) => live && status === 'needs_response')
            .slice(0, 5)
            .map(dispute)
        : [],
    facts: ({ companyId }) => {
      if (!isOurs(companyId)) return [];
      const since = clock.now() - 30 * DAY;
      const sold = flows.get().payments.filter((p) => p.live && p.status === 'succeeded' && p.at >= since);
      if (!sold.length) return [];
      const what = [...new Set(sold.map(({ description }) => description).filter(Boolean))].slice(0, 8);
      return [
        `Sold in the last 30 days: ${sold.length} payments, ${usd(sold.reduce((sum, p) => sum + p.amountCents - p.refundedCents, 0))}. What was bought: ${what.join('; ')}`
      ];
    },
    more: (matter, { companyId }) =>
      matter.id.startsWith('talk:') && isOurs(companyId) ? refund(matter) : []
  }),
  bus.on('stripe.dispute', () => arrived())
];
