import { clock, DAY } from '@/kernel/clock';
import { deliverEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { apiInvoice, invoiceTotal, invoiceUrl } from './api-objects';
import { emitEvent } from './events';
import { slugId, stripeId } from './ids';
import { takePayment } from './payments';
import { flows, getMerchant } from './state';
import type { Cents, Id, Ms } from '@/contracts/common';
import type { PaySource } from '@/contracts/money';
import type { CardFacts, Invoice, InvoiceLine, Payment, TestOutcome } from './types';

export interface InvoiceInput {
  customerId: Id;
  lines: Omit<InvoiceLine, 'id'>[];
  discountCents?: Cents;
  memo?: string;
  dueDays?: number;
  subscriptionId?: Id;
  autoCharge?: boolean;
  metadata?: Record<string, string>;
  at?: Ms;
}

export const makeLine = (line: Omit<InvoiceLine, 'id'>): InvoiceLine => ({ ...line, id: stripeId('il_1') });

/** Numbers count per customer: 'A1B2C3D4-0001'. */
const numberFor = (customerId: Id): string =>
  `${customerId.slice(-8).toUpperCase()}-${String(
    Object.values(flows.get().invoices).filter((i) => i.customerId === customerId).length + 1
  ).padStart(4, '0')}`;

export function createInvoice(live: boolean, input: InvoiceInput): Invoice {
  const at = input.at ?? clock.now();
  const invoice: Invoice = {
    id: stripeId('in_1'),
    live,
    number: numberFor(input.customerId),
    customerId: input.customerId,
    status: 'draft',
    lines: input.lines.map(makeLine),
    discountCents: input.discountCents ?? 0,
    createdAt: at,
    dueAt: input.autoCharge ? undefined : at + (input.dueDays ?? 30) * DAY,
    memo: input.memo,
    subscriptionId: input.subscriptionId,
    autoCharge: input.autoCharge ?? false,
    slug: `${live ? 'live' : 'test'}_${slugId()}`,
    metadata: input.metadata ?? {}
  };
  flows.set((s) => void (s.invoices[invoice.id] = invoice));
  emitEvent(live, 'invoice.created', apiInvoice(invoice), at);
  return invoice;
}

export const getInvoice = (id: Id): Invoice | undefined => flows.get().invoices[id];
function change(id: Id, patch: Partial<Invoice>): Invoice {
  flows.set((s) => void Object.assign(s.invoices[id], patch));
  return flows.get().invoices[id];
}

export function finalizeInvoice(id: Id, at: Ms = clock.now()): Invoice | undefined {
  const invoice = getInvoice(id);
  if (invoice?.status !== 'draft') return undefined;
  let done = change(id, { status: 'open', finalizedAt: at });
  emitEvent(done.live, 'invoice.finalized', apiInvoice(done), at);
  if (!invoiceTotal(done)) {
    done = change(id, { status: 'paid', paidAt: at });
    emitEvent(done.live, 'invoice.paid', apiInvoice(done), at);
  }
  return done;
}

export function payInvoice(
  id: Id,
  how: {
    methodId?: Id;
    card?: CardFacts;
    source?: PaySource;
    outcome?: TestOutcome;
    at?: Ms;
    ref?: string;
    risk?: number;
    description?: string;
    /** The payment intent that waits for this invoice. */
    existing?: Payment;
  }
): { invoice: Invoice; payment?: Payment } | undefined {
  const at = how.at ?? clock.now();
  if (getInvoice(id)?.status === 'draft') finalizeInvoice(id, at);
  const invoice = getInvoice(id);
  if (!invoice || (invoice.status !== 'open' && invoice.status !== 'uncollectible')) return undefined;
  const customer = flows.get().customers[invoice.customerId];
  const { description, existing, ...rest } = how;
  const payment = takePayment(
    {
      ...rest,
      live: invoice.live,
      amountCents: invoiceTotal(invoice),
      description:
        description ??
        (invoice.subscriptionId ? `Subscription update` : `Payment for Invoice ${invoice.number}`),
      name: customer?.name,
      email: customer?.email,
      customerId: invoice.customerId,
      invoiceId: id,
      product: invoice.subscriptionId ? 'billing' : 'invoicing',
      at
    },
    existing
  );
  const paid = payment.status === 'succeeded';
  const after = change(
    id,
    paid ? { status: 'paid', paidAt: at, paymentId: payment.id } : { paymentId: payment.id }
  );
  if (paid) {
    emitEvent(after.live, 'invoice.paid', apiInvoice(after), at);
    emitEvent(after.live, 'invoice.payment_succeeded', apiInvoice(after), at);
  } else emitEvent(after.live, 'invoice.payment_failed', apiInvoice(after), at);
  return { invoice: after, payment };
}

export function voidInvoice(id: Id): Invoice | undefined {
  const invoice = getInvoice(id);
  if (!invoice || !['open', 'uncollectible'].includes(invoice.status)) return undefined;
  const after = change(id, { status: 'void', voidedAt: clock.now() });
  emitEvent(after.live, 'invoice.voided', apiInvoice(after));
  return after;
}

export const markUncollectible = (id: Id): Invoice | undefined =>
  getInvoice(id)?.status === 'open' ? change(id, { status: 'uncollectible' }) : undefined;

export function deleteDraft(id: Id): boolean {
  if (getInvoice(id)?.status !== 'draft') return false;
  flows.set((s) => void delete s.invoices[id]);
  return true;
}

export const isOverdue = (invoice: Invoice, now: Ms = clock.now()): boolean =>
  invoice.status === 'open' && !!invoice.dueAt && invoice.dueAt < now;

/** Text of the mail a customer gets with an invoice. */
export function invoiceMail(invoice: Invoice): { subject: string; text: string } {
  const name = getMerchant()?.name ?? 'Merchant';
  const due = invoice.dueAt
    ? new Intl.DateTimeFormat('en-US', { dateStyle: 'long' }).format(invoice.dueAt)
    : 'on receipt';
  return {
    subject: `New invoice from ${name} #${invoice.number}`,
    text: [
      `${name} sent you an invoice for ${usd(invoiceTotal(invoice))}`,
      `Due ${due}`,
      '',
      ...invoice.lines.map(
        (l) => `${l.description}  x${l.quantity}  ${usd(Math.round(l.quantity * l.unitCents))}`
      ),
      ...(invoice.memo ? ['', invoice.memo] : []),
      '',
      `Pay this invoice: ${invoiceUrl(invoice)}`,
      '',
      `Questions? Contact ${name} at ${getMerchant()?.supportEmail ?? ''}`
    ].join('\n')
  };
}

/** Puts the mail into the player's own inbox when they invoice themselves. */
export function mailInvoiceToPlayer(invoice: Invoice): void {
  deliverEmail({
    from: { name: getMerchant()?.name ?? 'Stripe', email: 'invoice+statements@stripe.com' },
    ...invoiceMail(invoice),
    category: 'updates',
    brand: 'stripe'
  });
}
