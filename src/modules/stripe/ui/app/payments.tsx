import { useState } from 'react';
import { DAY, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { Menu } from '@/ui/menu';
import { invoiceTotal } from '../../engine/api-objects';
import { flows, stripe } from '../../engine/state';
import { day, InvoiceBadge, PaymentBadge, paymentState, priceLabel, SubscriptionBadge } from '../kit/format';
import { parsePath, useNav } from '../kit/nav';
import { useDashboard } from '../dashboard/live';
import { AppTab } from './frame';
import { atTime, More, None, Row, TabBar } from './parts';

const TABS = ['Payments', 'Invoices', 'Subscriptions'] as const;
type Tab = (typeof TABS)[number];
const AGES: [string, number][] = [
  ['Any time', Infinity],
  ['Today', 1],
  ['Last 7 days', 7],
  ['Last 4 weeks', 28],
  ['Last 3 months', 90]
];

export default function AppPayments(): React.JSX.Element {
  const { live } = useDashboard();
  const { path, go } = useNav();
  const now = useNow(60_000);
  const section = parsePath(path).parts[0];
  const tab: Tab =
    section === 'invoices' ? 'Invoices' : section === 'subscriptions' ? 'Subscriptions' : 'Payments';
  const { payments, invoices, subscriptions, customers } = flows.use((s) => ({
    payments: s.payments,
    invoices: s.invoices,
    subscriptions: s.subscriptions,
    customers: s.customers
  }));
  const { prices } = stripe.use((s) => ({ prices: s.prices }));
  const [status, setStatus] = useState('');
  const [age, setAge] = useState(AGES[0]);
  const [shown, setShown] = useState(25);
  const since = now - age[1] * DAY;
  const mine = payments.filter((p) => p.live === live && p.at >= since);
  const states = [
    ...new Set(payments.filter((p) => p.live === live).map((p) => paymentState(p).label))
  ].sort();
  const rows = status ? mine.filter((p) => paymentState(p).label === status) : mine;
  const bills = Object.values(invoices)
    .filter((i) => i.live === live && !i.subscriptionId)
    .sort((a, b) => b.createdAt - a.createdAt);
  const plans = Object.values(subscriptions)
    .filter((s) => s.live === live)
    .sort((a, b) => b.startedAt - a.startedAt);
  const chip = (on: boolean): string =>
    `h-8 rounded-full px-3.5 text-[14px] font-medium shadow-[inset_0_0_0_1px_#d8dee4] ${on ? 'text-[#635bff]' : 'text-[#596171]'}`;
  const who = (id: string): string => customers[id]?.email || customers[id]?.name || 'Deleted customer';
  const count = tab === 'Payments' ? rows.length : tab === 'Invoices' ? bills.length : plans.length;
  return (
    <AppTab
      title='Payments'
      under={
        <TabBar
          tabs={TABS}
          value={tab}
          onChange={(t) => (setShown(25), go(`/${t.toLowerCase()}`, { replace: true }))}
        />
      }
    >
      <div className='px-4'>
        {tab === 'Payments' && (
          <div className='flex gap-2 pt-4 pb-1'>
            <Menu
              align='start'
              trigger={
                <button type='button' className={chip(!!status)}>
                  {status || 'Status'}
                </button>
              }
              items={[
                { label: 'All', checked: !status, onSelect: () => setStatus('') },
                ...states.map((s) => ({ label: s, checked: s === status, onSelect: () => setStatus(s) }))
              ]}
            />
            <Menu
              align='start'
              trigger={
                <button type='button' className={chip(age[1] !== Infinity)}>
                  {age[1] === Infinity ? 'Created' : age[0]}
                </button>
              }
              items={AGES.map((a) => ({ label: a[0], checked: a[0] === age[0], onSelect: () => setAge(a) }))}
            />
          </div>
        )}
        {tab === 'Payments' &&
          rows.slice(0, shown).map((p) => (
            <Row key={p.id} onClick={() => go(`/payments/${p.id}`)}>
              <span className='flex items-center gap-2 text-[16px] leading-6 font-medium tabular-nums'>
                {usd(p.amountCents)} <PaymentBadge payment={p} />
              </span>
              <span className='block truncate text-[15px] leading-6 text-[#596171]'>
                {p.email || p.description}
              </span>
              <span className='block truncate font-mono text-[13.5px] leading-6 text-[#596171]'>{p.id}</span>
              <span className='block text-[14px] leading-6 text-[#596171]'>{atTime(p.at)}</span>
            </Row>
          ))}
        {tab === 'Invoices' &&
          bills.slice(0, shown).map((i) => (
            <Row key={i.id} onClick={() => go(`/invoices/${i.id}`)}>
              <span className='flex items-center gap-2 text-[16px] leading-6 font-medium tabular-nums'>
                {usd(invoiceTotal(i))} <InvoiceBadge invoice={i} />
              </span>
              <span className='block truncate text-[15px] leading-6 text-[#596171]'>{who(i.customerId)}</span>
              <span className='block font-mono text-[13.5px] leading-6 text-[#596171]'>
                {i.number || 'Draft'}
              </span>
              <span className='block text-[14px] leading-6 text-[#596171]'>
                {i.dueAt ? `Due ${day(i.dueAt)}` : atTime(i.createdAt)}
              </span>
            </Row>
          ))}
        {tab === 'Subscriptions' &&
          plans.slice(0, shown).map((s) => (
            <Row key={s.id} onClick={() => go(`/subscriptions/${s.id}`)}>
              <span className='flex items-center gap-2 text-[16px] leading-6 font-medium'>
                <span className='truncate'>{who(s.customerId)}</span> <SubscriptionBadge row={s} />
              </span>
              <span className='block text-[15px] leading-6 text-[#596171]'>
                {prices[s.priceId] ? priceLabel(prices[s.priceId]) : 'Removed price'}
              </span>
              <span className='block text-[14px] leading-6 text-[#596171]'>Since {day(s.startedAt)}</span>
            </Row>
          ))}
        {count === 0 && (
          <None>
            {status || age[1] !== Infinity
              ? 'Nothing matches these filters.'
              : `You have no ${tab.toLowerCase()} yet.`}
          </None>
        )}
        <More hidden={count - shown} onClick={() => setShown(shown + 40)} />
      </div>
    </AppTab>
  );
}
