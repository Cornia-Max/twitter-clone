import { useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { invoiceTotal } from '../../engine/api-objects';
import { isOverdue } from '../../engine/invoices';
import { flows } from '../../engine/state';
import { Button, Input } from '../kit/controls';
import { day, InvoiceBadge, invoiceState, Money } from '../kit/format';
import { Empty, FilterChip, PageHead, Table, Tabs } from '../kit/layout';
import { useNav } from '../kit/nav';
import { downloadCsv } from './export';
import { ChargeInvoice, invoiceMenu } from './invoice-actions';
import { useDashboard } from './live';
import type { Invoice } from '../../engine/types';

const TABS = ['All invoices', 'Draft', 'Outstanding', 'Past due', 'Paid'] as const;
type Tab = (typeof TABS)[number];
const inTab = (i: Invoice, tab: Tab): boolean =>
  ({
    'All invoices': true,
    Draft: i.status === 'draft',
    Outstanding: i.status === 'open',
    'Past due': isOverdue(i),
    Paid: i.status === 'paid'
  })[tab];

export default function Invoices(): React.JSX.Element {
  const { live } = useDashboard();
  const { go } = useNav();
  const { invoices, customers } = flows.use((s) => ({ invoices: s.invoices, customers: s.customers }));
  const [tab, setTab] = useState<Tab>('All invoices');
  const [who, setWho] = useState('');
  const [charging, setCharging] = useState<Invoice | null>(null);
  const q = who.trim().toLowerCase();
  const mine = Object.values(invoices)
    .filter((i) => i.live === live)
    .sort((a, b) => b.createdAt - a.createdAt);
  const rows = mine.filter(
    (i) =>
      inTab(i, tab) &&
      (!q ||
        [i.number, customers[i.customerId]?.name, customers[i.customerId]?.email].some((x) =>
          x?.toLowerCase().includes(q)
        ))
  );
  return (
    <>
      <PageHead
        title='Invoices'
        actions={
          <>
            <Button
              icon={<ArrowUpRight size={14} />}
              disabled={!rows.length}
              onClick={() =>
                downloadCsv('invoices', [
                  ['id', 'Number', 'Customer Email', 'Total', 'Status', 'Created (UTC)', 'Due Date (UTC)'],
                  ...rows.map((i) => [
                    i.id,
                    i.number,
                    customers[i.customerId]?.email ?? '',
                    invoiceTotal(i) / 100,
                    invoiceState(i).label,
                    new Date(i.createdAt).toISOString(),
                    i.dueAt ? new Date(i.dueAt).toISOString() : ''
                  ])
                ])
              }
            >
              Export
            </Button>
            <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/invoices/create')}>
              Create invoice
            </Button>
          </>
        }
      />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <div className='mb-3'>
        <FilterChip label='Customer or number' value={who.trim() || undefined} onClear={() => setWho('')}>
          {(close) => (
            <form onSubmit={(e) => (e.preventDefault(), close())}>
              <Input autoFocus aria-label='Customer or number' value={who} onChange={setWho} />
              <Button type='submit' kind='primary' className='mt-3 w-full'>
                Apply
              </Button>
            </form>
          )}
        </FilterChip>
      </div>
      <Table<Invoice>
        key={`${tab}${q}`}
        rows={rows}
        to={(i) => `/invoices/${i.id}`}
        columns={[
          { head: 'Total', cell: (i) => <Money cents={invoiceTotal(i)} /> },
          { head: '', cell: (i) => <InvoiceBadge invoice={i} /> },
          { head: 'Invoice number', cell: (i) => i.number, wide: true },
          {
            head: 'Customer',
            cell: (i) => customers[i.customerId]?.email || customers[i.customerId]?.name || 'Deleted customer'
          },
          { head: 'Due', cell: (i) => (i.dueAt && i.status !== 'paid' ? day(i.dueAt) : '—'), wide: true },
          { head: 'Created', cell: (i) => day(i.createdAt), align: 'right' }
        ]}
        menu={(i) => invoiceMenu(i, go, () => setCharging(i))}
        empty={
          mine.length ? (
            <Empty title='No invoices here' />
          ) : (
            <Empty
              title='Create your first invoice'
              action={
                <Button kind='primary' onClick={() => go('/invoices/create')}>
                  Create invoice
                </Button>
              }
            >
              Send a one-off invoice to a customer. They pay it on a page hosted by Stripe, and you see here
              when it is paid.
            </Empty>
          )
        }
      />
      {charging && <ChargeInvoice invoice={charging} onClose={() => setCharging(null)} />}
    </>
  );
}
