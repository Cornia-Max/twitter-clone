import { z } from 'zod';
import { brain, brainAvailable } from '@/brain';
import { bus } from '@/kernel/bus';
import { clock, DAY, HOUR } from '@/kernel/clock';
import { chaos, rng } from '@/kernel/rng';
import { onTask, pendingTasks, schedule } from '@/kernel/scheduler';
import { actorCard, getActor, noteAbout, rememberActor } from '@/world/actors';
import { deliverEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { persona } from '@/world/personas';
import { openDispute } from './disputes';
import { offerOf } from './offers';
import { flows, getMerchant, paymentOf, stripe } from './state';
import type { Id } from '@/contracts/common';
import type { Payment } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.unhappy': { paymentId: Id; seed: string };
    'stripe.patience': { paymentId: Id };
    'stripe.stolen': { paymentId: Id };
    'stripe.unasked': { paymentId: Id };
  }
}

/** What some customers do weeks after they paid: want their money back, or find out their card was stolen. */

const productOf = (payment: Payment): Id | undefined => {
  const { prices, products } = stripe.get();
  for (const part of payment.ref?.split(':') ?? []) if (prices[part]) return prices[part].productId;
  const session = Object.values(flows.get().sessions).find((s) => s.paymentId === payment.id);
  const price = session && prices[session.items[0]?.priceId];
  return price?.productId ?? Object.values(products).find((p) => payment.description.includes(p.name))?.id;
};

function consider(payments: Payment[]): void {
  const waiting = pendingTasks('stripe.unhappy').length;
  for (const payment of payments) {
    if (!payment.live || payment.status !== 'succeeded') continue;
    const r = rng(`after:${payment.id}`);
    const productId = productOf(payment);
    const offer = productId ? offerOf(productId) : undefined;
    const regret = 0.008 + 0.045 * (1 - (offer?.appeal ?? 0.4)) * (1 - (offer?.trust ?? 0.5));
    if (waiting < 6 && r.chance(regret))
      schedule(
        'stripe.unhappy',
        { paymentId: payment.id, seed: payment.email || payment.id },
        { at: payment.at + r.float(0.3, 9) * DAY }
      );
    // Stolen cards: about one payment in 1500, more often where Radar already frowned.
    else if (r.chance(payment.risk > 60 ? 0.02 : 0.0006))
      schedule('stripe.stolen', { paymentId: payment.id }, { at: payment.at + r.float(5, 45) * DAY });
  }
}

const mailSchema = z.object({
  subject: z.string(),
  body: z.string().describe('The whole mail, 1 to 6 sentences, signed or not as this person would')
});
const SYSTEM = `You write one email from a paying customer to a small business, asking for their money back. Stay in character: their register, spelling and patience. Give one concrete, plausible reason that fits the product and could really have happened to an ordinary customer; never claim facts about the product that the notes contradict. No greeting formulas they would not use.`;

export function startAftermath(): (() => void)[] {
  return [
    bus.on('stripe.batch', ({ payments }) => consider(payments)),
    onTask('stripe.stolen', ({ paymentId }, task) => {
      openDispute(
        paymentId,
        'fraudulent',
        'The cardholder states that they did not make or authorize this purchase and that the card was in their possession.',
        task.at
      );
    }),
    // Charging a saved card for something nobody ordered: most people notice it on their statement.
    bus.on('stripe.payment', (payment) => {
      if (!payment.live || payment.status !== 'succeeded' || payment.txnId) return;
      if (payment.invoiceId || payment.sessionId || payment.ref) return;
      const r = rng(`unasked:${payment.id}`);
      if (r.chance(0.8))
        schedule('stripe.unasked', { paymentId: payment.id }, { at: payment.at + r.float(1, 16) * DAY });
    }),
    onTask('stripe.unasked', ({ paymentId }, task) => {
      const payment = paymentOf(paymentId);
      if (!payment || payment.disputeId || payment.refundedCents >= payment.amountCents) return;
      openDispute(
        paymentId,
        'unrecognized',
        'The cardholder does not recognize this charge and states that they ordered nothing from the merchant on that day.',
        task.at
      );
    }),
    onTask('stripe.unhappy', async ({ paymentId, seed }) => {
      const payment = paymentOf(paymentId);
      const merchant = getMerchant();
      if (!payment || !merchant || payment.refundedCents || payment.disputeId) return;
      if (!brainAvailable('ambient'))
        return clock.now() - payment.at > 20 * DAY ? undefined : { retryIn: 8 * HOUR };
      const customer = payment.customerId ? flows.get().customers[payment.customerId] : undefined;
      const known = customer?.actorId ? getActor(customer.actorId) : undefined;
      const person = known ?? { ...persona(`customer:${seed}`), name: payment.name };
      const actor =
        known ?? rememberActor({ ...person, handles: { ...person.handles, email: payment.email } });
      if (customer) flows.set((s) => void (s.customers[customer.id].actorId = actor.id));
      const product = stripe.get().products[productOf(payment) ?? ''];
      try {
        const { subject, body } = await brain.json({
          task: 'stripe.refundRequest',
          lane: 'ambient',
          system: SYSTEM,
          schema: mailSchema,
          prompt: [
            actorCard(actor),
            `Paid ${usd(payment.amountCents)} to ${merchant.name} on ${new Date(payment.at).toDateString()} for: ${product?.name ?? payment.description}.`,
            `What is known about the product: ${product?.description || 'nothing beyond the name'}.`
          ].join('\n')
        });
        const sent = deliverEmail({
          from: { name: payment.name || actor.name, email: payment.email },
          subject: subject.trim().slice(0, 140),
          text: body.trim().slice(0, 2500),
          actorId: actor.id,
          provenance: 'fictional'
        });
        noteAbout(
          actor.id,
          `I paid ${usd(payment.amountCents)} for ${product?.name ?? payment.description} by ${merchant.name} and asked for a refund: ${body.slice(0, 240)}`,
          -8
        );
        if (sent) schedule('stripe.patience', { paymentId }, { in: chaos.float(4, 9) * DAY });
      } catch {
        return { retryIn: 12 * HOUR };
      }
    }),
    /** Nobody gave the money back. People with a temper go to their bank. */
    onTask('stripe.patience', ({ paymentId }, task) => {
      const payment = paymentOf(paymentId);
      const actorId = payment?.customerId && flows.get().customers[payment.customerId]?.actorId;
      const actor = actorId ? getActor(actorId) : undefined;
      if (!payment || !actor || payment.refundedCents || payment.disputeId) return;
      const angry = actor.traits.temper * 0.7 + Math.max(0, -actor.relation.sentiment) / 90;
      if (!rng(`patience:${paymentId}`).chance(Math.min(0.85, angry))) return;
      openDispute(
        paymentId,
        'product_unacceptable',
        actor.relation.notes.at(-1)?.text ??
          'The product was not as described and the merchant did not refund me.',
        task.at
      );
    }),
    bus.on('stripe.refund', ({ payment, refund }) => {
      const actorId = payment.customerId && flows.get().customers[payment.customerId]?.actorId;
      if (actorId) noteAbout(actorId, `${getMerchant()?.name} refunded me ${usd(refund.amountCents)}.`, 14);
    })
  ];
}
