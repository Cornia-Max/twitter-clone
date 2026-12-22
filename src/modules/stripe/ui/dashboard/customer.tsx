import { useState } from 'react';
import { usd } from '@/world/money';
import { SimMark } from '@/ui/sim-mark';
import { deleteCustomer } from '../../engine/customers';
import { invoiceTotal } from '../../engine/api-objects';
import { monthlyOf } from '../../engine/subscriptions';
import { flows, stripe } from '../../engine/state';
import { Button } from '../kit/controls';
import { CardLabel, day, dayTime, InvoiceBadge, Money, priceLabel, SubscriptionBadge } from '../kit/format';
import { CopyId, Details, Empty, MoreMenu, PageHead, Panel, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { CreatePayment } from '../pay/create-payment';
import { CustomerForm } from './customer-form';
import { PAYMENT_COLUMNS } from './payments';

const none = (text: string): React.JSX.Element => <p className='py-5 text-[14px] text-[#6a7383]'>{text}</p>;

export default function CustomerPage({ id }: { id: string }): React.JSX.Element {
  const { go } = useNav();
  const { customers, payments, subscriptions, invoices, methods } = flows.use((s) => ({
    customers: s.customers,
    payments: s.payments,
    subscriptions: s.subscriptions,
    invoices: s.invoices,
    methods: s.methods
  }));
  const { prices, products } = stripe.use((s) => ({ prices: s.prices, products: s.products }));
  const [editing, setEditing] = useState(false);
  const [charging, setCharging] = useState(false);
  const c = customers[id];
  const crumb = { label: 'Customers', to: '/customers' };
  if (!c)
    return (
      <>
        <PageHead title='Customer' crumb={crumb} />
        <Empty title='We couldn’t find that customer'>
          They may have been deleted, or belong to the other mode.
        </Empty>
      </>
    );
  const paid = payments.filter((p) => p.customerId === id);
  const subs = Object.values(subscriptions)
    .filter((s) => s.customerId === id)
    .sort((a, b) => b.startedAt - a.startedAt);
  const bills = Object.values(invoices)
    .filter((i) => i.customerId === id)
    .sort((a, b) => b.createdAt - a.createdAt);
  const cards = Object.values(methods).filter((m) => m.customerId === id);
  const spend = paid.reduce(
    (sum, p) => sum + (p.status === 'succeeded' ? p.amountCents - p.refundedCents : 0),
    0
  );
  const recurring = subs.reduce((sum, s) => sum + monthlyOf(s), 0);
  return (
    <>
      <PageHead
        crumb={crumb}
        title={c.name || c.email}
        badge={!c.isPlayer && c.actorId && <SimMark provenance='fictional' verbose />}
        meta={<p className='mt-0.5 text-[14px] text-[#596171]'>{c.email}</p>}
        actions={
          <>
            <Button onClick={() => setCharging(true)}>Create payment</Button>
            <Button onClick={() => go(`/invoices/create?customer=${id}`)}>Create invoice</Button>
            <MoreMenu
              items={[
                { label: 'Edit information', onSelect: () => setEditing(true) },
                { label: 'Create subscription', onSelect: () => go(`/subscriptions/create?customer=${id}`) },
                'divider',
                {
                  label: 'Delete customer',
                  danger: true,
                  onSelect: () => deleteCustomer(id) && go('/customers', { replace: true })
                }
              ]}
            />
          </>
        }
      />
      <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
        <div className='min-w-0'>
          <Panel
            title='Subscriptions'
            actions={<Button onClick={() => go(`/subscriptions/create?customer=${id}`)}>+ Add</Button>}
          >
            <Table
              rows={subs}
              to={(s) => `/subscriptions/${s.id}`}
              columns={[
                {
                  head: 'Product',
                  cell: (s) => (
                    <span className='font-semibold text-[#353a44]'>
                      {products[prices[s.priceId]?.productId]?.name ?? 'Deleted product'}
                    </span>
                  )
                },
                { head: '', cell: (s) => <SubscriptionBadge row={s} /> },
                {
                  head: 'Billing',
                  cell: (s) => prices[s.priceId] && priceLabel(prices[s.priceId]),
                  wide: true
                },
                {
                  head: 'Next invoice',
                  cell: (s) => (s.status === 'canceled' || s.cancelAtPeriodEnd ? '—' : day(s.periodEnd)),
                  align: 'right'
                }
              ]}
              empty={none('No subscriptions')}
            />
          </Panel>
          <Panel title='Payments' actions={<Button onClick={() => setCharging(true)}>+ Add</Button>}>
            <Table
              rows={paid}
              pageSize={8}
              columns={PAYMENT_COLUMNS.filter((x) => x.head !== 'Customer')}
              to={(p) => `/payments/${p.id}`}
              empty={none('No payments')}
            />
          </Panel>
          <Panel title='Payment methods'>
            {cards.length
              ? cards.map((m) => (
                  <div
                    key={m.id}
                    className='flex items-center justify-between border-b border-[#ebeef1] py-2.5 text-[14px]'
                  >
                    <span className='flex items-center gap-3'>
                      <CardLabel card={m.card} />
                      {m.id === c.methodId && (
                        <span className='rounded bg-[#e2fbfd] px-1.5 text-[12px] font-medium text-[#0055bc]'>
                          Default
                        </span>
                      )}
                    </span>
                    <span className='text-[13px] text-[#6a7383]'>
                      Expires {String(m.card.expMonth).padStart(2, '0')}/{m.card.expYear}
                    </span>
                  </div>
                ))
              : none('No payment methods')}
          </Panel>
          <Panel
            title='Invoices'
            actions={<Button onClick={() => go(`/invoices/create?customer=${id}`)}>+ Add</Button>}
          >
            <Table
              rows={bills}
              pageSize={8}
              to={(i) => `/invoices/${i.id}`}
              columns={[
                { head: 'Amount', cell: (i) => <Money cents={invoiceTotal(i)} /> },
                { head: '', cell: (i) => <InvoiceBadge invoice={i} /> },
                { head: 'Invoice number', cell: (i) => i.number || '—' },
                { head: 'Created', cell: (i) => dayTime(i.createdAt), align: 'right' }
              ]}
              empty={none('No invoices')}
            />
          </Panel>
        </div>
        <aside>
          <Panel title='Insights'>
            <Details
              stacked
              rows={[
                ['Spent', usd(spend)],
                ['MRR', usd(recurring)],
                ['Since', day(c.createdAt, true)]
              ]}
            />
          </Panel>
          <Panel
            title='Details'
            actions={
              <Button kind='plain' onClick={() => setEditing(true)}>
                Edit
              </Button>
            }
          >
            <Details
              stacked
              rows={[
                ['Customer ID', <CopyId key='i' id={c.id} />],
                ['Name', c.name || '—'],
                ['Billing email', c.email || '—'],
                ['Phone', c.phone || '—'],
                ['Country', new Intl.DisplayNames(['en'], { type: 'region' }).of(c.country || 'US')],
                ['Description', c.description || '—']
              ]}
            />
          </Panel>
          <Panel title='Metadata'>
            {Object.keys(c.metadata).length ? (
              <Details stacked rows={Object.entries(c.metadata)} />
            ) : (
              none('No metadata')
            )}
          </Panel>
        </aside>
      </div>
      {editing && <CustomerForm live={c.live} customer={c} onClose={() => setEditing(false)} />}
      {charging && <CreatePayment live={c.live} customerId={id} onClose={() => setCharging(false)} />}
    </>
  );
}
