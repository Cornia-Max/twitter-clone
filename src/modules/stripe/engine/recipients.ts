import { clock, HOUR, MINUTE } from '@/kernel/clock';
import { chaos } from '@/kernel/rng';
import { onTask, schedule } from '@/kernel/scheduler';
import { BrainError, brainAvailable } from '@/brain';
import { actors, converse, noteAbout, rememberActor } from '@/world/actors';
import { deliverEmail, playerEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { persona } from '@/world/personas';
import { personaCard } from './cards';
import { emitEvent } from './events';
import { apiInvoice, invoiceTotal } from './api-objects';
import { invoiceMail, mailInvoiceToPlayer, payInvoice } from './invoices';
import { announceSale } from './payments';
import { flows, getMerchant } from './state';
import type { Actor } from '@/contracts/actors';
import type { Id } from '@/contracts/common';
import type { Customer } from './types';

declare module '@/kernel/scheduler' {
  interface TaskMap {
    'stripe.invoiceRead': { invoiceId: Id };
    'stripe.invoiceAnswer': { invoiceId: Id; actorId: Id; messages: string[]; pays: boolean };
  }
}

/** Who reads the mail sent to a customer: somebody the world knows, or a past buyer. */
function readerOf(customer: Customer): Actor | undefined {
  const email = customer.email.toLowerCase();
  const { byId } = actors.get();
  const known =
    (customer.actorId && byId[customer.actorId]) ||
    Object.values(byId).find((a) => a.handles.email?.toLowerCase() === email && a.simulatable);
  if (known) return known;
  const bought = flows.get().payments.find((p) => p.live && p.customerId === customer.id && p.ref);
  if (!bought) return undefined;
  const person = persona(`customer:${email}`);
  return rememberActor({ ...person, name: customer.name, handles: { ...person.handles, email } });
}

/** Sends an open invoice to its customer. A fictional or simulated person decides what to do about it. */
export function deliverInvoice(id: Id): void {
  const invoice = flows.get().invoices[id];
  const customer = invoice && flows.get().customers[invoice.customerId];
  if (!invoice || invoice.status !== 'open' || !customer) return;
  emitEvent(invoice.live, 'invoice.sent', apiInvoice(invoice));
  // In test mode Stripe sends nothing.
  if (!invoice.live) return;
  if (customer.email.toLowerCase() === playerEmail()?.email.toLowerCase())
    return mailInvoiceToPlayer(invoice);
  if (readerOf(customer))
    schedule(
      'stripe.invoiceRead',
      { invoiceId: id },
      { in: chaos.float(0.3, 20) * HOUR, key: `stripe.read:${id}` }
    );
}

export function startRecipients(): (() => void)[] {
  return [
    onTask('stripe.invoiceRead', async ({ invoiceId }) => {
      const invoice = flows.get().invoices[invoiceId];
      const customer = invoice && flows.get().customers[invoice.customerId];
      const reader = customer && readerOf(customer);
      if (invoice?.status !== 'open' || !reader) return;
      if (!brainAvailable('react')) return { retryIn: 6 * HOUR };
      flows.set((s) => void (s.customers[customer.id].actorId = reader.id));
      const mail = invoiceMail(invoice);
      try {
        const { messages, actions, delayMs } = await converse({
          actorId: reader.id,
          channel: 'email',
          transcript: [
            {
              from: 'player',
              name: getMerchant()?.name,
              text: `${mail.subject}\n\n${mail.text}`,
              at: clock.now()
            }
          ],
          situation: `An invoice from ${getMerchant()?.name} arrived. You pay what you ordered and owe. An invoice for something you never agreed to is ignored or questioned. Paying quietly without a reply is normal.`,
          abilities: [
            {
              id: 'pay_invoice',
              what: `pay this invoice of ${usd(invoiceTotal(invoice))} by card`,
              run: () => ''
            }
          ]
        });
        const pays = !!actions?.some(({ abilityId }) => abilityId === 'pay_invoice');
        if (pays || messages.length)
          schedule(
            'stripe.invoiceAnswer',
            { invoiceId, actorId: reader.id, messages, pays },
            { in: Math.min(delayMs, 20 * MINUTE) }
          );
      } catch (error) {
        if (error instanceof BrainError && error.problem === 'refused') return;
        return { retryIn: 4 * HOUR };
      }
    }),
    onTask('stripe.invoiceAnswer', ({ invoiceId, actorId, messages, pays }, task) => {
      const invoice = flows.get().invoices[invoiceId];
      const customer = invoice && flows.get().customers[invoice.customerId];
      if (!customer) return;
      if (messages.length)
        deliverEmail({
          from: { name: customer.name, email: customer.email },
          subject: `Re: ${invoiceMail(invoice).subject}`,
          text: messages.join('\n\n'),
          actorId,
          provenance: actors.get().byId[actorId]?.real ? 'simulated' : 'fictional',
          at: task.at
        });
      if (!pays || invoice.status !== 'open') return;
      const done = payInvoice(invoiceId, {
        card: personaCard(customer.email, customer.country, new Date(task.at).getFullYear()),
        at: task.at
      });
      if (done?.payment?.status !== 'succeeded') return;
      announceSale([done.payment]);
      noteAbout(
        actorId,
        `I paid invoice ${invoice.number} of ${usd(invoiceTotal(invoice))} to ${getMerchant()?.name}.`,
        1
      );
    })
  ];
}
