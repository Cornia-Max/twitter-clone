import { useMemo, useState } from 'react';
import { ArrowUpRight, Plus } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { refundable } from '../../engine/payments';
import { flows } from '../../engine/state';
import { Button, Checkbox, Input, Radio } from '../kit/controls';
import { CardLabel, dayTime, Money, parseAmount, PaymentBadge, paymentState } from '../kit/format';
import { Empty, FilterChip, PageHead, StatusBoxes, Table } from '../kit/layout';
import { A, parsePath, useNav } from '../kit/nav';
import { CreatePayment } from '../pay/create-payment';
import { downloadCsv } from './export';
import { useDashboard } from './live';
import { RefundDialog } from './refund';
import type { Payment } from '../../engine/types';
import type { Column } from '../kit/layout';

const BOXES = ['all', 'succeeded', 'refunded', 'disputed', 'failed', 'uncaptured'] as const;
type Box = (typeof BOXES)[number];
const LABELS: Record<Box, string> = {
  all: 'All',
  succeeded: 'Succeeded',
  refunded: 'Refunded',
  disputed: 'Disputed',
  failed: 'Failed',
  uncaptured: 'Uncaptured'
};
const inBox = (p: Payment, box: Box): boolean =>
  ({
    all: true,
    succeeded: p.status === 'succeeded',
    refunded: p.refundedCents > 0,
    disputed: !!p.disputeId,
    failed: p.status === 'failed' || p.status === 'blocked',
    uncaptured: p.status === 'requires_capture'
  })[box];

export const PAYMENT_COLUMNS: Column<Payment>[] = [
  {
    head: 'Amount',
    cell: (p) => <Money cents={p.amountCents} muted={p.status === 'failed' || p.status === 'blocked'} />
  },
  { head: '', cell: (p) => <PaymentBadge payment={p} /> },
  { head: 'Payment method', cell: (p) => <CardLabel card={p.card} />, wide: true },
  { head: 'Description', cell: (p) => p.description, wide: true },
  { head: 'Customer', cell: (p) => p.email || p.name },
  { head: 'Date', cell: (p) => dayTime(p.at), align: 'right', className: 'whitespace-nowrap' }
];

const SPANS = [
  { days: 1, label: 'Last 24 hours' },
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' }
];

export default function Payments(): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const { query } = parsePath(path);
  const asked = query.get('status') as Box | null;
  const box: Box = asked && BOXES.includes(asked) ? asked : 'all';
  const creating = query.has('create');
  const { payments } = flows.use((s) => ({ payments: s.payments }));
  const [span, setSpan] = useState<number | null>(null);
  const [atLeast, setAtLeast] = useState('');
  const [who, setWho] = useState('');
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [columns, setColumns] = useState<string[]>([]);
  const mine = useMemo(() => payments.filter((p) => p.live === live), [payments, live]);
  const now = useNow(60_000);
  const min = parseAmount(atLeast) ?? 0;
  const since = span ? now - span * DAY : 0;
  const q = who.trim().toLowerCase();
  const shown = mine.filter(
    (p) =>
      inBox(p, box) &&
      p.at >= since &&
      p.amountCents >= min &&
      (!q || p.email.toLowerCase().includes(q) || p.name.toLowerCase().includes(q))
  );
  const count = (b: Box): number => (b === 'all' ? mine.length : mine.filter((p) => inBox(p, b)).length);

  return (
    <>
      <PageHead
        title='Transactions'
        actions={
          <>
            <Button
              icon={<ArrowUpRight size={14} />}
              disabled={!shown.length}
              onClick={() =>
                downloadCsv('payments', [
                  [
                    'id',
                    'Created (UTC)',
                    'Amount',
                    'Amount Refunded',
                    'Currency',
                    'Fee',
                    'Status',
                    'Description',
                    'Customer Email',
                    'Card Last4'
                  ],
                  ...shown.map((p) => [
                    p.id,
                    new Date(p.at).toISOString(),
                    p.amountCents / 100,
                    p.refundedCents / 100,
                    'usd',
                    p.feeCents / 100,
                    paymentState(p).label,
                    p.description,
                    p.email,
                    p.card?.last4 ?? ''
                  ])
                ])
              }
            >
              Export
            </Button>
            <Button kind='primary' icon={<Plus size={14} />} onClick={() => go('/payments?create=1')}>
              Create payment
            </Button>
          </>
        }
      />
      <StatusBoxes
        boxes={BOXES.map((id) => ({ id, label: LABELS[id], count: count(id).toLocaleString('en-US') }))}
        value={box}
        onChange={(id) => go(id === 'all' ? '/payments' : `/payments?status=${id}`, { replace: true })}
      />
      <div className='mb-3 flex flex-wrap gap-2'>
        <FilterChip
          label='Date and time'
          value={SPANS.find((s) => s.days === span)?.label}
          onClear={() => setSpan(null)}
        >
          {(close) => (
            <div className='space-y-2.5'>
              {SPANS.map((s) => (
                <Radio
                  key={s.days}
                  name='span'
                  label={s.label}
                  checked={span === s.days}
                  onSelect={() => (setSpan(s.days), close())}
                />
              ))}
            </div>
          )}
        </FilterChip>
        <FilterChip
          label='Amount'
          value={parseAmount(atLeast) ? `≥ ${usd(parseAmount(atLeast)!)}` : undefined}
          onClear={() => setAtLeast('')}
        >
          {(close) => (
            <form onSubmit={(e) => (e.preventDefault(), close())}>
              <p className='mb-1.5 text-[13px] font-semibold'>Filter by: amount at least</p>
              <Input
                autoFocus
                inputMode='decimal'
                prefix='$'
                value={atLeast}
                onChange={setAtLeast}
                aria-label='Amount at least'
              />
              <Button type='submit' kind='primary' className='mt-3 w-full'>
                Apply
              </Button>
            </form>
          )}
        </FilterChip>
        <FilterChip label='Customer' value={who.trim() || undefined} onClear={() => setWho('')}>
          {(close) => (
            <form onSubmit={(e) => (e.preventDefault(), close())}>
              <p className='mb-1.5 text-[13px] font-semibold'>Filter by: email or name</p>
              <Input autoFocus value={who} onChange={setWho} aria-label='Email or name' />
              <Button type='submit' kind='primary' className='mt-3 w-full'>
                Apply
              </Button>
            </form>
          )}
        </FilterChip>
        <FilterChip label='Edit columns'>
          {() => (
            <div className='space-y-2.5'>
              {['Payment method', 'Description'].map((name) => (
                <Checkbox
                  key={name}
                  label={name}
                  checked={!columns.includes(name)}
                  onChange={(on) => setColumns(on ? columns.filter((c) => c !== name) : [...columns, name])}
                />
              ))}
            </div>
          )}
        </FilterChip>
      </div>
      <Table
        key={`${box}${span}${atLeast}${who}`}
        rows={shown}
        columns={PAYMENT_COLUMNS.filter((c) => !columns.includes(String(c.head)))}
        to={(p) => `/payments/${p.id}`}
        menu={(p) => [
          { label: 'Refund payment…', disabled: !refundable(p), onSelect: () => setRefunding(p) },
          'divider',
          !!p.customerId && { label: 'View customer', onSelect: () => go(`/customers/${p.customerId}`) },
          { label: 'View payment details', onSelect: () => go(`/payments/${p.id}`) }
        ]}
        empty={
          mine.length ? (
            <Empty title='No payments match your filters'>Change or clear the filters to see more.</Empty>
          ) : (
            <Empty
              title={live ? 'Accept your first payment' : 'No test payments yet'}
              action={
                <Button kind='primary' onClick={() => go('/payment-links/create')}>
                  Create payment link
                </Button>
              }
            >
              Share a payment link, send an invoice, or use the API. Payments show up here as they happen.{' '}
              <A to='https://docs.stripe.com/payments'>Learn more</A>
            </Empty>
          )
        }
      />
      {creating && (
        <CreatePayment
          live={live}
          customerId={query.get('customer') ?? undefined}
          onClose={() => go('/payments', { replace: true })}
        />
      )}
      {refunding && <RefundDialog payment={refunding} onClose={() => setRefunding(null)} />}
    </>
  );
}
