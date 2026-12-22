import { placeLines } from '../../engine/address';
import { useState } from 'react';
import { usd } from '@/world/money';
import { invoiceSubtotal, invoiceTotal, invoiceUrl } from '../../engine/api-objects';
import {
  createInvoice,
  deleteDraft,
  finalizeInvoice,
  markUncollectible,
  payInvoice,
  voidInvoice
} from '../../engine/invoices';
import { deliverInvoice } from '../../engine/recipients';
import { flows, getMerchant } from '../../engine/state';
import { makePdf } from '../../registry/pdf';
import { Button } from '../kit/controls';
import { day } from '../kit/format';
import { Banner, Modal } from '../kit/layout';
import { MethodPicker, testChoice } from '../pay/method-picker';
import { save } from './export';
import type { MenuEntry } from '@/ui/menu';
import type { Invoice } from '../../engine/types';
import type { Chosen } from '../pay/method-picker';

/** The PDF that Stripe attaches to an invoice. */
export function downloadInvoice(invoice: Invoice, receipt = false): void {
  const customer = flows.get().customers[invoice.customerId];
  const merchant = getMerchant();
  const address = merchant?.activation.address;
  const total = usd(invoiceTotal(invoice));
  const bytes = makePdf([
    { text: receipt ? 'Receipt' : 'Invoice', size: 22, bold: true },
    { text: `Invoice number  ${invoice.number}`, gap: 12 },
    { text: `Date of issue  ${day(invoice.finalizedAt ?? invoice.createdAt, true)}` },
    ...(invoice.dueAt ? [{ text: `Date due  ${day(invoice.dueAt, true)}` }] : []),
    ...(invoice.paidAt ? [{ text: `Date paid  ${day(invoice.paidAt, true)}` }] : []),
    { text: merchant?.name ?? '', bold: true, gap: 18 },
    ...(address ? [{ text: address.line1 }, ...placeLines(address).map((text) => ({ text }))] : []),
    { text: merchant?.supportEmail ?? '' },
    { text: 'Bill to', bold: true, gap: 14 },
    { text: customer?.name ?? '' },
    { text: customer?.email ?? '' },
    {
      text:
        invoice.status === 'paid'
          ? `${total} paid on ${day(invoice.paidAt!, true)}`
          : `${total} USD due ${invoice.dueAt ? day(invoice.dueAt, true) : 'on receipt'}`,
      size: 16,
      bold: true,
      gap: 22
    },
    { rule: true, gap: 10 },
    ...invoice.lines.flatMap((l) => [
      { text: l.description, bold: true, gap: 6 },
      { text: `${l.quantity} x ${usd(l.unitCents)} = ${usd(Math.round(l.quantity * l.unitCents))}` }
    ]),
    { rule: true, gap: 10 },
    { text: `Subtotal  ${usd(invoiceSubtotal(invoice))}`, align: 'right' },
    ...(invoice.discountCents
      ? [{ text: `Discount  -${usd(invoice.discountCents)}`, align: 'right' as const }]
      : []),
    { text: `Total  ${total}`, align: 'right' },
    { text: `Amount due  ${invoice.status === 'paid' ? usd(0) : total} USD`, align: 'right', bold: true },
    ...(invoice.memo ? [{ text: invoice.memo, gap: 20 }] : [])
  ]);
  save(
    `${receipt ? 'Receipt' : 'Invoice'}-${invoice.number}.pdf`,
    new Blob([bytes as BlobPart], { type: 'application/pdf' })
  );
}

export function duplicateInvoice(invoice: Invoice): Invoice {
  return createInvoice(invoice.live, {
    customerId: invoice.customerId,
    lines: invoice.lines.map(({ description, quantity, unitCents, priceId }) => ({
      description,
      quantity,
      unitCents,
      priceId
    })),
    discountCents: invoice.discountCents,
    memo: invoice.memo,
    dueDays: 30
  });
}

export function ChargeInvoice({
  invoice,
  onClose
}: {
  invoice: Invoice;
  onClose: () => void;
}): React.JSX.Element {
  const [chosen, setChosen] = useState<Chosen | null>(invoice.live ? null : testChoice('pm_card_visa'));
  const [error, setError] = useState('');
  return (
    <Modal
      open
      onClose={onClose}
      title='Charge customer'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!chosen}
            onClick={() => {
              const done = payInvoice(invoice.id, chosen!);
              if (done?.payment?.status === 'succeeded') onClose();
              else setError(done?.payment?.failure?.message ?? 'The card was declined.');
            }}
          >
            Charge {usd(invoiceTotal(invoice))}
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone='red' title='The payment didn’t go through'>
          {error}
        </Banner>
      )}
      <MethodPicker
        live={invoice.live}
        customerId={invoice.customerId}
        onChange={(c) => (setChosen(c), setError(''))}
      />
    </Modal>
  );
}

export const invoiceMenu = (invoice: Invoice, go: (to: string) => void, charge: () => void): MenuEntry[] => {
  const draft = invoice.status === 'draft';
  const open = invoice.status === 'open';
  return [
    draft && { label: 'Edit invoice', onSelect: () => go(`/invoices/edit?id=${invoice.id}`) },
    draft && {
      label: 'Finalize and send',
      onSelect: () => {
        finalizeInvoice(invoice.id);
        deliverInvoice(invoice.id);
      }
    },
    open && { label: 'Send invoice', onSelect: () => deliverInvoice(invoice.id) },
    (open || invoice.status === 'uncollectible') && { label: 'Charge customer', onSelect: charge },
    !draft && { label: 'Open payment page', onSelect: () => go(invoiceUrl(invoice)) },
    !draft && { label: 'Download PDF', onSelect: () => downloadInvoice(invoice) },
    { label: 'Duplicate invoice', onSelect: () => go(`/invoices/edit?id=${duplicateInvoice(invoice).id}`) },
    'divider',
    open && { label: 'Void invoice', danger: true, onSelect: () => voidInvoice(invoice.id) },
    open && { label: 'Mark as uncollectible', onSelect: () => markUncollectible(invoice.id) },
    draft && { label: 'Delete draft', danger: true, onSelect: () => deleteDraft(invoice.id) },
    { label: 'View customer', onSelect: () => go(`/customers/${invoice.customerId}`) }
  ];
};
