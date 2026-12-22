import { useState } from 'react';
import { Landmark } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { balance, nextPayout, pendingByDay } from '../../engine/ledger';
import { flows } from '../../engine/state';
import { Badge, Button } from '../kit/controls';
import { dayTime, Money, PayoutBadge, utcDay } from '../kit/format';
import { Banner, Empty, PageHead, Panel, Table, Tabs } from '../kit/layout';
import { A } from '../kit/nav';
import { useBankLabel } from './bank';
import { downloadCsv } from './export';
import { useDashboard } from './live';
import { PayoutDialog } from './payout-dialog';
import type { LedgerEntry, Payout } from '../../engine/types';
import type { Column } from '../kit/layout';

const TYPES: Record<LedgerEntry['type'], string> = {
  charge: 'Charge',
  refund: 'Refund',
  adjustment: 'Adjustment',
  payout: 'Payout',
  stripe_fee: 'Stripe fee'
};
const entryLink = (e: LedgerEntry): string =>
  e.type === 'payout'
    ? `/payouts/${e.sourceId}`
    : e.sourceId.startsWith('du_')
      ? `/disputes/${e.sourceId}`
      : `/payments/${e.sourceId}`;
export const LEDGER_COLUMNS: Column<LedgerEntry>[] = [
  { head: 'Amount', cell: (e) => <Money cents={e.amountCents} /> },
  { head: 'Fee', cell: (e) => usd(e.feeCents), align: 'right', wide: true },
  { head: 'Total', cell: (e) => usd(e.netCents), align: 'right' },
  { head: 'Type', cell: (e) => <Badge>{TYPES[e.type]}</Badge> },
  { head: 'Description', cell: (e) => e.description, wide: true, className: 'max-w-[190px]!' },
  { head: 'Created', cell: (e) => dayTime(e.at), align: 'right', className: 'whitespace-nowrap' }
];

export default function Balances({
  tab = 'Overview'
}: {
  tab?: 'Overview' | 'Payouts' | 'All activity';
}): React.JSX.Element {
  const { live, merchant } = useDashboard();
  const now = useNow(60_000);
  const { payouts, ledger } = flows.use((s) => ({ payouts: s.payouts, ledger: s.ledger }));
  const [view, setView] = useState(tab);
  const [paying, setPaying] = useState(false);
  const bank = useBankLabel(live ? merchant.activation.bankAccountId : undefined);
  const money = balance(live, now);
  const next = live ? nextPayout(now) : null;
  const pending = pendingByDay(live, now);
  const mine = payouts.filter((p) => p.live === live);
  const entries = ledger.filter((e) => e.live === live);
  const parts = [
    { label: 'Available', cents: Math.max(0, money.availableCents), color: '#675dff' },
    { label: 'Pending', cents: Math.max(0, money.pendingCents), color: '#3babfd' }
  ];
  const total = parts.reduce((sum, p) => sum + p.cents, 0);
  const schedule = {
    daily: `Automatic, daily, on a ${merchant.delayDays} day rolling basis`,
    weekly: `Automatic, every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][merchant.payout.weekday]}`,
    monthly: `Automatic, monthly on day ${merchant.payout.monthday}`,
    manual: 'Manual'
  }[merchant.payout.interval];

  const PAYOUTS: Column<Payout>[] = [
    { head: 'Amount', cell: (p) => <Money cents={p.amountCents} /> },
    { head: '', cell: (p) => <PayoutBadge payout={p} /> },
    { head: 'Bank account', cell: (p) => `${p.bankName} •••• ${p.bankLast4}`, wide: true },
    { head: 'Initiated', cell: (p) => utcDay(p.createdAt), wide: true },
    { head: 'Arrive by', cell: (p) => utcDay(p.arrivesAt), align: 'right', className: 'whitespace-nowrap' }
  ];
  return (
    <>
      <PageHead
        title='Balances'
        actions={
          <>
            <A
              to='/settings/payouts'
              className='inline-flex h-7 items-center rounded-md bg-white px-2 text-[14px] font-semibold text-[#353a44] shadow-[0_0_0_1px_#d8dee4,0_1px_2px_#00000014] hover:bg-[#f5f6f8]'
            >
              Manage payouts
            </A>
            <Button
              kind='primary'
              disabled={money.availableCents < 100 || (live && !!merchant.hold?.payouts)}
              onClick={() => setPaying(true)}
            >
              Pay out
            </Button>
          </>
        }
      />
      {merchant.hold?.payouts && live && (
        <Banner tone='red' title='Payouts are paused' action={<A to='/account/status'>Review and resolve</A>}>
          {merchant.hold.reason}
        </Banner>
      )}
      <Tabs tabs={['Overview', 'Payouts', 'All activity']} value={view} onChange={setView} />
      {view === 'Overview' && (
        <div className='grid gap-x-12 @4xl/page:grid-cols-[1fr_300px]'>
          <div className='min-w-0'>
            <Panel title='Balance summary'>
              <div className='pt-4'>
                <p className='text-[28px] leading-9 font-bold text-[#1a1b25] tabular-nums'>
                  {usd(money.totalCents)}
                </p>
                <div className='mt-3 mb-2 flex h-2.5 gap-px overflow-hidden rounded-full bg-[#ebeef1]'>
                  {total > 0 &&
                    parts.map(
                      (p) =>
                        p.cents > 0 && (
                          <span
                            key={p.label}
                            style={{ width: `${(p.cents / total) * 100}%`, background: p.color }}
                          />
                        )
                    )}
                </div>
                {[
                  {
                    label: 'Incoming',
                    detail: 'Estimated future payments still settling',
                    cents: money.pendingCents,
                    color: '#3babfd'
                  },
                  {
                    label: 'Available',
                    detail: 'Ready to pay out',
                    cents: money.availableCents,
                    color: '#675dff'
                  },
                  {
                    label: 'On the way to your bank',
                    detail: bank,
                    cents: money.inTransitCents,
                    color: '#c1c9d2'
                  }
                ].map((row) => (
                  <div
                    key={row.label}
                    className='flex items-center gap-3 border-b border-[#ebeef1] py-3 text-[14px]'
                  >
                    <span className='size-3 rounded-full' style={{ background: row.color }} />
                    <span className='min-w-0 flex-1'>
                      <span className='block font-medium'>{row.label}</span>
                      <span className='block truncate text-[13px] text-[#6a7383]'>{row.detail}</span>
                    </span>
                    <span className='font-semibold tabular-nums'>{usd(row.cents)}</span>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel
              title='Recent activity'
              actions={
                <Button kind='plain' onClick={() => setView('All activity')}>
                  View all
                </Button>
              }
            >
              <Table
                rows={entries.slice(0, 8)}
                columns={LEDGER_COLUMNS}
                to={entryLink}
                empty={<p className='py-6 text-[14px] text-[#6a7383]'>No activity yet.</p>}
              />
            </Panel>
          </div>
          <aside>
            <Panel title='Payout schedule'>
              <p className='pt-3 text-[14px] leading-5'>{schedule}</p>
              <p className='mt-1 text-[14px] leading-5 text-[#596171]'>
                {next
                  ? `Next payout: ${usd(next.amountCents)}, expected ${utcDay(next.at)}`
                  : live
                    ? 'No payout is scheduled.'
                    : 'Test payouts can be made by hand.'}
              </p>
              <p className='mt-3 flex items-center gap-2 text-[14px]'>
                <Landmark size={16} className='text-[#6a7383]' />
                {bank}
              </p>
            </Panel>
            {pending.length > 0 && (
              <Panel title='Upcoming'>
                {pending.slice(0, 7).map((p) => (
                  <p key={p.at} className='flex justify-between border-b border-[#ebeef1] py-2 text-[14px]'>
                    <span className='text-[#596171]'>Available {utcDay(p.at)}</span>
                    <span className='font-medium tabular-nums'>{usd(p.amountCents)}</span>
                  </p>
                ))}
              </Panel>
            )}
          </aside>
        </div>
      )}
      {view === 'Payouts' && (
        <Table
          rows={mine}
          columns={PAYOUTS}
          to={(p) => `/payouts/${p.id}`}
          empty={
            <Empty title='No payouts yet'>
              {live
                ? 'Your first payout is usually initiated 7 days after your first successful live payment. After that, payouts follow your schedule.'
                : 'Test payouts that you create show up here.'}
            </Empty>
          }
        />
      )}
      {view === 'All activity' && (
        <>
          <div className='mb-2 flex justify-end'>
            <Button
              disabled={!entries.length}
              onClick={() =>
                downloadCsv('balance_history', [
                  [
                    'id',
                    'Type',
                    'Source',
                    'Amount',
                    'Fee',
                    'Net',
                    'Currency',
                    'Created (UTC)',
                    'Available On (UTC)',
                    'Description'
                  ],
                  ...entries.map((e) => [
                    e.id,
                    e.type,
                    e.sourceId,
                    e.amountCents / 100,
                    e.feeCents / 100,
                    e.netCents / 100,
                    'usd',
                    new Date(e.at).toISOString(),
                    new Date(e.availableAt).toISOString(),
                    e.description
                  ])
                ])
              }
            >
              Export
            </Button>
          </div>
          <Table
            rows={entries}
            columns={LEDGER_COLUMNS}
            to={entryLink}
            empty={
              <Empty title='No activity yet'>
                Payments, refunds, fees and payouts change your balance and are listed here.
              </Empty>
            }
          />
        </>
      )}
      {paying && <PayoutDialog live={live} bank={bank} onClose={() => setPaying(false)} />}
    </>
  );
}
