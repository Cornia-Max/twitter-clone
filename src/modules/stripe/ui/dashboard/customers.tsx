import { useMemo, useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { usd } from '@/world/money';
import { deleteCustomer } from '../../engine/customers';
import { flows } from '../../engine/state';
import { Button, Input } from '../kit/controls';
import { CardLabel, dayTime } from '../kit/format';
import { Empty, FilterChip, PageHead, Table } from '../kit/layout';
import { parsePath, useNav } from '../kit/nav';
import { CustomerForm } from './customer-form';
import { downloadCsv } from './export';
import { useDashboard } from './live';
import type { Customer } from '../../engine/types';

export default function Customers(): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const creating = parsePath(path).query.has('create');
  const { customers, methods, payments } = flows.use((s) => ({
    customers: s.customers,
    methods: s.methods,
    payments: s.payments
  }));
  const [who, setWho] = useState('');
  const spend = useMemo(() => {
    const sums = new Map<string, number>();
    for (const p of payments)
      if (p.customerId && p.status === 'succeeded')
        sums.set(p.customerId, (sums.get(p.customerId) ?? 0) + p.amountCents - p.refundedCents);
    return sums;
  }, [payments]);
  const mine = useMemo(
    () =>
      Object.values(customers)
        .filter((c) => c.live === live)
        .sort((a, b) => b.createdAt - a.createdAt),
    [customers, live]
  );
  const q = who.trim().toLowerCase();
  const rows = q
    ? mine.filter((c) => c.email.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
    : mine;
  return (
    <>
      <PageHead
        title='Customers'
        actions={
          <>
            <Button
              icon={<ArrowUpRight size={14} />}
              disabled={!rows.length}
              onClick={() =>
                downloadCsv('customers', [
                  ['id', 'Name', 'Email', 'Created (UTC)', 'Total Spend'],
                  ...rows.map((c) => [
                    c.id,
                    c.name,
                    c.email,
                    new Date(c.createdAt).toISOString(),
                    (spend.get(c.id) ?? 0) / 100
                  ])
                ])
              }
            >
              Export
            </Button>
            <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/customers?create=1')}>
              Add customer
            </Button>
          </>
        }
      />
      <div className='mb-3 flex gap-2'>
        <FilterChip label='Email or name' value={who.trim() || undefined} onClear={() => setWho('')}>
          {(close) => (
            <form onSubmit={(e) => (e.preventDefault(), close())}>
              <Input
                autoFocus
                value={who}
                onChange={setWho}
                aria-label='Email or name'
                placeholder='jane@example.com'
              />
              <Button type='submit' kind='primary' className='mt-3 w-full'>
                Apply
              </Button>
            </form>
          )}
        </FilterChip>
      </div>
      <Table<Customer>
        key={q}
        rows={rows}
        to={(c) => `/customers/${c.id}`}
        columns={[
          {
            head: 'Customer',
            cell: (c) => <span className='font-semibold text-[#353a44]'>{c.name || c.email}</span>
          },
          { head: 'Email', cell: (c) => c.email },
          {
            head: 'Primary payment method',
            cell: (c) => <CardLabel card={c.methodId ? methods[c.methodId]?.card : undefined} />,
            wide: true
          },
          { head: 'Total spend', cell: (c) => usd(spend.get(c.id) ?? 0), align: 'right', wide: true },
          {
            head: 'Created',
            cell: (c) => dayTime(c.createdAt),
            align: 'right',
            wide: true,
            className: 'whitespace-nowrap'
          }
        ]}
        menu={(c) => [
          { label: 'Create invoice', onSelect: () => go(`/invoices/create?customer=${c.id}`) },
          { label: 'Create subscription', onSelect: () => go(`/subscriptions/create?customer=${c.id}`) },
          'divider',
          { label: 'Delete customer', danger: true, onSelect: () => void deleteCustomer(c.id) }
        ]}
        empty={
          q ? (
            <Empty title='No customers match your search' />
          ) : (
            <Empty
              title='Add your first customer'
              action={
                <Button kind='primary' onClick={() => go('/customers?create=1')}>
                  Add customer
                </Button>
              }
            >
              Customers who buy a subscription or save a card are added automatically.
            </Empty>
          )
        }
      />
      {creating && (
        <CustomerForm
          live={live}
          onClose={(created) => go(created ? `/customers/${created.id}` : '/customers', { replace: true })}
        />
      )}
    </>
  );
}
