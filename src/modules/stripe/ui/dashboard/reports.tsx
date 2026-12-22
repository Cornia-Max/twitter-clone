import { useMemo, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { DAY, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { flows } from '../../engine/state';
import { Button, Select } from '../kit/controls';
import { day, dayTime } from '../kit/format';
import { PageHead, Tabs } from '../kit/layout';
import { downloadCsv } from './export';
import { useDashboard } from './live';
import type { LedgerEntry } from '../../engine/types';

const GROUPS: { label: string; type: LedgerEntry['type'] }[] = [
  { label: 'Charges', type: 'charge' },
  { label: 'Refunds', type: 'refund' },
  { label: 'Disputes and adjustments', type: 'adjustment' },
  { label: 'Stripe fees', type: 'stripe_fee' }
];
const sum = (rows: LedgerEntry[], key: 'amountCents' | 'feeCents' | 'netCents'): number =>
  rows.reduce((n, r) => n + r[key], 0);

/** Months from now back to the first entry, plus the last 7 and 30 days. */
function choices(now: number, first: number): { value: string; label: string; from: number; to: number }[] {
  const list = [
    { value: '30', label: 'Last 30 days', from: now - 30 * DAY, to: now },
    { value: '7', label: 'Last 7 days', from: now - 7 * DAY, to: now }
  ];
  const d = new Date(now);
  for (let i = 0; i < 12; i++) {
    const from = new Date(d.getFullYear(), d.getMonth() - i, 1).getTime();
    const to = Math.min(now, new Date(d.getFullYear(), d.getMonth() - i + 1, 1).getTime());
    if (to < first) break;
    list.push({
      value: `m${i}`,
      label: new Date(from).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      from,
      to
    });
  }
  return list;
}

const Line = ({
  label,
  values,
  bold
}: {
  label: string;
  values: (number | string)[];
  bold?: boolean;
}): React.JSX.Element => (
  <tr className={`border-b border-[#ebeef1] ${bold ? 'font-bold' : ''}`}>
    <td className='py-2.5 pr-2'>{label}</td>
    {values.map((v, i) => (
      <td key={i} className='py-2.5 pl-3 text-right tabular-nums'>
        {typeof v === 'number' ? usd(v) : v}
      </td>
    ))}
  </tr>
);

export default function Reports(): React.JSX.Element {
  const now = useNow(60_000);
  const { live } = useDashboard();
  const { ledger, settled } = flows.use((s) => ({ ledger: s.ledger, settled: s.settled }));
  const [tab, setTab] = useState<'Balance summary' | 'Payout reconciliation' | 'Fees'>('Balance summary');
  const [span, setSpan] = useState('30');
  const entries = useMemo(() => ledger.filter((e) => e.live === live), [ledger, live]);
  const spans = choices(now, entries.at(-1)?.at ?? now);
  const { from, to } = spans.find((s) => s.value === span) ?? spans[0];
  const inside = entries.filter((e) => e.at >= from && e.at < to);
  const before =
    settled[live ? 'live' : 'test'] +
    sum(
      entries.filter((e) => e.at < from),
      'netCents'
    );
  const sales = inside.filter((e) => e.type !== 'payout');
  const payouts = inside.filter((e) => e.type === 'payout');
  return (
    <>
      <PageHead
        title='Reports'
        actions={
          <>
            <span className='w-44'>
              <Select aria-label='Period' value={span} onChange={setSpan} options={spans} className='h-7' />
            </span>
            <Button
              icon={<ArrowUpRight size={14} />}
              disabled={!inside.length}
              onClick={() =>
                downloadCsv('balance_activity', [
                  [
                    'balance_transaction_id',
                    'created_utc',
                    'available_on_utc',
                    'currency',
                    'gross',
                    'fee',
                    'net',
                    'reporting_category',
                    'source_id',
                    'description'
                  ],
                  ...inside.map((e) => [
                    e.id,
                    new Date(e.at).toISOString(),
                    new Date(e.availableAt).toISOString(),
                    'usd',
                    e.amountCents / 100,
                    e.feeCents / 100,
                    e.netCents / 100,
                    e.type,
                    e.sourceId,
                    e.description
                  ])
                ])
              }
            >
              Download
            </Button>
          </>
        }
      />
      <Tabs tabs={['Balance summary', 'Payout reconciliation', 'Fees']} value={tab} onChange={setTab} />
      <p className='mb-4 text-[14px] text-[#596171]'>
        {day(from, true)} to {day(to, true)}, USD
      </p>
      {tab === 'Balance summary' && (
        <>
          <table className='mb-8 w-full text-[14px]'>
            <tbody>
              <Line label={`Starting balance (${day(from)})`} values={[before]} />
              <Line label='Account activity before fees' values={[sum(sales, 'amountCents')]} />
              <Line label='Less fees' values={[-sum(sales, 'feeCents')]} />
              <Line label='Total payouts' values={[sum(payouts, 'netCents')]} />
              <Line bold label={`Ending balance (${day(to)})`} values={[before + sum(inside, 'netCents')]} />
            </tbody>
          </table>
          <h2 className='mb-1 text-[16px] font-bold'>Balance change from activity</h2>
          <table className='w-full text-[14px]'>
            <thead>
              <tr className='border-b border-[#d8dee4] text-[12px]'>
                <th className='py-2 text-left font-semibold'>Category</th>
                {['Count', 'Gross', 'Fees', 'Net'].map((h) => (
                  <th key={h} className='py-2 pl-3 text-right font-semibold'>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {GROUPS.map(({ label, type }) => {
                const rows = sales.filter((e) => e.type === type);
                return (
                  <Line
                    key={type}
                    label={label}
                    values={[
                      rows.length.toLocaleString('en-US'),
                      sum(rows, 'amountCents'),
                      sum(rows, 'feeCents'),
                      sum(rows, 'netCents')
                    ]}
                  />
                );
              })}
              <Line
                bold
                label='Total'
                values={[
                  sales.length.toLocaleString('en-US'),
                  sum(sales, 'amountCents'),
                  sum(sales, 'feeCents'),
                  sum(sales, 'netCents')
                ]}
              />
            </tbody>
          </table>
        </>
      )}
      {tab === 'Payout reconciliation' && (
        <table className='w-full text-[14px]'>
          <tbody>
            {payouts.map((p) => (
              <Line key={p.id} label={`${p.description} · ${dayTime(p.at)}`} values={[-p.amountCents]} />
            ))}
            <Line bold label={`${payouts.length} payouts`} values={[-sum(payouts, 'amountCents')]} />
          </tbody>
        </table>
      )}
      {tab === 'Fees' && (
        <table className='w-full text-[14px]'>
          <tbody>
            <Line
              label='Payment processing'
              values={[
                sum(
                  sales.filter((e) => e.type === 'charge'),
                  'feeCents'
                )
              ]}
            />
            <Line
              label='Disputes'
              values={[
                sum(
                  sales.filter((e) => e.type === 'adjustment'),
                  'feeCents'
                )
              ]}
            />
            <Line
              label='Instant payouts and other'
              values={[
                sum(
                  sales.filter((e) => e.type === 'stripe_fee'),
                  'feeCents'
                ) -
                  sum(
                    sales.filter((e) => e.type === 'stripe_fee'),
                    'amountCents'
                  )
              ]}
            />
            <Line
              bold
              label='Total fees'
              values={[
                sum(sales, 'feeCents') -
                  sum(
                    sales.filter((e) => e.type === 'stripe_fee'),
                    'amountCents'
                  )
              ]}
            />
          </tbody>
        </table>
      )}
    </>
  );
}
