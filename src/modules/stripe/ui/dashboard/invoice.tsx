import { useState } from 'react';
import { usd } from '@/world/money';
import { invoiceSubtotal, invoiceTotal, invoiceUrl } from '../../engine/api-objects';
import { finalizeInvoice } from '../../engine/invoices';
import { deliverInvoice } from '../../engine/recipients';
import { dev, flows } from '../../engine/state';
import { Button } from '../kit/controls';
import { day, dayTime, InvoiceBadge } from '../kit/format';
import { CopyId, Details, Empty, MoreMenu, PageHead, Panel } from '../kit/layout';
import { A, useNav } from '../kit/nav';
import { ChargeInvoice, downloadInvoice, invoiceMenu } from './invoice-actions';

const STORY: Record<string, string> = {
  'invoice.created': 'A draft of this invoice was created',
  'invoice.finalized': 'Invoice was finalized',
  'invoice.sent': 'Invoice was sent',
  'invoice.paid': 'Invoice was paid',
  'invoice.payment_failed': 'A payment for this invoice failed',
  'invoice.voided': 'Invoice was voided'
};

export default function InvoicePage({ id }: { id: string }): React.JSX.Element {
  const { go } = useNav();
  const { invoices, customers } = flows.use((s) => ({ invoices: s.invoices, customers: s.customers }));
  const { events } = dev.use((s) => ({ events: s.events }));
  const [charging, setCharging] = useState(false);
  const invoice = invoices[id];
  const crumb = { label: 'Invoices', to: '/invoices' };
  if (!invoice)
    return (
      <>
        <PageHead title='Invoice' crumb={crumb} />
        <Empty title='We couldn’t find that invoice'>
          It may have been deleted, or belong to the other mode.
        </Empty>
      </>
    );
  const customer = customers[invoice.customerId];
  const total = invoiceTotal(invoice);
  const history = events.filter((e) => STORY[e.type] && e.object.includes(id));
  return (
    <>
      <PageHead
        crumb={crumb}
        title={
          <span className='tabular-nums'>
            {usd(total)} <span className='font-normal text-[#6a7383]'>USD</span>
          </span>
        }
        badge={<InvoiceBadge invoice={invoice} />}
        meta={
          <p className='mt-0.5 text-[14px] text-[#596171]'>
            Billed to{' '}
            {customer ? (
              <A to={`/customers/${customer.id}`}>{customer.name || customer.email}</A>
            ) : (
              'a deleted customer'
            )}{' '}
            · #{invoice.number}
          </p>
        }
        actions={
          <>
            {invoice.status === 'draft' && (
              <>
                <Button onClick={() => go(`/invoices/edit?id=${id}`)}>Edit invoice</Button>
                <Button
                  kind='primary'
                  onClick={() => {
                    finalizeInvoice(id);
                    deliverInvoice(id);
                  }}
                >
                  Send invoice
                </Button>
              </>
            )}
            {invoice.status === 'open' && <Button onClick={() => setCharging(true)}>Charge customer</Button>}
            <MoreMenu items={invoiceMenu(invoice, go, () => setCharging(true))} />
          </>
        }
      />
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          {history.length > 0 && (
            <Panel title='Recent activity'>
              <ol className='py-3'>
                {history.slice(0, 8).map((e, i) => (
                  <li key={e.id} className='relative flex gap-3 pb-4 text-[14px] last:pb-0'>
                    {i < Math.min(history.length, 8) - 1 && (
                      <span className='absolute top-4 bottom-0 left-[4.5px] w-px bg-[#d8dee4]' />
                    )}
                    <span className='mt-1.5 size-2.5 shrink-0 rounded-full border-2 border-[#818da0] bg-white' />
                    <span>
                      {STORY[e.type]}
                      <span className='block text-[13px] text-[#6a7383]'>{dayTime(e.at)}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </Panel>
          )}
          <Panel
            title='Summary'
            actions={
              invoice.status !== 'draft' && (
                <Button onClick={() => downloadInvoice(invoice)}>Download PDF</Button>
              )
            }
          >
            <Details
              rows={[
                ['Billed to', customer?.email ?? '—'],
                ['Invoice number', invoice.number],
                ['Currency', 'USD - US Dollar'],
                invoice.dueAt && ['Due', day(invoice.dueAt, true)],
                [
                  'Billing method',
                  invoice.autoCharge ? 'Automatically charge a payment method on file' : 'Send invoice'
                ],
                invoice.memo && ['Memo', invoice.memo]
              ]}
            />
          </Panel>
          <table className='mb-8 w-full text-[14px]'>
            <thead>
              <tr className='border-b border-[#d8dee4] text-left text-[12px]'>
                <th className='py-2 font-semibold'>Description</th>
                <th className='py-2 text-right font-semibold'>Qty</th>
                <th className='py-2 text-right font-semibold'>Unit price</th>
                <th className='py-2 text-right font-semibold'>Amount</th>
              </tr>
            </thead>
            <tbody className='tabular-nums'>
              {invoice.lines.map((l) => (
                <tr key={l.id} className='border-b border-[#ebeef1]'>
                  <td className='py-2'>{l.description}</td>
                  <td className='py-2 text-right'>{l.quantity}</td>
                  <td className='py-2 text-right'>{usd(l.unitCents)}</td>
                  <td className='py-2 text-right'>{usd(Math.round(l.unitCents * l.quantity))}</td>
                </tr>
              ))}
              {[
                ['Subtotal', invoiceSubtotal(invoice)],
                ...(invoice.discountCents ? [['Discount', -invoice.discountCents] as const] : []),
                ['Total', total],
                ['Amount paid', invoice.status === 'paid' ? total : 0],
                ['Amount remaining', invoice.status === 'open' || invoice.status === 'draft' ? total : 0]
              ].map(([label, cents]) => (
                <tr key={label} className='last:font-bold'>
                  <td colSpan={3} className='py-1 pr-8 text-right text-[#596171]'>
                    {label}
                  </td>
                  <td className='py-1 text-right'>{usd(Number(cents))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Panel title='Details'>
          <Details
            stacked
            rows={[
              ['ID', <CopyId key='i' id={id} />],
              ['Created', dayTime(invoice.createdAt)],
              invoice.finalizedAt && ['Finalized', dayTime(invoice.finalizedAt)],
              invoice.paidAt && ['Paid', dayTime(invoice.paidAt)],
              invoice.paymentId && [
                'Payment',
                <A key='p' to={`/payments/${invoice.paymentId}`}>
                  {invoice.paymentId}
                </A>
              ],
              invoice.subscriptionId && [
                'Subscription',
                <A key='s' to={`/subscriptions/${invoice.subscriptionId}`}>
                  {invoice.subscriptionId}
                </A>
              ],
              invoice.status !== 'draft' && ['Payment page', <CopyId key='u' id={invoiceUrl(invoice)} />]
            ]}
          />
        </Panel>
      </div>
      {charging && <ChargeInvoice invoice={invoice} onClose={() => setCharging(false)} />}
    </>
  );
}
