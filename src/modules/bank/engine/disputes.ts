import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { worldBrief } from '@/world/brief';
import { recall, record } from '@/world/journal';
import { money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { notify } from '@/world/comms';
import { give, take } from './accounts';
import { longDate, secureMessage } from './notice';
import { payPalMail } from './paypal-mail';
import { bank } from './state';
import type { Id } from '@/contracts/common';
import type { Dispute } from './types';

declare module '@/kernel/bus' {
  interface WorldEvents {
    /** The player disputes a payment. The merchant's module may react: suspend the service, send evidence. */
    'bank.dispute': { dispute: Dispute; ref?: string; event: 'opened' | 'won' | 'lost' | 'withdrawn' };
  }
}
declare module '@/kernel/scheduler' {
  interface TaskMap {
    'bank.dispute': { disputeId: Id };
  }
}

export const DISPUTE_REASONS = [
  'I did not make this charge',
  'I was charged twice',
  'The amount is wrong',
  'I did not receive what I paid for',
  'What I got is not as described',
  'I canceled this',
  'I returned it and got no refund'
];

const txnOf = (id: Id) => money.get().txns.find((t) => t.id === id);
export const disputeOf = (txnId: Id): Dispute | undefined =>
  bank.get().disputes.find((d) => d.txnId === txnId);

/** Only charges that left the account, no older than the rules allow, and only once. */
export function canDispute(txnId: Id): true | string {
  const txn = txnOf(txnId);
  if (!txn || txn.amountCents >= 0 || txn.status === 'declined')
    return 'This transaction cannot be disputed.';
  if (txn.status === 'refunded') return 'This charge was already refunded.';
  if (
    ['fees', 'interest', 'taxes', 'loan'].includes(txn.category) ||
    (!txn.cardId && txn.category === 'transfer')
  )
    return 'This is not a purchase. Please message us about it.';
  if (clock.now() - txn.at > 120 * DAY) return 'Purchases can be disputed for 120 days.';
  if (disputeOf(txnId)) return 'You already opened a dispute for this transaction.';
  return true;
}

export function openDispute(input: Pick<Dispute, 'txnId' | 'rail' | 'reason' | 'text'>): Dispute | null {
  const txn = txnOf(input.txnId);
  if (!txn || canDispute(input.txnId) !== true) return null;
  const now = clock.now();
  const provisional = input.rail === 'chase';
  const dispute: Dispute = {
    ...input,
    id: newId('dsp'),
    merchant: txn.merchant,
    amountCents: -txn.amountCents,
    openedAt: now,
    provisional,
    status: 'open'
  };
  bank.set((s) => void s.disputes.unshift(dispute));
  if (provisional)
    give(txn.accountId, {
      amountCents: dispute.amountCents,
      merchant: 'TEMPORARY CREDIT DISPUTE',
      memo: txn.merchant,
      category: 'refund',
      ref: `dispute:${dispute.id}`
    });
  schedule(
    'bank.dispute',
    { disputeId: dispute.id },
    {
      in: input.rail === 'paypal' ? chaos.float(2, 7) * DAY : chaos.float(6, 14) * DAY,
      key: `dispute:${dispute.id}`
    }
  );
  record({
    text: `${playerName()} disputed a payment of ${usd(dispute.amountCents)} to ${txn.merchant}: ${input.reason}.`,
    weight: 0.25
  });
  bus.emit('bank.dispute', { dispute, ref: txn.ref, event: 'opened' });
  return dispute;
}

function settle(id: Id, status: 'won' | 'lost' | 'withdrawn', letter: string, answer?: string): void {
  const dispute = bank.get().disputes.find((d) => d.id === id);
  if (dispute?.status !== 'open') return;
  const now = clock.now();
  bank.set((s) => {
    const target = s.disputes.find((d) => d.id === id);
    if (target) Object.assign(target, { status, letter, answer, closedAt: now });
  });
  const txn = txnOf(dispute.txnId);
  if (txn) {
    if (status !== 'won' && dispute.provisional)
      take(txn.accountId, {
        amountCents: dispute.amountCents,
        merchant: 'DISPUTE CREDIT REVERSED',
        memo: txn.merchant,
        category: 'refund',
        ref: `dispute:${id}`
      });
    if (status === 'won' && !dispute.provisional)
      give(txn.accountId, {
        amountCents: dispute.amountCents,
        merchant: txn.merchant,
        memo: 'Refund, PayPal Purchase Protection',
        category: 'refund',
        ref: `dispute:${id}`
      });
  }
  bus.emit('bank.dispute', { dispute: { ...dispute, status }, ref: txn?.ref, event: status });
  if (status === 'withdrawn') return;
  const subject = status === 'won' ? 'Your dispute was decided in your favor' : 'Your dispute was closed';
  if (dispute.rail === 'chase') secureMessage({ subject, text: letter, mail: true });
  else {
    payPalMail({ subject, text: letter });
    notify({ appId: 'paypal', title: 'PayPal', body: subject, path: '/activity', group: 'paypal' });
  }
  record({
    text: `The dispute of ${playerName()} over ${usd(dispute.amountCents)} at ${dispute.merchant} was ${status === 'won' ? 'won, the money is back' : 'lost'}.`,
    weight: 0.25
  });
}
export const withdrawDispute = (id: Id): void => settle(id, 'withdrawn', 'You withdrew this dispute.');

const EXAMINER = `You examine payment disputes for a payment company. First answer as the merchant would: do they fight it, and with what evidence that such a company really has (delivery, logs, terms, usage, a refund already made)? Then decide by the card network's rules on the evidence of both sides.
The facts come from this world. A service that was used was delivered. A customer who claims not to have made a payment they made themselves, on their own phone, for something they then used, loses. A merchant who did not deliver, charged twice or ignores a valid cancellation loses. If nothing speaks against the customer, the customer wins.
letter is the decision as the company writes it to the customer: three to five plain sentences naming the merchant, the amount and the reason.`;
const Ruling = z.object({
  merchantAnswer: z.string().describe('one or two sentences, or empty when they do not respond'),
  winner: z.enum(['customer', 'merchant']),
  letter: z.string()
});

onTask('bank.dispute', async ({ disputeId }) => {
  const dispute = bank.get().disputes.find((d) => d.id === disputeId);
  if (dispute?.status !== 'open') return;
  const txn = txnOf(dispute.txnId);
  const refunded = money
    .get()
    .txns.some(
      (t) =>
        t.category === 'refund' && !!txn?.ref && t.ref === txn.ref && t.amountCents >= dispute.amountCents
    );
  if (!txn || txn.status === 'refunded' || refunded)
    return settle(
      disputeId,
      'lost',
      `${dispute.merchant} already refunded ${usd(dispute.amountCents)}. We closed your dispute because nothing is owed.`
    );
  if (!brainAvailable('react')) return { retryIn: 6 * HOUR };
  const around = money
    .get()
    .txns.filter((t) => t.merchant === txn.merchant && t.id !== txn.id && Math.abs(t.at - txn.at) < 60 * DAY)
    .slice(0, 8);
  try {
    const ruling = await brain.json({
      task: 'bank.dispute',
      lane: 'react',
      system: EXAMINER,
      schema: Ruling,
      prompt: `${worldBrief({ news: 0 })}
<payment>
${usd(dispute.amountCents)} to ${txn.merchant} on ${longDate(txn.at)}${txn.memo ? `, "${txn.memo}"` : ''}, category ${txn.category}, ${txn.cardId ? 'by card, from the phone of the account holder' : 'from the account holder'}.
Other payments to them: ${around.map((t) => `${usd(-t.amountCents)} on ${longDate(t.at)} (${t.status})`).join('; ') || 'none'}
</payment>
<claim>
Reason chosen: ${dispute.reason}
In the customer's words: ${dispute.text || 'nothing added'}
</claim>
<what_happened>
${recall({ about: `${txn.merchant} ${txn.memo ?? ''}`, limit: 8, everything: true }).join('\n') || 'Nothing else is known.'}
</what_happened>
The company deciding is ${dispute.rail === 'chase' ? 'Chase' : 'PayPal'}.`
    });
    settle(disputeId, ruling.winner === 'customer' ? 'won' : 'lost', ruling.letter, ruling.merchantAnswer);
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
    throw error;
  }
});
