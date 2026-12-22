import { useState } from 'react';
import cn from 'clsx';
import { TriangleAlert } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { compact } from '@/ui/format';
import { change, defaultGrain, periodOf } from '../../engine/period';
import { dayKey } from '../../engine/ledger';
import { emptyDay, flows, stripe } from '../../engine/state';
import { day } from '../kit/format';
import { useNav } from '../kit/nav';
import { useDashboard } from '../dashboard/live';
import { AppTab } from './frame';
import { GREEN, PILL, TabBar } from './parts';
import type { RangeId } from '../../engine/period';
import type { DayTotal } from '../../engine/state';

const RANGE = {
  '1W': '7d',
  '4W': '4w',
  '1Y': '12m',
  MTD: 'mtd',
  QTD: 'qtd',
  YTD: 'ytd',
  ALL: 'all'
} as const satisfies Record<string, RangeId>;
type RangeTab = keyof typeof RANGE;
const TABS = Object.keys(RANGE) as RangeTab[];
const short = (cents: number): string =>
  Math.abs(cents) >= 100_000 ? `$${compact(cents / 100)}` : usd(cents);
const CHARTS: { title: string; field: keyof DayTotal; money: boolean }[] = [
  { title: 'Gross volume', field: 'grossCents', money: true },
  { title: 'Net volume', field: 'netCents', money: true },
  { title: 'Payments', field: 'payments', money: false },
  { title: 'New customers', field: 'customers', money: false }
];

function Lines({
  now,
  before,
  label
}: {
  now: number[];
  before: number[];
  label: string;
}): React.JSX.Element {
  const top = Math.max(1, ...now, ...before);
  const low = Math.min(...now, ...before) * 0.9;
  const step = 100 / Math.max(1, now.length - 1);
  const points = (row: number[]): string =>
    row.map((y, i) => `${i * step},${96 - ((y - low) / (top - low)) * 92}`).join(' ');
  return (
    <svg
      viewBox='0 0 100 100'
      preserveAspectRatio='none'
      role='img'
      aria-label={label}
      className='mt-4 h-[104px] w-full overflow-visible'
    >
      <polyline
        points={points(before.slice(0, now.length))}
        fill='none'
        stroke='#c0c8d2'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        strokeLinejoin='round'
      />
      <polyline
        points={points(now)}
        fill='none'
        stroke='#635bff'
        strokeWidth={2}
        vectorEffect='non-scaling-stroke'
        strokeLinejoin='round'
      />
    </svg>
  );
}

export default function AppHome(): React.JSX.Element {
  const now = useNow(MINUTE);
  const { live, merchant } = useDashboard();
  const { go } = useNav();
  const { days, disputes, payments } = flows.use((s) => ({
    days: s.days,
    disputes: s.disputes,
    payments: s.payments
  }));
  const { notices } = stripe.use((s) => ({ notices: s.notices }));
  const [tab, setTab] = useState<RangeTab>('4W');
  const range = RANGE[tab];
  const first = payments.length ? Math.min(merchant.createdAt, payments.at(-1)!.at) : merchant.createdAt;
  const period = periodOf(range, defaultGrain(range), live, now, first);
  const today = days[dayKey(now, live)] ?? emptyDay();
  const waiting = Object.values(disputes).filter(
    (d) => d.live === live && d.status === 'needs_response'
  ).length;
  const alert =
    merchant.hold && live
      ? { text: 'There are required actions for your account.', to: '/account/status' }
      : waiting
        ? { text: `${waiting} dispute${waiting > 1 ? 's need' : ' needs'} a response`, to: '/disputes' }
        : merchant.status !== 'active'
          ? {
              text:
                merchant.status === 'review'
                  ? 'We’re reviewing your account.'
                  : 'Activate your account to accept live payments.',
              to: '/account/onboarding'
            }
          : null;
  return (
    <AppTab>
      <p className='px-4 pt-1 text-[15px]'>
        <span className='font-medium'>Today</span> <span className='text-[#687385]'>{day(now)}</span>
      </p>
      <div className='mt-3 mb-3 grid grid-cols-3 px-4'>
        {(
          [
            [short(today.grossCents), 'Gross volume'],
            [today.payments.toLocaleString('en-US'), 'Payments'],
            [today.customers.toLocaleString('en-US'), 'Customers']
          ] as const
        ).map(([value, label], i) => (
          <div key={label} className={cn(i > 0 && 'border-l border-[#d8dee4] pl-3.5')}>
            <p className='text-[17px] leading-6 font-medium tabular-nums'>{value}</p>
            <p className='text-[13px] leading-5 text-[#596171]'>{label}</p>
          </div>
        ))}
      </div>
      <div className='sticky top-0 z-10 bg-white'>
        <TabBar compact tabs={TABS} value={tab} onChange={setTab} />
      </div>
      {alert && (
        <button
          type='button'
          onClick={() => go(alert.to)}
          className='mx-4 mt-4 flex w-[calc(100%-32px)] items-center gap-3 rounded-lg bg-[#fcedb9]/60 px-3.5 py-3 text-left text-[14px] font-medium text-[#983705]'
        >
          <TriangleAlert size={18} className='shrink-0' />
          {alert.text}
        </button>
      )}
      {CHARTS.map(({ title, field, money }) => {
        const sum = period.sum[field];
        const before = period.previousSum[field];
        const delta = change(sum, before);
        const show = (n: number): string => (money ? short(n) : n.toLocaleString('en-US'));
        return (
          <section key={title} className='border-b border-[#ebeef1] px-4 pt-6 pb-7'>
            <div className='flex items-start justify-between'>
              <h2 className='text-[15px] leading-6 font-medium'>{title}</h2>
              {delta !== null && (
                <span className={cn(PILL, delta >= 0 ? GREEN : 'bg-[#ffe7f2] text-[#b3093c]')}>
                  {delta > 0 ? '+' : ''}
                  {delta.toFixed(1)}%
                </span>
              )}
            </div>
            <div className='mt-0.5 flex items-start justify-between tabular-nums'>
              <div>
                <p className='text-[21px] leading-7 font-medium text-[#635bff]'>{show(sum)}</p>
                <p className='text-[13px] text-[#596171]'>{day(period.from)} - Today</p>
              </div>
              {before > 0 && (
                <div className='text-right'>
                  <p className='text-[19px] leading-7 font-medium text-[#687385]'>{show(before)}</p>
                  <p className='text-[13px] text-[#687385]'>
                    {day(period.previousFrom)} - {day(period.from - DAY)}
                  </p>
                </div>
              )}
            </div>
            <Lines
              label={title}
              now={period.buckets.map((b) => b.total[field])}
              before={period.previous.map((b) => b.total[field])}
            />
          </section>
        );
      })}
      {notices.length > 0 && (
        <section className='px-4 pt-6 pb-8'>
          <h2 className='mb-1 text-[17px] font-medium'>Notifications</h2>
          {notices.slice(0, 5).map((n) => (
            <button
              key={n.id}
              type='button'
              onClick={() => go(n.path)}
              className='block w-full border-b border-[#ebeef1] py-3 text-left last:border-0'
            >
              <span className='block text-[15px] font-medium'>{n.title}</span>
              <span className='line-clamp-2 text-[14px] text-[#687385]'>{n.body}</span>
            </button>
          ))}
        </section>
      )}
    </AppTab>
  );
}
