import { useState } from 'react';
import cn from 'clsx';
import { Pencil, Plus, X } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { LineChart } from '@/ui/charts';
import { compact } from '@/ui/format';
import { change, defaultGrain, periodOf, RANGES, today } from '../../engine/period';
import { balance, nextPayout } from '../../engine/ledger';
import { flows, stripe } from '../../engine/state';
import { Button, Checkbox, Radio } from '../kit/controls';
import { day, time, utcDay } from '../kit/format';
import { Banner, Empty, FilterChip, Modal } from '../kit/layout';
import { A } from '../kit/nav';
import { useDashboard } from './live';
import type { Period, RangeId } from '../../engine/period';
import type { DayTotal } from '../../engine/state';
import type { ReactNode } from 'react';

const short = (cents: number): string =>
  Math.abs(cents) >= 1_000_000 ? `$${compact(cents / 100)}` : usd(cents);

function Today(): React.JSX.Element {
  const now = useNow(MINUTE);
  const { live, merchant } = useDashboard();
  flows.use((s) => ({ payments: s.payments, ledger: s.ledger, payouts: s.payouts }));
  const sales = today(live, now);
  const start = new Date(now).setHours(0, 0, 0, 0);
  const money = balance(live, now);
  const payout = live ? nextPayout(now) : null;
  const top = Math.max(sales.sum, sales.before, 100) * 1.15;
  const x = (at: number): number => ((at - start) / 86_400_000) * 100;
  const line = (points: { x: number; y: number }[]): string =>
    points.map((p) => `${x(p.x)},${100 - (p.y / top) * 100}`).join(' ');
  const label = 'flex items-center gap-1.5 text-[14px] leading-5 font-medium text-[#596171]';
  return (
    <>
      <h1 className='mt-1 mb-8 text-[28px] leading-9 font-bold text-[#353a44]'>Today</h1>
      <div className='mb-10 grid gap-8 @4xl/page:grid-cols-[1fr_277px] @4xl/page:gap-16'>
        <div className='min-w-0'>
          <div className='flex gap-14'>
            <div>
              <p className={label}>Gross volume</p>
              <p className='text-[20px] leading-7 text-[#1a1f36] tabular-nums'>{usd(sales.sum)}</p>
              <p className='text-[12px] leading-4 text-[#6a7383]'>{time(now)}</p>
            </div>
            <div>
              <p className={label}>Yesterday</p>
              <p className='text-[20px] leading-7 text-[#6a7383] tabular-nums'>{usd(sales.before)}</p>
            </div>
          </div>
          <div
            className='relative mt-5 h-[110px]'
            role='img'
            aria-label={`Sales today ${usd(sales.sum)}, yesterday ${usd(sales.before)}`}
          >
            <div className='absolute inset-0 grid grid-cols-24 border-b border-[#e3e8ee]'>
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} className='border-l border-[#eef1f4] last:border-r' />
              ))}
            </div>
            <svg
              viewBox='0 0 100 100'
              preserveAspectRatio='none'
              className='absolute inset-0 size-full overflow-visible'
            >
              <polyline
                points={line(sales.yesterday)}
                fill='none'
                stroke='#c1c9d2'
                strokeWidth={1.5}
                vectorEffect='non-scaling-stroke'
                strokeLinejoin='round'
              />
              <polyline
                points={line(sales.today)}
                fill='none'
                stroke='#675dff'
                strokeWidth={2}
                vectorEffect='non-scaling-stroke'
                strokeLinejoin='round'
              />
            </svg>
            <span
              className='absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full bg-[#675dff]'
              style={{ left: `${x(now)}%`, bottom: `${(sales.sum / top) * 100}%` }}
            />
          </div>
          <div className='relative mt-1.5 h-4 text-[12px] leading-4 text-[#6a7383]'>
            {x(now) > 32 && <span className='absolute left-0'>12:00 AM</span>}
            <span
              className='absolute -translate-x-1/2 whitespace-nowrap text-[#533afd]'
              style={{ left: `${Math.min(88, Math.max(12, x(now)))}%` }}
            >
              Now, {time(now)}
            </span>
            {x(now) < 68 && <span className='absolute right-0'>11:59 PM</span>}
          </div>
        </div>
        <div className='grid content-start gap-6 @lg/page:grid-cols-2 @4xl/page:grid-cols-1'>
          <div className='border-[#ebeef1] @4xl/page:border-b @4xl/page:pb-7'>
            <p className={cn(label, 'justify-between')}>
              USD balance
              <A to='/balances'>View</A>
            </p>
            <p className='text-[20px] leading-7 text-[#1a1f36] tabular-nums'>{usd(money.totalCents)}</p>
            <p className='text-[12px] leading-4 text-[#6a7383]'>
              {usd(money.availableCents)} available to pay out
            </p>
          </div>
          <div>
            <p className={cn(label, 'justify-between')}>
              Payouts
              <A to='/payouts'>View</A>
            </p>
            <p className='text-[20px] leading-7 text-[#1a1f36] tabular-nums'>
              {payout ? usd(payout.amountCents) : money.inTransitCents ? usd(money.inTransitCents) : '—'}
            </p>
            <p className='text-[12px] leading-4 text-[#6a7383]'>
              {payout
                ? `Expected ${utcDay(payout.at)}`
                : money.inTransitCents
                  ? 'On the way to your bank'
                  : merchant.hold?.payouts
                    ? 'Paused'
                    : 'No payouts scheduled'}
            </p>
          </div>
        </div>
      </div>
    </>
  );
}

const Delta = ({ value }: { value: number | null }): React.JSX.Element | null =>
  value === null ? null : (
    <span
      className={cn(
        'text-[12px] font-semibold',
        value > 0 ? 'text-[#217005]' : value < 0 ? 'text-[#c0123c]' : 'text-[#6a7383]'
      )}
    >
      {value > 0 ? '+' : ''}
      {value.toFixed(1)}%
    </span>
  );

interface WidgetProps {
  period: Period;
  compare: boolean;
  now: number;
}
function Card({
  title,
  delta,
  to,
  now,
  children,
  onRemove
}: {
  title: string;
  delta?: ReactNode;
  to: string;
  now: number;
  children: ReactNode;
  onRemove?: () => void;
}): React.JSX.Element {
  return (
    <section className='relative flex min-h-[286px] flex-col'>
      <h3 className='mb-1 flex items-center gap-2 text-[16px] leading-6 font-bold text-[#414552]'>
        {title}
        {delta}
      </h3>
      <div className='flex-1'>{children}</div>
      <footer className='mt-3 flex items-center justify-between text-[12px] text-[#6a7383]'>
        Updated {time(now)}
        <A to={to} className='text-[13px] font-medium text-[#533afd]'>
          More details
        </A>
      </footer>
      {onRemove && (
        <button
          type='button'
          aria-label={`Remove ${title}`}
          onClick={onRemove}
          className='absolute -top-1 right-0 grid size-6 place-items-center rounded-full bg-white text-[#c0123c] shadow-[0_0_0_1px_#d8dee4,0_2px_5px_#0000001a]'
        >
          <X size={14} />
        </button>
      )}
    </section>
  );
}

function Volume({
  period,
  compare,
  field,
  money = true
}: WidgetProps & { field: keyof DayTotal; money?: boolean }): React.JSX.Element {
  const show = (value: number): string => (money ? short(value) : value.toLocaleString('en-US'));
  const series = [
    ...(compare
      ? [
          {
            name: 'Previous period',
            color: '#c1c9d2',
            points: period.previous
              .slice(0, period.buckets.length)
              .map((b, i) => ({ x: period.buckets[i].from, y: b.total[field] }))
          }
        ]
      : []),
    {
      name: 'Current period',
      color: '#675dff',
      points: period.buckets.map((b) => ({ x: b.from, y: b.total[field] }))
    }
  ];
  return (
    <>
      <p className='mb-3 flex items-baseline gap-2 tabular-nums'>
        <span className='text-[20px] leading-7 text-[#1a1f36]'>
          {money ? usd(period.sum[field]) : show(period.sum[field])}
        </span>
        {compare && (
          <span className='text-[14px] text-[#697386]'>
            {money ? usd(period.previousSum[field]) : show(period.previousSum[field])} previous period
          </span>
        )}
      </p>
      <LineChart
        label='Volume over time'
        height={170}
        xType='time'
        yZero
        legend={false}
        strokeWidth={2}
        formatY={(y) => (y && series.every((line) => line.points.every((p) => !p.y)) ? '' : show(y))}
        tooltipY={(y) => (money ? usd(y) : show(y))}
        formatX={(at) => day(at, false)}
        series={series}
      />
    </>
  );
}

function PaymentsWidget({ period }: WidgetProps): React.JSX.Element {
  const { live } = useDashboard();
  const { payments } = flows.use((s) => ({ payments: s.payments }));
  let failed = 0;
  let uncaptured = 0;
  for (const p of payments) {
    if (p.at < period.from) break;
    if (p.live !== live) continue;
    if (p.status === 'failed' || p.status === 'blocked') failed += p.amountCents;
    if (p.status === 'requires_capture') uncaptured += p.amountCents;
  }
  const rows = [
    {
      label: 'Succeeded',
      cents: Math.max(0, period.sum.grossCents - period.sum.refundedCents),
      color: '#635BFF'
    },
    { label: 'Uncaptured', cents: uncaptured, color: '#0072e9' },
    { label: 'Refunded', cents: period.sum.refundedCents, color: '#3babfd' },
    { label: 'Failed', cents: failed, color: '#e46602' }
  ];
  const total = rows.reduce((sum, r) => sum + r.cents, 0);
  return (
    <>
      <div className='mt-1 flex h-4 gap-px overflow-hidden rounded bg-[#ebeef1]'>
        {total > 0 &&
          rows.map(
            (r) =>
              r.cents > 0 && (
                <span key={r.label} style={{ width: `${(r.cents / total) * 100}%`, background: r.color }} />
              )
          )}
      </div>
      {rows.map((r, i) => (
        <div
          key={r.label}
          className={cn('flex h-[43px] items-center text-[14px]', i > 0 && 'border-t border-[#ebeef1]')}
        >
          <span className='mr-2.5 size-3 rounded-full' style={{ background: r.color }} />
          <span className='flex-1 text-[#4f566b]'>{r.label}</span>
          <span className='font-medium text-[#414552] tabular-nums'>{usd(r.cents)}</span>
        </div>
      ))}
    </>
  );
}

const Nothing = ({ children }: { children: string }): React.JSX.Element => (
  <p className='grid h-[200px] place-items-center rounded-lg bg-[#f7f8fa] text-[13px] text-[#6a7383]'>
    {children}
  </p>
);

function FailedWidget({ period }: WidgetProps): React.JSX.Element {
  const { live } = useDashboard();
  const { payments } = flows.use((s) => ({ payments: s.payments }));
  const failed = payments
    .filter((p) => p.live === live && p.status === 'failed' && p.at >= period.from)
    .slice(0, 4);
  if (!failed.length) return <Nothing>No failed payments</Nothing>;
  return (
    <div className='pt-1'>
      {failed.map((p) => (
        <A
          key={p.id}
          to={`/payments/${p.id}`}
          className='flex items-center justify-between gap-3 border-b border-[#ebeef1] py-2 text-[14px] text-[#353a44]'
        >
          <span className='min-w-0'>
            <span className='block truncate font-medium'>{p.email || p.name || p.description}</span>
            <span className='block truncate text-[12px] text-[#6a7383]'>{p.failure?.message}</span>
          </span>
          <span className='font-medium tabular-nums'>{usd(p.amountCents)}</span>
        </A>
      ))}
    </div>
  );
}

function TopWidget({ period }: WidgetProps): React.JSX.Element {
  const { live } = useDashboard();
  const { payments, customers } = flows.use((s) => ({ payments: s.payments, customers: s.customers }));
  const spend = new Map<string, number>();
  for (const p of payments) {
    if (p.at < period.from) break;
    if (p.live === live && p.status === 'succeeded' && p.customerId)
      spend.set(p.customerId, (spend.get(p.customerId) ?? 0) + p.amountCents - p.refundedCents);
  }
  const top = [...spend]
    .filter(([id]) => customers[id])
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  if (!top.length) return <Nothing>No customers have paid yet</Nothing>;
  return (
    <div className='pt-1'>
      {top.map(([id, cents]) => (
        <A
          key={id}
          to={`/customers/${id}`}
          className='flex items-center justify-between gap-3 border-b border-[#ebeef1] py-2 text-[14px] text-[#353a44]'
        >
          <span className='min-w-0'>
            <span className='block truncate font-medium'>{customers[id].name}</span>
            <span className='block truncate text-[12px] text-[#6a7383]'>{customers[id].email}</span>
          </span>
          <span className='font-medium tabular-nums'>{usd(cents)}</span>
        </A>
      ))}
    </div>
  );
}

const WIDGETS: Record<
  string,
  { title: string; to: string; field?: keyof DayTotal; view: (props: WidgetProps) => ReactNode }
> = {
  payments: { title: 'Payments', to: '/payments', view: (p) => <PaymentsWidget {...p} /> },
  gross: {
    title: 'Gross volume',
    to: '/reports',
    field: 'grossCents',
    view: (p) => <Volume {...p} field='grossCents' />
  },
  net: {
    title: 'Net volume from sales',
    to: '/reports',
    field: 'netCents',
    view: (p) => <Volume {...p} field='netCents' />
  },
  failed: { title: 'Failed payments', to: '/payments?status=failed', view: (p) => <FailedWidget {...p} /> },
  customers: {
    title: 'New customers',
    to: '/customers',
    field: 'customers',
    view: (p) => <Volume {...p} field='customers' money={false} />
  },
  top: { title: 'Top customers by spend', to: '/customers', view: (p) => <TopWidget {...p} /> },
  count: {
    title: 'Successful payments',
    to: '/payments?status=succeeded',
    field: 'payments',
    view: (p) => <Volume {...p} field='payments' money={false} />
  },
  refunds: {
    title: 'Refunds',
    to: '/payments?status=refunded',
    field: 'refundedCents',
    view: (p) => <Volume {...p} field='refundedCents' />
  }
};

function Notes(): React.JSX.Element | null {
  const { live, merchant } = useDashboard();
  const { disputes } = flows.use((s) => ({ disputes: s.disputes }));
  const open = disputes.filter((d) => d.live === live && d.status === 'needs_response');
  return (
    <>
      {merchant.status === 'new' && (
        <Banner
          tone='violet'
          title='Activate payments on your account'
          action={<A to='/account/onboarding'>Continue</A>}
        >
          Tell us about your business to start accepting live payments. Everything works in test mode until
          then.
        </Banner>
      )}
      {merchant.status === 'review' && (
        <Banner title='We’re reviewing your account' action={<A to='/account/status'>View status</A>}>
          We’ll email you as soon as you can accept live payments.
        </Banner>
      )}
      {merchant.status === 'question' && (
        <Banner
          tone='amber'
          title='We need more information about your business'
          action={<A to='/account/status'>Answer</A>}
        >
          {merchant.question}
        </Banner>
      )}
      {merchant.status === 'rejected' && (
        <Banner
          tone='red'
          title='We can’t support your business'
          action={<A to='/account/status'>View details</A>}
        >
          {merchant.rejection}
        </Banner>
      )}
      {merchant.hold && (
        <Banner
          tone='red'
          title={merchant.hold.charges ? 'Payments and payouts are paused' : 'Payouts are paused'}
          action={<A to='/account/status'>Review and resolve</A>}
        >
          {merchant.hold.reason}
        </Banner>
      )}
      {open.length > 0 && (
        <Banner
          tone='amber'
          title={`${open.length} ${open.length === 1 ? 'dispute needs' : 'disputes need'} a response`}
          action={<A to={open.length === 1 ? `/disputes/${open[0].id}` : '/disputes'}>Respond</A>}
        >
          The first response is due {day(Math.min(...open.map((d) => d.dueAt)))}.
        </Banner>
      )}
    </>
  );
}

type Grain = 'day' | 'week' | 'month';
const GRAINS: { id: Grain; label: string }[] = [
  { id: 'day', label: 'Daily' },
  { id: 'week', label: 'Weekly' },
  { id: 'month', label: 'Monthly' }
];

export default function Home(): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const now = useNow(MINUTE);
  const [range, setRange] = useState<RangeId>('7d');
  const [compare, setCompare] = useState(true);
  const [grain, setGrain] = useState<Grain>('day');
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<string[] | null>(null);
  const { widgets } = stripe.use((s) => ({ widgets: s.widgets }));
  flows.use((s) => ({ days: s.days }));
  const period = periodOf(range, grain, live, now, merchant.createdAt);
  const pick = (id: RangeId): void => {
    setRange(id);
    setGrain(defaultGrain(id));
  };
  return (
    <>
      <Notes />
      <Today />
      <div className='mb-3 flex items-center justify-between gap-3'>
        <h2 className='text-[28px] leading-9 font-bold text-[#353a44]'>Your overview</h2>
        <div className='flex gap-2'>
          <Button icon={<Plus size={14} />} onClick={() => setAdding(widgets)}>
            Add
          </Button>
          <Button
            icon={<Pencil size={13} />}
            onClick={() => setEditing(!editing)}
            kind={editing ? 'primary' : 'secondary'}
          >
            {editing ? 'Done' : 'Edit'}
          </Button>
        </div>
      </div>
      <div className='mb-7 flex flex-wrap gap-2'>
        <FilterChip label='Date range' value={RANGES.find((r) => r.id === range)!.label}>
          {(close) => (
            <div className='space-y-2.5'>
              {RANGES.map((r) => (
                <Radio
                  key={r.id}
                  name='range'
                  checked={r.id === range}
                  label={r.label}
                  onSelect={() => (pick(r.id), close())}
                />
              ))}
            </div>
          )}
        </FilterChip>
        <FilterChip value={GRAINS.find((g) => g.id === grain)!.label} width='w-40'>
          {(close) => (
            <div className='space-y-2.5'>
              {GRAINS.map((g) => (
                <Radio
                  key={g.id}
                  name='grain'
                  checked={g.id === grain}
                  label={g.label}
                  onSelect={() => (setGrain(g.id), close())}
                />
              ))}
            </div>
          )}
        </FilterChip>
        <FilterChip label='Compare' value={compare ? 'Previous period' : 'No comparison'}>
          {(close) => (
            <div className='space-y-2.5'>
              <Radio
                name='compare'
                checked={compare}
                label='Previous period'
                onSelect={() => (setCompare(true), close())}
              />
              <Radio
                name='compare'
                checked={!compare}
                label='No comparison'
                onSelect={() => (setCompare(false), close())}
              />
            </div>
          )}
        </FilterChip>
        <span className='self-center text-[12px] text-[#6a7383]'>
          {day(period.from)} – {day(period.to)}
        </span>
      </div>
      {widgets.length === 0 ? (
        <Empty title='Nothing here yet' action={<Button onClick={() => setAdding([])}>Add widgets</Button>}>
          Choose what you want to see first when you open the dashboard.
        </Empty>
      ) : (
        <div className='grid gap-x-14 gap-y-10 @2xl/page:grid-cols-2 @5xl/page:grid-cols-3'>
          {widgets.map((id) => {
            const widget = WIDGETS[id];
            return (
              widget && (
                <Card
                  key={id}
                  title={widget.title}
                  to={widget.to}
                  now={now}
                  delta={
                    widget.field &&
                    compare && (
                      <Delta value={change(period.sum[widget.field], period.previousSum[widget.field])} />
                    )
                  }
                  onRemove={
                    editing
                      ? () => stripe.set((s) => void (s.widgets = s.widgets.filter((w) => w !== id)))
                      : undefined
                  }
                >
                  {widget.view({ period, compare, now })}
                </Card>
              )
            );
          })}
        </div>
      )}
      <Modal
        open={!!adding}
        onClose={() => setAdding(null)}
        title='Add widgets'
        footer={
          <>
            <Button onClick={() => setAdding(null)}>Cancel</Button>
            <Button
              kind='primary'
              onClick={() => {
                stripe.set(
                  (s) =>
                    void (s.widgets = Object.keys(WIDGETS)
                      .filter((id) => adding?.includes(id))
                      .sort((a, b) => order(s.widgets, a) - order(s.widgets, b)))
                );
                setAdding(null);
              }}
            >
              Apply
            </Button>
          </>
        }
      >
        <div className='space-y-3 py-1'>
          {Object.entries(WIDGETS).map(([id, { title }]) => (
            <Checkbox
              key={id}
              label={title}
              checked={!!adding?.includes(id)}
              onChange={(on) =>
                setAdding((old) => (on ? [...(old ?? []), id] : (old ?? []).filter((x) => x !== id)))
              }
            />
          ))}
        </div>
      </Modal>
      {!live && merchant.status === 'active' && (
        <p className='mt-10 text-[13px] text-[#6a7383]'>
          You’re viewing test data.{' '}
          <button
            type='button'
            className='font-medium text-[#533afd]'
            onClick={() => stripe.set((s) => void (s.merchant!.liveView = true))}
          >
            Switch to live data
          </button>
        </p>
      )}
    </>
  );
}
const order = (list: string[], id: string): number => (list.includes(id) ? list.indexOf(id) : 99);
