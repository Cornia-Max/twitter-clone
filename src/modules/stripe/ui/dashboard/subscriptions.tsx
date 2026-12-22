import { useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { usd } from '@/world/money';
import { cancelSubscription, monthlyOf, monthlyRecurring } from '../../engine/subscriptions';
import { flows, stripe } from '../../engine/state';
import { Button } from '../kit/controls';
import { day, priceLabel, SubscriptionBadge } from '../kit/format';
import { Empty, PageHead, StatusBoxes, Table } from '../kit/layout';
import { useNav } from '../kit/nav';
import { downloadCsv } from './export';
import { useDashboard } from './live';
import type { SubscriptionRow } from '../../engine/types';

const BOXES = ['all', 'active', 'trialing', 'past_due', 'canceled'] as const;
const LABELS = {
  all: 'All',
  active: 'Active',
  trialing: 'Trials',
  past_due: 'Past due',
  canceled: 'Canceled'
};

export default function Subscriptions(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const { subscriptions, customers } = flows.use((s) => ({
    subscriptions: s.subscriptions,
    customers: s.customers
  }));
  const { prices, products } = stripe.use((s) => ({ prices: s.prices, products: s.products }));
  const [box, setBox] = useState<(typeof BOXES)[number]>('all');
  const mine = Object.values(subscriptions)
    .filter((s) => s.live === live && s.status !== 'incomplete')
    .sort((a, b) => b.startedAt - a.startedAt);
  const rows = mine.filter((s) => box === 'all' || s.status === box);
  const nameOf = (s: SubscriptionRow): string =>
    products[prices[s.priceId]?.productId]?.name ?? 'Deleted product';
  return (
    <>
      <PageHead
        title='Subscriptions'
        meta={
          mine.length > 0 && (
            <p className='mt-0.5 text-[14px] text-[#596171]'>MRR {usd(monthlyRecurring(live))}</p>
          )
        }
        actions={
          <>
            <Button
              icon={<ArrowUpRight size={14} />}
              disabled={!rows.length}
              onClick={() =>
                downloadCsv('subscriptions', [
                  [
                    'id',
                    'Customer Email',
                    'Product',
                    'Quantity',
                    'Status',
                    'MRR',
                    'Start (UTC)',
                    'Current Period End (UTC)'
                  ],
                  ...rows.map((s) => [
                    s.id,
                    customers[s.customerId]?.email ?? '',
                    nameOf(s),
                    s.quantity,
                    s.status,
                    monthlyOf(s) / 100,
                    new Date(s.startedAt).toISOString(),
                    new Date(s.periodEnd).toISOString()
                  ])
                ])
              }
            >
              Export
            </Button>
            <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/subscriptions/create')}>
              Create subscription
            </Button>
          </>
        }
      />
      <StatusBoxes
        value={box}
        onChange={setBox}
        boxes={BOXES.map((id) => ({
          id,
          label: LABELS[id],
          count: mine.filter((s) => id === 'all' || s.status === id).length
        }))}
      />
      <Table<SubscriptionRow>
        key={box}
        rows={rows}
        to={(s) => `/subscriptions/${s.id}`}
        columns={[
          {
            head: 'Customer',
            cell: (s) => (
              <span className='font-semibold text-[#353a44]'>
                {customers[s.customerId]?.email || customers[s.customerId]?.name || 'Deleted customer'}
              </span>
            )
          },
          { head: 'Status', cell: (s) => <SubscriptionBadge row={s} /> },
          {
            head: 'Product',
            cell: (s) => `${nameOf(s)}${s.quantity > 1 ? ` × ${s.quantity}` : ''}`,
            wide: true
          },
          {
            head: 'Price',
            cell: (s) => prices[s.priceId] && priceLabel(prices[s.priceId]),
            align: 'right',
            wide: true
          },
          { head: 'Created', cell: (s) => day(s.startedAt), align: 'right' }
        ]}
        menu={(s) => [
          { label: 'View subscription', onSelect: () => go(`/subscriptions/${s.id}`) },
          {
            label: 'Cancel subscription',
            danger: true,
            disabled: s.status === 'canceled',
            onSelect: () => void cancelSubscription(s.id)
          }
        ]}
        empty={
          mine.length ? (
            <Empty title='No subscriptions here' />
          ) : (
            <Empty
              title='Create your first subscription'
              action={
                <Button kind='primary' onClick={() => go('/subscriptions/create')}>
                  Create subscription
                </Button>
              }
            >
              Bill customers on a repeating basis. Customers can also subscribe themselves through a payment
              link or your website.
            </Empty>
          )
        }
      />
    </>
  );
}
