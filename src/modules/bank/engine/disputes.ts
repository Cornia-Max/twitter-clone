import { z } from 'zod';
import { brain, brainAvailable, BrainError } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR, MINUTE } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout } from '@/world/actors';
import { worldBrief } from '@/world/brief';
import { recall, record } from '@/world/journal';
import { money, usd } from '@/world/money';
import { returned } from '@/world/pay';
import { playerName } from '@/world/player';
import { mail, notify } from '@/world/comms';
import { give, take } from './accounts';
import { merchantDomain } from './merchant';
import { longDate, secureMessage } from './notice';
import { payPalMail } from './paypal-mail';
import { bank } from './state';
import type { Id, Ms } from '@/contracts/common';
import type { Txn } from '@/contracts/money';
import type { Dispute, Payment } from './types';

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

/** Money sent to a person is no purchase: other things go wrong with it. */
export const TRANSFER_REASONS = [
  'I did not send this',
  'I sent it to the wrong person',
  'I sent the wrong amount',
  'I did not get what I paid for',
  'I was scammed',
  'Somebody pretended to be my bank or the government'
];

/** The Zelle payment or wire behind a line on the account. */
export function transferBehind(txn: Txn): Payment | undefined {
  const id = /^payment:(.+)/.exec(txn.ref ?? '')?.[1];
  const payment = id ? bank.get().payments.find((p) => p.id === id) : undefined;
  return payment?.txnId === txn.id && ['zelle', 'wire'].includes(payment.kind) ? payment : undefined;
}
const RAILS = { zelle: 'Zelle payment', wire: 'wire' };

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
  if (clock.now() - txn.at > 120 * DAY)
    return 'This is more than 120 days ago. We cannot look into it any more.';
  if (disputeOf(txnId)) return 'You already opened a dispute for this transaction.';
  return true;
}

export function openDispute(input: Pick<Dispute, 'txnId' | 'rail' | 'reason' | 'text'>): Dispute | null {
  const txn = txnOf(input.txnId);
  if (!txn || canDispute(input.txnId) !== true) return null;
  const now = clock.now();
  const transfer = transferBehind(txn);
  const provisional = input.rail === 'chase' && !transfer;
  const dispute: Dispute = {
    ...input,
    id: newId('dsp'),
    merchant: transfer?.payee ?? txn.merchant,
    ...(transfer && { transfer: transfer.kind as 'zelle' | 'wire' }),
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
    text: transfer
      ? `${playerName()} reported a ${RAILS[dispute.transfer!]} of ${usd(dispute.amountCents)} to ${dispute.merchant} to Chase: ${input.reason}.`
      : `${playerName()} disputed a payment of ${usd(dispute.amountCents)} to ${txn.merchant}: ${input.reason}.`,
    weight: 0.25
  });
  bus.emit('bank.dispute', { dispute, ref: txn.ref, event: 'opened' });
  return dispute;
}

function settle(
  id: Id,
  status: 'won' | 'lost' | 'withdrawn',
  letter: string,
  answer?: string,
  at: Ms = clock.now(),
  /** The person who got the money has given it back. */
  byRecipient?: boolean
): void {
  const dispute = bank.get().disputes.find((d) => d.id === id);
  if (dispute?.status !== 'open') return;
  bank.set((s) => {
    const target = s.disputes.find((d) => d.id === id);
    if (target) Object.assign(target, { status, letter, answer, closedAt: at });
  });
  const txn = txnOf(dispute.txnId);
  if (txn) {
    if (status === 'won') money.set((s) => void (s.txns.find((t) => t.id === txn.id)!.status = 'refunded'));
    if (status !== 'won' && dispute.provisional)
      take(txn.accountId, {
        amountCents: dispute.amountCents,
        merchant: 'DISPUTE CREDIT REVERSED',
        memo: txn.merchant,
        category: 'refund',
        ref: `dispute:${id}`,
        at
      });
    if (status === 'won' && !dispute.provisional)
      give(txn.accountId, {
        amountCents: dispute.amountCents,
        merchant: !dispute.transfer
          ? txn.merchant
          : byRecipient
            ? `${dispute.transfer === 'zelle' ? 'Zelle payment' : 'Wire'} returned by ${dispute.merchant}`
            : 'CLAIM CREDIT',
        memo: dispute.transfer ? undefined : 'Refund, PayPal Purchase Protection',
        category: 'refund',
        ref: `dispute:${id}`,
        at
      });
  }
  bus.emit('bank.dispute', { dispute: { ...dispute, status }, ref: txn?.ref, event: status });
  if (status === 'withdrawn') return;
  const subject = dispute.transfer
    ? status === 'won'
      ? 'You got your money back'
      : 'Your report was closed'
    : status === 'won'
      ? 'Your dispute was decided in your favor'
      : 'Your dispute was closed';
  if (dispute.rail === 'chase') secureMessage({ subject, text: letter, at, mail: true });
  else {
    payPalMail({ subject, text: letter, at });
    notify({ appId: 'paypal', title: 'PayPal', body: subject, path: '/activity', group: 'paypal' });
  }
  record({
    text: dispute.transfer
      ? `Chase closed the report of ${playerName()} about ${usd(dispute.amountCents)} sent to ${dispute.merchant}: ${status !== 'won' ? 'the money is not coming back' : byRecipient ? `${dispute.merchant} gave it back` : 'the bank paid it back'}.`
      : `The dispute of ${playerName()} over ${usd(dispute.amountCents)} at ${dispute.merchant} was ${status === 'won' ? 'won, the money is back' : 'lost'}.`,
    weight: 0.25,
    at
  });
}
export const withdrawDispute = (id: Id): void => settle(id, 'withdrawn', 'You withdrew this dispute.');

const EXAMINER = `You examine payment disputes for a payment company. First answer as the merchant would: do they fight it, and with what evidence that such a company really has (delivery, logs, terms, usage, a refund already made)? Then decide by the card network's rules on the evidence of both sides.
The facts come from this world. A service that was used was delivered. A customer who claims not to have made a payment they made themselves, on their own phone, for something they then used, loses. A merchant who did not deliver, charged twice or ignores a valid cancellation loses. A carrier's record of a delivery to the address is evidence for the merchant; without a signature or a photo it is not proof. If nothing speaks against the customer, the customer wins.
letter is the decision as the company writes it to the customer: three to five plain sentences naming the merchant, the amount and the reason, without greeting or signature.`;
const Ruling = z.object({
  merchantAnswer: z.string().describe('one or two sentences, or empty when they do not respond'),
  winner: z.enum(['customer', 'merchant']),
  letter: z.string()
});

const CLAIMS = `You handle reports about money a customer sent to a person by Zelle or by wire. This is not a purchase and not a card: there is no merchant, no temporary credit and no protection for what was agreed.
First the bank of the recipient asks the recipient. recipientAnswer and givesBack are the recipient's own decision, as the person they are and by what really happened between them: honest people send a mistake back, people who earned the money keep it, somebody who cheated has usually emptied the account or does not answer.
bankPays is true only in two cases: somebody else than the customer sent the money without permission, or the recipient posed as the bank, a government office or a known company's service desk. A payment the customer sent themselves is otherwise final, also when they were cheated about what they get for it.
letter is what the bank writes to the customer: three to five plain sentences with the name, the amount, what the recipient's bank said and why the money comes back or not, without greeting or signature.`;
const Claim = z.object({
  recipientAnswer: z.string().describe('one or two sentences to the bank, or empty when they do not respond'),
  givesBack: z.boolean(),
  bankPays: z.boolean(),
  letter: z.string()
});

async function decideTransfer(dispute: Dispute, txn: Txn, payment: Payment, at: Ms): Promise<void> {
  const actor = getActor(payment.actorId ?? '');
  const claim = await brain.json({
    task: 'bank.claim',
    lane: 'react',
    system: CLAIMS,
    schema: Claim,
    prompt: `${worldBrief({ news: 0 })}
<payment>
${usd(dispute.amountCents)} by ${payment.kind === 'zelle' ? 'Zelle' : 'wire'} to ${payment.payee}${payment.detail ? ` (${payment.detail})` : ''} on ${longDate(txn.at)}${txn.memo ? `, "${txn.memo}"` : ''}, sent from the phone of the account holder with their code. Status: ${payment.status}.
</payment>
<claim>
Reason chosen: ${dispute.reason}
In the customer's words: ${dispute.text || 'nothing added'}
</claim>
<recipient>
${actor ? actorCard(actor) : `${payment.payee}. Nothing else is known.`}
</recipient>
<what_happened>
${recall({ actorId: actor?.id, about: `${payment.payee} ${txn.memo ?? ''}`, limit: 10, everything: true }).join('\n') || 'Nothing else is known.'}
</what_happened>
The bank of the customer is Chase.`
  });
  const back = claim.givesBack && payment.status !== 'returned';
  settle(dispute.id, back || claim.bankPays ? 'won' : 'lost', claim.letter, claim.recipientAnswer, at, back);
  if (!actor) return;
  if (back) returned(actor.id, dispute.amountCents);
  noteAbout(
    actor.id,
    `Your bank asked you about ${usd(dispute.amountCents)} from ${playerName()}, who reported it: ${dispute.reason}. You ${back ? 'gave it back' : claim.recipientAnswer ? `kept it and said: ${claim.recipientAnswer}` : 'did not answer'}.`,
    back ? -2 : -8,
    3
  );
}

/** What the merchant and the customer wrote to each other: orders, shipping notices, complaints. */
function letters(txn: Txn): string {
  const domain = merchantDomain(txn);
  const order = txn.memo?.match(/[\w-]*\d{4,}[\w-]*/)?.[0];
  return mail
    .get()
    .items.filter(
      (m) =>
        m.at > txn.at - DAY &&
        ((domain && [m.from, ...m.to].some(({ email }) => email.endsWith(domain))) ||
          (order && m.text.includes(order)))
    )
    .slice(0, 8)
    .reverse()
    .map(
      (m) =>
        `${longDate(m.at)}, from ${m.from.email}: ${m.subject}. ${m.text.replace(/\s+/g, ' ').slice(0, 260)}`
    )
    .join('\n');
}

onTask('bank.dispute', async ({ disputeId }, { at }) => {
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
      `${dispute.merchant} already refunded ${usd(dispute.amountCents)}. We closed your dispute because nothing is owed.`,
      undefined,
      at
    );
  if (!brainAvailable('react')) return { retryIn: 6 * HOUR };
  const payment = transferBehind(txn);
  if (payment)
    try {
      return await decideTransfer(dispute, txn, payment, at);
    } catch (error) {
      if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
      throw error;
    }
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
<mail_between_them>
${letters(txn) || 'None.'}
</mail_between_them>
<what_happened>
${recall({ about: `${txn.merchant} ${txn.memo ?? ''}`, limit: 8, everything: true }).join('\n') || 'Nothing else is known.'}
</what_happened>
The company deciding is ${dispute.rail === 'chase' ? 'Chase' : 'PayPal'}.`
    });
    settle(
      disputeId,
      ruling.winner === 'customer' ? 'won' : 'lost',
      ruling.letter,
      ruling.merchantAnswer,
      at
    );
  } catch (error) {
    if (error instanceof BrainError) return { retryIn: 30 * MINUTE };
    throw error;
  }
});
