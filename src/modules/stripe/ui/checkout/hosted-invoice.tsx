import { useState } from 'react';
import cn from 'clsx';
import { ArrowDownToLine, ChevronRight, CircleCheck, CreditCard, Landmark, X } from 'lucide-react';
import { usd } from '@/world/money';
import { invoiceSubtotal, invoiceTotal, invoiceUrl } from '../../engine/api-objects';
import { payInvoice } from '../../engine/invoices';
import { flows, paymentOf, useMerchant } from '../../engine/state';
import { AccountMark } from '../dashboard/account-mark';
import { downloadInvoice } from '../dashboard/invoice-actions';
import { CardLabel, day } from '../kit/format';
import { NavProvider, parsePath } from '../kit/nav';
import { PoweredBy } from './order-summary';
import { PaymentForm } from './payment-form';
import { isTheirs, TheirInvoice } from './theirs';
import type { SurfaceProps } from '@/contracts/module';
import type { Invoice } from '../../engine/types';

const CARD = 'rounded-xl bg-white shadow-[0_2px_5px_#3c425714,0_1px_1px_#0000000a]';

function Thumbnail({ invoice, name }: { invoice: Invoice; name: string }): React.JSX.Element {
  return (
    <button
      type='button'
      aria-label='Download invoice'
      onClick={() => downloadInvoice(invoice, invoice.status === 'paid')}
      className='group relative h-[104px] w-[80px] shrink-0 overflow-hidden rounded bg-white p-2 text-left shadow-[0_0_0_1px_#e3e8ee,0_4px_10px_#3c425726]'
    >
      <span className='block text-[6px] leading-2 font-bold'>
        {invoice.status === 'paid' ? 'Receipt' : 'Invoice'}
      </span>
      <span className='mt-1 block text-[4px] leading-[5px] text-black/50'>{name}</span>
      {[70, 45, 60, 90, 90, 90, 40].map((w, i) => (
        <span
          key={i}
          className={cn('mt-1 block h-0.5 rounded bg-black/10', i > 2 && 'bg-black/6')}
          style={{ width: `${w}%` }}
        />
      ))}
      <span className='absolute inset-0 m-auto grid size-8 place-items-center rounded-full bg-white/95 text-[#3c4257] shadow-[0_1px_4px_#0003] group-hover:scale-105'>
        <ArrowDownToLine size={15} />
      </span>
    </button>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }): React.JSX.Element => (
  <p className='flex gap-4 text-[14px] leading-6'>
    <span className='w-20 shrink-0 text-[#1a1a1a]/55'>{label}</span>
    <span className='min-w-0 flex-1 break-words'>{children}</span>
  </p>
);

function Lines({ invoice, onClose }: { invoice: Invoice; onClose: () => void }): React.JSX.Element {
  return (
    <div className='text-[14px] leading-5'>
      <p className='mb-4 flex items-center justify-between font-semibold'>
        Invoice details
        <button type='button' aria-label='Close details' onClick={onClose}>
          <X size={16} />
        </button>
      </p>
      {invoice.lines.map((l) => (
        <div key={l.id} className='mb-3 flex justify-between gap-4'>
          <span>
            {l.description}
            <span className='block text-[13px] text-[#1a1a1a]/55'>Qty {l.quantity}</span>
          </span>
          <span className='text-right tabular-nums'>
            {usd(Math.round(l.quantity * l.unitCents))}
            {l.quantity > 1 && (
              <span className='block text-[13px] text-[#1a1a1a]/55'>{usd(l.unitCents)} each</span>
            )}
          </span>
        </div>
      ))}
      <div className='mt-3 space-y-1.5 border-t border-black/8 pt-3 tabular-nums'>
        <p className='flex justify-between'>
          Subtotal <span>{usd(invoiceSubtotal(invoice))}</span>
        </p>
        {invoice.discountCents > 0 && (
          <p className='flex justify-between text-[#1a1a1a]/60'>
            Discount <span>-{usd(invoice.discountCents)}</span>
          </p>
        )}
        <p className='flex justify-between font-semibold'>
          {invoice.status === 'paid' ? 'Amount paid' : 'Amount due'} <span>{usd(invoiceTotal(invoice))}</span>
        </p>
      </div>
    </div>
  );
}

function Page({ slug }: { slug: string }): React.JSX.Element {
  const merchant = useMerchant();
  const { invoices, customers } = flows.use((s) => ({
    invoices: s.invoices,
    customers: s.customers,
    payments: s.payments
  }));
  const [details, setDetails] = useState(false);
  const [method, setMethod] = useState<'card' | 'bank'>('card');
  const invoice = Object.values(invoices).find((i) => invoiceUrl(i).endsWith(`/${slug}`));
  if (!merchant || !invoice || invoice.status === 'draft')
    return (
      <div className='light grid h-full place-items-center bg-[#f7f8fc] p-6 text-center font-sans text-[#1a1a1a]'>
        <div>
          <h1 className='text-[20px] font-semibold'>This invoice could not be found</h1>
          <p className='mt-2 mb-10 text-[14px] text-[#1a1a1a]/60'>
            Check the link in your email, or contact the sender.
          </p>
          <PoweredBy />
        </div>
      </div>
    );
  const customer = customers[invoice.customerId];
  const total = invoiceTotal(invoice);
  const paid = invoice.status === 'paid';
  const open = invoice.status === 'open' || invoice.status === 'uncollectible';
  const address = merchant.activation.address;
  const code = invoice.number.split('-')[0];
  return (
    <div className='light h-full overflow-y-auto bg-[#f2f3fa] font-sans text-[#1a1a1a]/90'>
      <div className='mx-auto flex min-h-full max-w-[487px] flex-col px-4 pt-8 pb-8'>
        <div className='mb-5 flex items-center justify-center gap-2 text-[16px] font-semibold'>
          <AccountMark merchant={merchant} size={30} round />
          {merchant.name}
          {!invoice.live && (
            <span className='rounded bg-[#ffde92] px-1 py-0.5 text-[11px] leading-3 font-bold text-[#bb5504]'>
              TEST MODE
            </span>
          )}
        </div>
        <section className={cn(CARD, 'p-6')}>
          {details ? (
            <Lines invoice={invoice} onClose={() => setDetails(false)} />
          ) : (
            <>
              <div className='mb-5 flex justify-between gap-4'>
                <div>
                  {paid && <CircleCheck size={28} className='mb-2 text-[#24b47e]' />}
                  {paid && <p className='text-[14px] font-medium text-[#1a1a1a]/60'>Invoice paid</p>}
                  <p
                    className={cn(
                      'text-[36px] leading-[44px] font-semibold tracking-[-0.01em] tabular-nums',
                      !open && !paid && 'line-through opacity-50'
                    )}
                  >
                    {usd(total)}
                  </p>
                  <p className='text-[14px] text-[#1a1a1a]/55'>
                    {paid
                      ? day(invoice.paidAt!, true)
                      : invoice.status === 'void'
                        ? 'This invoice was voided'
                        : invoice.dueAt
                          ? `Due ${day(invoice.dueAt, true)}`
                          : 'Due now'}
                  </p>
                </div>
                <Thumbnail invoice={invoice} name={merchant.name} />
              </div>
              <Row label='To'>{customer?.name || customer?.email || '—'}</Row>
              <Row label='From'>{merchant.name}</Row>
              {invoice.memo && <Row label='Memo'>{invoice.memo}</Row>}
              {paid && (
                <Row label='Payment'>
                  {paymentOf(invoice.paymentId)?.card ? (
                    <CardLabel card={paymentOf(invoice.paymentId)!.card} />
                  ) : (
                    'Card'
                  )}
                </Row>
              )}
              <button
                type='button'
                onClick={() => setDetails(true)}
                className='mt-4 flex items-center text-[14px] font-medium text-[#1a1a1a]/70 hover:text-[#1a1a1a]'
              >
                View invoice details <ChevronRight size={15} />
              </button>
            </>
          )}
        </section>
        {paid && (
          <div className='mt-4 grid grid-cols-2 gap-3'>
            {[false, true].map((receipt) => (
              <button
                key={String(receipt)}
                type='button'
                onClick={() => downloadInvoice(invoice, receipt)}
                className={cn(CARD, 'h-11 text-[14px] font-medium hover:bg-[#fafbfe]')}
              >
                Download {receipt ? 'receipt' : 'invoice'}
              </button>
            ))}
          </div>
        )}
        {open && (
          <section className={cn(CARD, 'mt-4 p-6')}>
            <h2 className='mb-3 text-[14px] font-medium text-[#1a1a1a]/70'>Select a payment method</h2>
            <div className='mb-5 grid grid-cols-2 gap-2.5'>
              {(
                [
                  ['card', 'Card', CreditCard],
                  ['bank', 'Bank transfer', Landmark]
                ] as const
              ).map(([id, label, Icon]) => (
                <button
                  key={id}
                  type='button'
                  aria-pressed={method === id}
                  onClick={() => setMethod(id)}
                  className={cn(
                    'h-[62px] rounded-md px-3 text-left text-[13px] font-medium',
                    method === id
                      ? 'text-[#0570de] shadow-[0_0_0_2px_#0570de]'
                      : 'text-[#1a1a1a]/70 shadow-[0_0_0_1px_#e0e0e0]'
                  )}
                >
                  <Icon size={16} className='mb-1.5' />
                  {label}
                </button>
              ))}
            </div>
            {method === 'card' ? (
              <PaymentForm
                hideEmail
                live={invoice.live}
                merchant={merchant.name}
                accent={merchant.branding.accent}
                totalCents={total}
                verb={`Pay ${usd(total)}`}
                email={customer?.email}
                onPay={async (payer) => {
                  if (invoice.live && (merchant.status !== 'active' || merchant.hold?.charges))
                    return 'This merchant cannot currently accept payments. Your card was not charged.';
                  const done = payInvoice(invoice.id, {
                    card: payer.card,
                    source: payer.source,
                    outcome: payer.outcome
                  });
                  return done?.payment?.status === 'succeeded'
                    ? null
                    : (done?.payment?.failure?.message ?? 'Your card was declined.');
                }}
              />
            ) : (
              <div className='text-[14px] leading-6'>
                <p className='mb-3 text-[#1a1a1a]/70'>
                  Send {usd(total)} from your bank with this reference, so {merchant.name} can match it. Bank
                  transfers take 1 to 3 business days.
                </p>
                <Row label='Pay to'>{merchant.activation.legalName ?? merchant.name}</Row>
                <Row label='Reference'>{code}</Row>
                {address && (
                  <Row label='Address'>
                    {address.line1}, {address.city}, {address.state} {address.zip}
                  </Row>
                )}
                <p className='mt-3 text-[13px] text-[#1a1a1a]/55'>
                  Ask {merchant.supportEmail} for the account details.
                </p>
              </div>
            )}
          </section>
        )}
        <p className='mt-6 mb-8 text-center text-[13px] text-[#1a1a1a]/55'>
          Questions? Contact {merchant.name} at <span className='font-medium'>{merchant.supportEmail}</span>
        </p>
        <div className='mt-auto flex justify-center'>
          <PoweredBy />
        </div>
      </div>
    </div>
  );
}

export default function HostedInvoice(props: SurfaceProps): React.JSX.Element {
  const slug = parsePath(props.path).parts.at(-1) ?? '';
  return (
    <NavProvider surface={props}>
      {isTheirs(slug) ? <TheirInvoice slug={slug} /> : <Page slug={slug} />}
    </NavProvider>
  );
}
