import { useState } from 'react';
import { CircleCheck, CircleX, Clock, RotateCcw, ShieldAlert, Undo2 } from 'lucide-react';
import { usd } from '@/world/money';
import { cancelPayment, capturePayment, refundable, refundsOf, sendReceipt } from '../../engine/payments';
import { dev, flows, paymentOf } from '../../engine/state';
import { BRAND_NAMES } from '../../engine/cards';
import { descriptor } from '../../engine/api-objects';
import { toast } from '@/os/api';
import { Badge, Button } from '../kit/controls';
import { CardLabel, dayTime, DisputeBadge, PaymentBadge, time } from '../kit/format';
import { CopyId, Details, Empty, MoreMenu, PageHead, Panel, Banner } from '../kit/layout';
import { A, useNav } from '../kit/nav';
import { useDashboard } from './live';
import { RefundDialog } from './refund';
import type { ReactNode } from 'react';

function Step({
  icon,
  title,
  at,
  children
}: {
  icon: ReactNode;
  title: ReactNode;
  at: number;
  children?: ReactNode;
}): React.JSX.Element {
  return (
    <li className='relative flex gap-3 pb-5 last:pb-0 [&:not(:last-child)]:before:absolute [&:not(:last-child)]:before:top-5 [&:not(:last-child)]:before:bottom-0 [&:not(:last-child)]:before:left-[7px] [&:not(:last-child)]:before:w-px [&:not(:last-child)]:before:bg-[#d8dee4]'>
      <span className='mt-0.5 shrink-0'>{icon}</span>
      <span className='min-w-0 text-[14px] leading-5'>
        <span className='block font-medium'>{title}</span>
        {children && <span className='block text-[#596171]'>{children}</span>}
        <span className='block text-[13px] text-[#6a7383]'>{dayTime(at)}</span>
      </span>
    </li>
  );
}

export default function PaymentPage({ id }: { id: string }): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const [refunding, setRefunding] = useState(false);
  const { payment, disputes, customers } = flows.use((s) => ({
    payment: s.payments.find((p) => p.id === id || p.chargeId === id),
    disputes: s.disputes,
    customers: s.customers
  }));
  const { events } = dev.use((s) => ({ events: s.events }));
  if (!payment)
    return (
      <>
        <PageHead title='Payment' crumb={{ label: 'Transactions', to: '/payments' }} />
        <Empty title='We couldn’t find that payment'>
          It may belong to {live ? 'test' : 'live'} mode, or be too old.
        </Empty>
      </>
    );
  const refunds = refundsOf(payment.id);
  const dispute = disputes.find((d) => d.id === payment.disputeId);
  const customer = payment.customerId ? customers[payment.customerId] : undefined;
  const risk = payment.risk >= 75 ? 'Highest' : payment.risk >= 65 ? 'Elevated' : 'Normal';
  const net = payment.amountCents - payment.feeCents - payment.refundedCents;
  const related = events
    .filter(
      (e) =>
        e.live === payment.live &&
        (e.object.includes(payment.id) || (payment.chargeId && e.object.includes(payment.chargeId)))
    )
    .slice(0, 8);
  const abroad = !!payment.card && payment.card.country !== 'US';
  const rate = `${payment.inPerson ? '2.7%' : '2.9%'}${abroad ? ' + 1.5%' : ''} + ${payment.inPerson ? '$0.05' : '$0.30'}`;
  return (
    <>
      <PageHead
        crumb={{ label: 'Transactions', to: '/payments' }}
        title={
          <span className='tabular-nums'>
            {usd(payment.amountCents)} <span className='font-normal text-[#818da0]'>USD</span>
          </span>
        }
        badge={<PaymentBadge payment={payment} />}
        actions={
          <>
            {payment.status === 'requires_capture' && (
              <>
                <Button kind='primary' onClick={() => capturePayment(payment.id)}>
                  Capture
                </Button>
                <Button onClick={() => cancelPayment(payment.id)}>Cancel</Button>
              </>
            )}
            <Button
              icon={<Undo2 size={14} />}
              disabled={!refundable(payment)}
              onClick={() => setRefunding(true)}
            >
              Refund
            </Button>
            <MoreMenu
              items={[
                {
                  label: 'Send receipt',
                  disabled: payment.status !== 'succeeded' || !payment.email,
                  onSelect: () => {
                    sendReceipt(payment);
                    toast(`Receipt sent to ${payment.email}`);
                  }
                },
                customer && { label: 'View customer', onSelect: () => go(`/customers/${customer.id}`) },
                { label: 'View events', onSelect: () => go(`/payments/${payment.id}?workbench=events`) }
              ]}
            />
          </>
        }
        meta={
          <p className='mt-1 text-[14px] text-[#596171]'>
            {payment.status === 'succeeded' ? 'Charged' : 'Attempted'}{' '}
            {payment.email ? `to ${payment.email}` : payment.inPerson ? 'in person' : 'to a guest'}
          </p>
        }
      />
      {dispute && (
        <Banner
          tone={dispute.status === 'needs_response' ? 'red' : 'blue'}
          title='The cardholder disputed this payment'
          action={<A to={`/disputes/${dispute.id}`}>View dispute</A>}
        >
          {dispute.claim}
        </Banner>
      )}
      {payment.failure && (
        <Banner
          tone='red'
          title={payment.status === 'blocked' ? 'Stripe blocked this payment' : 'The payment failed'}
        >
          {payment.failure.message}{' '}
          {payment.status === 'blocked'
            ? 'The bank was not asked to charge the card.'
            : 'Ask the customer to contact their bank or to use another card.'}
        </Banner>
      )}
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel title='Recent activity'>
            <ol className='pt-4'>
              {dispute?.decidedAt && (
                <Step
                  at={dispute.decidedAt}
                  title={dispute.status === 'won' ? 'Dispute won' : 'Dispute lost'}
                  icon={
                    dispute.status === 'won' ? (
                      <CircleCheck size={15} className='text-[#217005]' />
                    ) : (
                      <CircleX size={15} className='text-[#c0123c]' />
                    )
                  }
                />
              )}
              {dispute && (
                <Step
                  at={dispute.openedAt}
                  title='Payment disputed'
                  icon={<ShieldAlert size={15} className='text-[#c0123c]' />}
                />
              )}
              {refunds.map((r) => (
                <Step
                  key={r.id}
                  at={r.at}
                  title={`${usd(r.amountCents)} was refunded`}
                  icon={<RotateCcw size={15} className='text-[#6a7383]' />}
                >
                  {r.reason &&
                    {
                      duplicate: 'Duplicate',
                      fraudulent: 'Fraudulent',
                      requested_by_customer: 'Requested by customer'
                    }[r.reason]}
                </Step>
              ))}
              {payment.status === 'succeeded' && (
                <Step
                  at={payment.at}
                  title='Payment succeeded'
                  icon={<CircleCheck size={15} className='text-[#217005]' />}
                />
              )}
              {payment.status === 'requires_capture' && (
                <Step
                  at={payment.at}
                  title='Payment authorized. Capture it within 7 days.'
                  icon={<Clock size={15} className='text-[#0055bc]' />}
                />
              )}
              {(payment.status === 'failed' || payment.status === 'blocked') && (
                <Step
                  at={payment.at}
                  title={payment.status === 'blocked' ? 'Payment blocked by Radar' : 'Payment failed'}
                  icon={<CircleX size={15} className='text-[#c0123c]' />}
                >
                  {payment.failure?.decline ?? payment.failure?.code}
                </Step>
              )}
              <Step
                at={payment.at}
                title='Payment started'
                icon={<Clock size={15} className='text-[#6a7383]' />}
              />
            </ol>
          </Panel>
          <Panel title='Payment breakdown'>
            <Details
              rows={[
                [
                  'Payment amount',
                  <span key='a' className='tabular-nums'>
                    {usd(payment.amountCents)} USD
                  </span>
                ],
                [
                  'Stripe processing fees',
                  <span key='f' className='tabular-nums'>
                    {payment.feeCents ? `- ${usd(payment.feeCents)} USD` : usd(0)}
                    {payment.feeCents > 0 && <span className='ml-2 text-[13px] text-[#6a7383]'>{rate}</span>}
                  </span>
                ],
                payment.refundedCents > 0 && [
                  'Refunded',
                  <span key='r' className='tabular-nums'>
                    - {usd(payment.refundedCents)} USD
                  </span>
                ],
                [
                  'Net amount',
                  <span key='n' className='font-semibold tabular-nums'>
                    {payment.status === 'succeeded' ? usd(net) : usd(0)} USD
                  </span>
                ]
              ]}
            />
          </Panel>
          <Panel title='Payment method'>
            {payment.card ? (
              <div className='grid gap-x-8 @2xl/page:grid-cols-2'>
                <Details
                  rows={[
                    ['Number', <CardLabel key='c' card={payment.card} />],
                    [
                      'Expires',
                      `${String(payment.card.expMonth).padStart(2, '0')} / ${payment.card.expYear}`
                    ],
                    ['Type', `${BRAND_NAMES[payment.card.brand]} ${payment.card.funding} card`]
                  ]}
                />
                <Details
                  rows={[
                    ['Owner', payment.name || '—'],
                    ['Owner email', payment.email || '—'],
                    ['Origin', new Intl.DisplayNames(['en'], { type: 'region' }).of(payment.card.country)],
                    [
                      'CVC check',
                      payment.failure?.code === 'incorrect_cvc' ? (
                        <Badge key='x' tone='red'>
                          Failed
                        </Badge>
                      ) : (
                        <Badge key='x' tone='green'>
                          Passed
                        </Badge>
                      )
                    ]
                  ]}
                />
              </div>
            ) : (
              <p className='py-3 text-[14px] text-[#6a7383]'>No payment method was provided.</p>
            )}
          </Panel>
          <Panel title='Events'>
            {related.length ? (
              <ul className='py-1'>
                {related.map((e) => (
                  <li
                    key={e.id}
                    className='flex items-center justify-between gap-3 border-b border-[#ebeef1] py-2 text-[14px] last:border-0'
                  >
                    <A
                      to={`/payments/${payment.id}?workbench=events&id=${e.id}`}
                      className='truncate font-mono text-[12px] text-[#533afd]'
                    >
                      {e.type}
                    </A>
                    <span className='shrink-0 text-[13px] text-[#6a7383]'>{time(e.at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className='py-3 text-[14px] text-[#6a7383]'>No recent events.</p>
            )}
          </Panel>
        </div>
        <aside className='min-w-0'>
          <Panel title='Details'>
            <Details
              stacked
              rows={[
                ['Payment ID', <CopyId key='i' id={payment.id} />],
                [
                  'Customer',
                  customer ? (
                    <A key='c' to={`/customers/${customer.id}`}>
                      {customer.name || customer.email}
                    </A>
                  ) : (
                    'Guest'
                  )
                ],
                ['Description', payment.description || '—'],
                [
                  'Statement descriptor',
                  <span key='d' className='font-mono text-[12px]'>
                    {descriptor()}
                  </span>
                ],
                payment.invoiceId && [
                  'Invoice',
                  <A key='v' to={`/invoices/${payment.invoiceId}`}>
                    View invoice
                  </A>
                ]
              ]}
            />
          </Panel>
          <Panel title='Risk insights'>
            <div className='flex items-center gap-3 pt-3 text-[14px]'>
              <span
                className='grid size-10 place-items-center rounded-full text-[15px] font-bold'
                style={{
                  background: risk === 'Normal' ? '#eafcdd' : risk === 'Elevated' ? '#fdf8c9' : '#fef4f6',
                  color: risk === 'Normal' ? '#217005' : risk === 'Elevated' ? '#b13600' : '#c0123c'
                }}
              >
                {payment.risk}
              </span>
              <span>
                <span className='block font-semibold'>{risk} risk</span>
                <span className='text-[13px] text-[#6a7383]'>Radar score out of 100</span>
              </span>
            </div>
          </Panel>
          <Panel title='Metadata'>
            {Object.keys(payment.metadata).length ? (
              <Details stacked rows={Object.entries(payment.metadata).map(([k, v]) => [k, v])} />
            ) : (
              <p className='py-3 text-[14px] text-[#6a7383]'>No metadata</p>
            )}
          </Panel>
          {dispute && (
            <Panel title='Dispute'>
              <p className='py-3'>
                <DisputeBadge dispute={dispute} />
              </p>
            </Panel>
          )}
        </aside>
      </div>
      {refunding && paymentOf(payment.id) && (
        <RefundDialog payment={payment} onClose={() => setRefunding(false)} />
      )}
    </>
  );
}
