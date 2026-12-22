import { useState } from 'react';
import { usd } from '@/world/money';
import { usageOf } from '../../engine/catalog';
import { invoiceTotal } from '../../engine/api-objects';
import { cancelSubscription, changePlan, keepSubscription, monthlyOf } from '../../engine/subscriptions';
import { flows, isRecurring, stripe } from '../../engine/state';
import { couponTerms } from './coupons';
import { Button, Field, Input, Radio, Select } from '../kit/controls';
import { CardLabel, day, dayTime, InvoiceBadge, Money, priceLabel, SubscriptionBadge } from '../kit/format';
import { Banner, CopyId, Details, Empty, Modal, MoreMenu, PageHead, Panel, Table } from '../kit/layout';
import { A } from '../kit/nav';
import type { SubscriptionRow } from '../../engine/types';

function CancelDialog({ sub, onClose }: { sub: SubscriptionRow; onClose: () => void }): React.JSX.Element {
  const [when, setWhen] = useState<'now' | 'period_end'>('period_end');
  return (
    <Modal
      open
      onClose={onClose}
      title='Cancel subscription'
      footer={
        <>
          <Button onClick={onClose}>Don’t cancel</Button>
          <Button kind='danger' onClick={() => (cancelSubscription(sub.id, when), onClose())}>
            Cancel subscription
          </Button>
        </>
      }
    >
      <div className='space-y-3'>
        <Radio
          name='when'
          checked={when === 'now'}
          onSelect={() => setWhen('now')}
          label='Immediately'
          description='The customer loses access now. The current period is not refunded.'
        />
        <Radio
          name='when'
          checked={when === 'period_end'}
          onSelect={() => setWhen('period_end')}
          label='End of the current period'
          description={`On ${day(sub.periodEnd, true)}. No further invoices are created.`}
        />
      </div>
    </Modal>
  );
}

function UpdateDialog({ sub, onClose }: { sub: SubscriptionRow; onClose: () => void }): React.JSX.Element {
  const { prices, products } = stripe.get();
  const [priceId, setPrice] = useState(sub.priceId);
  const [quantity, setQuantity] = useState(String(sub.quantity));
  const options = Object.values(prices)
    .filter((p) => p.live === sub.live && isRecurring(p) && (p.active || p.id === sub.priceId))
    .map((p) => ({ value: p.id, label: `${products[p.productId]?.name} · ${priceLabel(p)}` }));
  return (
    <Modal
      open
      onClose={onClose}
      title='Update subscription'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            kind='primary'
            disabled={!(Number(quantity) > 0)}
            onClick={() => (
              changePlan(sub.id, priceId, Math.min(9999, Math.floor(Number(quantity)))),
              onClose()
            )}
          >
            Update subscription
          </Button>
        </>
      }
    >
      <div className='space-y-4'>
        <Field label='Pricing'>
          <Select value={priceId} onChange={setPrice} options={options} />
        </Field>
        <Field label='Quantity' hint='The change applies from the next invoice.'>
          <Input inputMode='numeric' value={quantity} onChange={setQuantity} />
        </Field>
      </div>
    </Modal>
  );
}

export default function SubscriptionPage({ id }: { id: string }): React.JSX.Element {
  const { subscriptions, customers, invoices, methods } = flows.use((s) => ({
    subscriptions: s.subscriptions,
    customers: s.customers,
    invoices: s.invoices,
    methods: s.methods
  }));
  const { prices, products, coupons, meters } = stripe.use((s) => ({
    prices: s.prices,
    products: s.products,
    coupons: s.coupons,
    meters: s.meters
  }));
  const [dialog, setDialog] = useState<'cancel' | 'update' | null>(null);
  const sub = subscriptions[id];
  const crumb = { label: 'Subscriptions', to: '/subscriptions' };
  if (!sub)
    return (
      <>
        <PageHead title='Subscription' crumb={crumb} />
        <Empty title='We couldn’t find that subscription'>It may belong to the other mode.</Empty>
      </>
    );
  const customer = customers[sub.customerId];
  const price = prices[sub.priceId];
  const product = products[price?.productId];
  const method = methods[sub.methodId ?? ''];
  const coupon = coupons[sub.couponId ?? ''];
  const meter = meters[price?.meterId ?? ''];
  const bills = Object.values(invoices)
    .filter((i) => i.subscriptionId === id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const ended = sub.status === 'canceled';
  return (
    <>
      <PageHead
        crumb={crumb}
        title={
          <span>
            {customer?.name || customer?.email || 'Deleted customer'}{' '}
            <span className='font-normal text-[#6a7383]'>on</span> {product?.name ?? 'Deleted product'}
          </span>
        }
        badge={<SubscriptionBadge row={sub} />}
        actions={
          !ended && (
            <>
              <Button onClick={() => setDialog('update')}>Update subscription</Button>
              <MoreMenu
                items={[
                  sub.cancelAtPeriodEnd && { label: 'Don’t cancel', onSelect: () => keepSubscription(id) },
                  { label: 'Cancel subscription', danger: true, onSelect: () => setDialog('cancel') }
                ]}
              />
            </>
          )
        }
      />
      {sub.status === 'past_due' && (
        <Banner tone='amber' title='Payment past due'>
          The last payment failed.{' '}
          {sub.retryAt
            ? `Stripe tries the card again on ${day(sub.retryAt)}.`
            : 'Ask the customer for another card.'}
        </Banner>
      )}
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel title='Pricing'>
            <div className='flex items-start justify-between border-b border-[#ebeef1] py-3 text-[14px]'>
              <div>
                {product ? <A to={`/products/${product.id}`}>{product.name}</A> : 'Deleted product'}
                <p className='text-[13px] text-[#6a7383]'>{price && priceLabel(price)}</p>
              </div>
              <div className='text-right tabular-nums'>
                <p>
                  {meter
                    ? `${usageOf(meter, sub.customerId).toLocaleString('en-US')} units this month`
                    : `Qty ${sub.quantity}`}
                </p>
                {!meter && price && (
                  <p className='font-semibold text-[#353a44]'>{usd(price.amountCents * sub.quantity)}</p>
                )}
              </div>
            </div>
            {coupon && (
              <p className='border-b border-[#ebeef1] py-2.5 text-[14px] text-[#596171]'>
                Discount: {coupon.name} ({couponTerms(coupon)})
              </p>
            )}
          </Panel>
          {!ended && !sub.cancelAtPeriodEnd && (
            <Panel title='Upcoming invoice'>
              <p className='py-3 text-[14px] text-[#596171]'>
                This is a preview of the invoice that will be billed on {day(sub.periodEnd, true)}. It may
                change if the subscription is updated.
              </p>
            </Panel>
          )}
          <Panel title='Invoices'>
            <Table
              rows={bills}
              to={(i) => `/invoices/${i.id}`}
              columns={[
                { head: 'Amount', cell: (i) => <Money cents={invoiceTotal(i)} /> },
                { head: '', cell: (i) => <InvoiceBadge invoice={i} /> },
                { head: 'Invoice number', cell: (i) => i.number },
                { head: 'Created', cell: (i) => dayTime(i.createdAt), align: 'right' }
              ]}
              empty={<p className='py-5 text-[14px] text-[#6a7383]'>No invoices yet.</p>}
            />
          </Panel>
        </div>
        <Panel title='Subscription details'>
          <Details
            stacked
            rows={[
              ['ID', <CopyId key='i' id={id} />],
              [
                'Customer',
                customer ? (
                  <A key='c' to={`/customers/${customer.id}`}>
                    {customer.email || customer.name}
                  </A>
                ) : (
                  'Deleted customer'
                )
              ],
              ['Created', dayTime(sub.startedAt)],
              [
                sub.status === 'trialing' ? 'Trial' : 'Current period',
                `${day(sub.periodStart)} to ${day(sub.periodEnd)}`
              ],
              ended && [
                'Canceled',
                `${sub.canceledAt ? dayTime(sub.canceledAt) : ''}${sub.cancelReason ? `, ${sub.cancelReason.replace(/_/g, ' ')}` : ''}`
              ],
              !!sub.cancelComment && ['Cancellation comment', sub.cancelComment],
              ['MRR', usd(monthlyOf(sub))],
              ['Payment method', method ? <CardLabel key='m' card={method.card} /> : '—']
            ]}
          />
        </Panel>
      </div>
      {dialog === 'cancel' && <CancelDialog sub={sub} onClose={() => setDialog(null)} />}
      {dialog === 'update' && <UpdateDialog sub={sub} onClose={() => setDialog(null)} />}
    </>
  );
}
