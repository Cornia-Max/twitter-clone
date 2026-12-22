import { useMemo, useState } from 'react';
import cn from 'clsx';
import { ArrowDownToLine, Receipt } from 'lucide-react';
import { DAY, HOUR, MINUTE, useNow } from '@/kernel/clock';
import { toast } from '@/os/api';
import { BarChart } from '@/ui/charts';
import { duration } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { cloud, useCredits, usePayments, useReservations, useUsage } from '../../engine';
import { balanceText, dateOnly, dateTime, disputeNote, download, rate, skuName } from '../shared/labels';
import { usageOf } from '../shared/owners';
import { spendByResource, spendSeries, toCsv, totalCents } from '../shared/spend';
import {
  Button,
  CARD,
  Card,
  CHART_COLOURS,
  Fact,
  Field,
  Input,
  Modal,
  Note,
  Page,
  PAY,
  Tabs,
  Textarea,
  Toggle
} from './kit';
import { audit } from './state';
import type { SpendKind } from '../shared/spend';
import type { Payment } from '@/contracts/compute';
import type { PaySource } from '@/contracts/money';

const PRESETS = [10, 25, 50, 100, 500];
const KIND: Record<SpendKind, string> = { gpu: 'GPU', storage: 'Disk', network_volume: 'Network volume' };

function AddCredits(): React.JSX.Element {
  const onFile = useMethodOnFile('runpod');
  const [chosen, setChosen] = useState<PaySource | null>(null);
  const [amount, setAmount] = useState('25');
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  // Only cards are offered here: never charge something that is not on the screen.
  const source = chosen ?? (onFile && 'cardId' in onFile ? onFile : null);
  const pay = (): void => {
    const cents = Math.round(Number(amount) * 100);
    if (!source) return setResult({ ok: false, message: 'Choose a payment method.' });
    const answer = cloud.topUp(cents, source);
    if (!answer.ok) return setResult({ ok: false, message: answer.message });
    audit('Billing', 'Add Credits', usd(cents));
    setResult({ ok: true, message: `Payment received. ${usd(cents)} was added to your balance.` });
  };
  return (
    <Card className='grid grid-cols-1 gap-4 p-4'>
      <h2 className='text-sm font-medium text-neutral-100'>Add Credits</h2>
      <div className='flex flex-wrap gap-2'>
        {PRESETS.map((n) => (
          <button
            key={n}
            type='button'
            aria-pressed={amount === String(n)}
            onClick={() => setAmount(String(n))}
            className={cn(
              'h-9 flex-1 rounded-[5px] border px-3 text-sm',
              amount === String(n)
                ? 'border-violet-500 bg-(--rp-picked) text-neutral-50'
                : 'border-(--rp-edge) bg-(--rp-field) text-neutral-300 hover:border-(--rp-strong)'
            )}
          >
            ${n}
          </button>
        ))}
      </div>
      <Field label='Amount (USD)' hint='The minimum payment is $10.'>
        <Input
          name='amount'
          inputMode='decimal'
          value={amount}
          onChange={(e) => (setAmount(e.target.value.replace(/[^\d.]/g, '')), setResult(null))}
        />
      </Field>
      <PayWith
        value={source}
        onChange={(next) => (setChosen(next), setResult(null))}
        autoSelect
        allowAccounts={false}
        appearance={PAY}
        cardForm={{ appearance: CARD }}
      />
      {result && <Note tone={result.ok ? 'info' : 'error'}>{result.message}</Note>}
      <Button tone='primary' className='h-10!' disabled={!(Number(amount) > 0)} onClick={pay}>
        Pay {Number(amount) > 0 ? usd(Math.round(Number(amount) * 100)) : ''} with card
      </Button>
      <p className='text-xs text-neutral-500'>Credits are prepaid and not refundable.</p>
    </Card>
  );
}

function AutoPayCard(): React.JSX.Element {
  const { autoPay } = useCredits();
  const method = useMethodOnFile('runpod');
  const [threshold, setThreshold] = useState(String(autoPay.thresholdCents / 100));
  const [amount, setAmount] = useState(String(autoPay.amountCents / 100));
  const save = (enabled: boolean): void => {
    cloud.setAutoPay({
      enabled,
      thresholdCents: Math.round(Number(threshold) * 100) || 0,
      amountCents: Math.round(Number(amount) * 100) || 0
    });
    const saved = cloud.autoPay();
    setThreshold(String(saved.thresholdCents / 100));
    setAmount(String(saved.amountCents / 100));
    audit('Billing', enabled ? 'Update Auto-Pay' : 'Disable Auto-Pay', usd(saved.amountCents));
  };
  return (
    <Card className='grid grid-cols-1 gap-3 p-4'>
      <div className='flex items-center justify-between gap-3'>
        <h2 className='text-sm font-medium text-neutral-100'>Automatic Payments</h2>
        <Toggle label='Automatic payments' on={autoPay.enabled} disabled={!method} onChange={save} />
      </div>
      <p className='text-[13px] text-neutral-400'>
        {method
          ? 'Charges the payment method on file when your balance falls below the threshold.'
          : 'Add credits once to save a payment method, then turn this on.'}
      </p>
      <form
        className='grid grid-cols-2 items-end gap-3'
        onSubmit={(e) => (e.preventDefault(), save(autoPay.enabled), toast('Automatic payments saved'))}
      >
        <Field label='When below ($)'>
          <Input
            name='threshold'
            inputMode='decimal'
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
        </Field>
        <Field label='Add ($)'>
          <Input
            name='auto-amount'
            inputMode='decimal'
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Button type='submit' className='col-span-2' disabled={!method}>
          Save
        </Button>
      </form>
    </Card>
  );
}

function SpendLimit(): React.JSX.Element {
  const { spendLimitCents, limitRequested } = useCredits();
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = (): void => {
    const result = cloud.requestSpendLimit(Math.round(Number(wanted) * 100), reason);
    if (!result.ok) return setError(result.message);
    audit('Billing', 'Request Spend Limit', `$${wanted}/hr`);
    toast(result.message);
    setOpen(false);
  };
  return (
    <Card className='p-4'>
      <div className='flex items-center justify-between gap-3'>
        <div>
          <h2 className='text-sm font-medium text-neutral-100'>Spend Limit</h2>
          <p className='mt-0.5 text-[13px] text-neutral-400'>
            {rate(spendLimitCents)} per hour across all resources
            {limitRequested && '. Your request for more is being reviewed.'}
          </p>
        </div>
        <Button disabled={limitRequested} onClick={() => (setError(null), setOpen(true))}>
          {limitRequested ? 'Requested' : 'Request increase'}
        </Button>
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title='Request a higher spend limit'
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button tone='primary' onClick={send}>
              Send request
            </Button>
          </>
        }
      >
        <div className='grid grid-cols-1 gap-4'>
          <Field label='New limit ($ per hour)'>
            <Input
              name='limit'
              inputMode='decimal'
              value={wanted}
              onChange={(e) => setWanted(e.target.value)}
            />
          </Field>
          <Field label='What are you going to run?'>
            <Textarea name='reason' rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {error && <Note tone='error'>{error}</Note>}
        </div>
      </Modal>
    </Card>
  );
}

const RANGES = [
  ['24h', DAY, 'hour'],
  ['7d', 7 * DAY, 'day'],
  ['30d', 30 * DAY, 'day']
] as const;

const resourceType = (r: { kind: SpendKind; skuId?: string }): string =>
  r.kind === 'gpu' && r.skuId ? `GPU ${skuName(r.skuId)}` : KIND[r.kind];

function Explorer(): React.JSX.Element {
  const [picked, setPicked] = useState<(typeof RANGES)[number][0]>('24h');
  const [, span, bucket] = RANGES.find(([id]) => id === picked) ?? RANGES[0];
  const now = useNow(MINUTE);
  const to = Math.ceil(now / MINUTE) * MINUTE;
  const from = to - span;
  const all = useUsage({ from, to });
  const { records, rows, series, total } = useMemo(() => {
    const usage = usageOf(all, 'runpod');
    return {
      records: usage,
      rows: spendByResource(usage),
      series: spendSeries(usage, { from, to, bucket }),
      total: totalCents(usage)
    };
  }, [all, from, to, bucket]);
  return (
    <Card className={cn('grid min-w-0 gap-4 p-4', CHART_COLOURS)}>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div>
          <h2 className='text-sm font-medium text-neutral-100'>Spend Explorer</h2>
          <p className='text-2xl font-medium text-neutral-50 tabular-nums'>{usd(Math.round(total))}</p>
        </div>
        <div className='flex gap-2'>
          {RANGES.map(([id]) => (
            <Button
              key={id}
              small
              aria-pressed={id === picked}
              tone={id === picked ? 'primary' : 'secondary'}
              onClick={() => setPicked(id)}
            >
              {id}
            </Button>
          ))}
          <Button
            small
            aria-label='Export as CSV'
            disabled={!records.length}
            onClick={() =>
              download(
                `runpod-usage-${picked}.csv`,
                toCsv([
                  ['time', 'resource', 'id', 'type', 'gpu', 'seconds', 'amount_usd'],
                  ...records.map((u) => [
                    new Date(u.at).toISOString(),
                    u.resourceName,
                    u.resourceId,
                    KIND[u.kind],
                    u.skuId ? skuName(u.skuId) : '',
                    Math.round(u.seconds),
                    (u.cents / 100).toFixed(4)
                  ])
                ])
              )
            }
          >
            <ArrowDownToLine size={13} /> CSV
          </Button>
        </div>
      </div>
      <BarChart
        label='Spend over time'
        height={220}
        stacked
        xType='time'
        series={series.map((s) => ({
          name: KIND[s.kind],
          points: s.points.map((p) => ({ x: p.x, y: p.y / 100 }))
        }))}
        formatY={(y) => `$${y >= 10 ? y.toFixed(0) : y.toFixed(2)}`}
        empty={
          <p className='grid h-full place-items-center text-sm text-neutral-500'>No usage in this period.</p>
        }
      />
      {rows.length > 0 && (
        <div className='overflow-x-auto'>
          <table className='w-full text-left text-[13px]'>
            <thead className='text-xs text-neutral-500'>
              <tr>
                <th className='py-2 pr-3 font-normal'>Resource</th>
                <th className='hidden py-2 pr-3 font-normal @2xl:table-cell'>Type</th>
                <th className='py-2 pr-3 text-right font-normal'>Time</th>
                <th className='py-2 text-right font-normal'>Cost</th>
              </tr>
            </thead>
            <tbody className='tabular-nums'>
              {rows.map((r) => (
                <tr key={`${r.id}:${r.kind}`} className='border-t border-(--rp-line)'>
                  <td className='max-w-44 truncate py-2 pr-3 text-neutral-200' title={r.id}>
                    {r.name}
                    <span className='block text-xs text-neutral-500 @2xl:hidden'>{resourceType(r)}</span>
                  </td>
                  <td className='hidden py-2 pr-3 whitespace-nowrap text-neutral-400 @2xl:table-cell'>
                    {resourceType(r)}
                  </td>
                  <td className='py-2 pr-3 text-right whitespace-nowrap text-neutral-400'>
                    {duration(r.seconds * 1000)}
                  </td>
                  <td className='py-2 text-right'>
                    {r.cents < 1 ? rate(r.cents) : usd(Math.round(r.cents))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const PAYMENT: Record<Payment['kind'], string> = {
  top_up: 'Card payment',
  auto_pay: 'Automatic payment',
  sla_credit: 'Service credit',
  refund: 'Refund'
};

const receiptText = (p: Payment): string =>
  [
    'Runpod, Inc.',
    'Receipt (simulated payment)',
    '',
    `Receipt number  ${p.receiptNumber}`,
    `Date            ${dateTime(p.at)}`,
    `Description     Runpod credits, ${PAYMENT[p.kind].toLowerCase()}`,
    `Amount          ${usd(p.amountCents)}`,
    `Status          ${p.dispute?.status === 'reversed' ? 'charged back' : p.status}`
  ].join('\n');

function Payments(): React.JSX.Element {
  const payments = usePayments('runpod');
  const [all, setAll] = useState(false);
  const newest = [...payments].sort((a, b) => b.at - a.at);
  return (
    <Card className='p-4'>
      <h2 className='mb-1 text-sm font-medium text-neutral-100'>Transactions and Invoices</h2>
      {newest.length === 0 ? (
        <p className='py-6 text-center text-sm text-neutral-500'>Your payments will be listed here.</p>
      ) : (
        <ul className='divide-y divide-(--rp-line) text-[13px]'>
          {newest.slice(0, all ? undefined : 8).map((p) => (
            <li key={p.id} className='flex items-center gap-3 py-2.5'>
              <span className='min-w-0 flex-1'>
                <span className='block text-neutral-200'>{PAYMENT[p.kind]}</span>
                <span className='block truncate text-xs text-neutral-500'>
                  {dateTime(p.at)}
                  {p.message && `: ${p.message}`}
                </span>
                {p.dispute && <span className='block text-xs text-amber-400'>{disputeNote(p)}</span>}
              </span>
              <span
                className={cn(
                  'tabular-nums',
                  p.status === 'declined' ? 'text-red-400' : 'text-neutral-100',
                  p.dispute?.status === 'reversed' && 'line-through'
                )}
              >
                {p.status === 'declined' ? `${usd(p.amountCents)} declined` : `+${usd(p.amountCents)}`}
              </span>
              <button
                type='button'
                aria-label={`Download receipt ${p.receiptNumber}`}
                title='Download receipt'
                disabled={p.status === 'declined'}
                onClick={() => download(`runpod-receipt-${p.receiptNumber}.txt`, receiptText(p))}
                className='grid size-8 place-items-center rounded text-neutral-400 hover:text-neutral-50 disabled:invisible'
              >
                <Receipt size={15} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {newest.length > 8 && !all && (
        <Button small className='mt-2' onClick={() => setAll(true)}>
          Show all {newest.length}
        </Button>
      )}
    </Card>
  );
}

function Reservations(): React.JSX.Element | null {
  const mine = useReservations().filter((r) => r.provider === 'runpod');
  if (!mine.length) return null;
  return (
    <Card className='p-4'>
      <h2 className='mb-1 text-sm font-medium text-neutral-100'>Reserved GPUs</h2>
      {mine.map((r) => (
        <dl key={r.id} className='border-t border-(--rp-line) py-2 first:border-0'>
          <Fact label={`${r.gpuCount}x ${skuName(r.skuId)}`}>
            {r.status === 'paused' ? 'Paused: fee unpaid' : 'Active'}
          </Fact>
          <Fact label='Monthly fee'>
            {usd(r.monthlyCents)} ({Math.round(r.discount * 100)}% off)
          </Fact>
          <Fact label='Next fee'>{dateOnly(r.nextFeeAt)}</Fact>
          <Fact label='Ends'>{dateOnly(r.endsAt)}</Fact>
        </dl>
      ))}
    </Card>
  );
}

type Tab = 'overview' | 'usage';

export function Billing(): React.JSX.Element {
  const [tab, setTab] = useState<Tab>('overview');
  const now = useNow(MINUTE);
  const { balanceCents, burnRateCents, runsOutAt } = useCredits();
  return (
    <Page title='Billing'>
      <div className='mb-5 grid grid-cols-2 gap-3 @3xl:grid-cols-4'>
        {[
          ['Balance', balanceText(balanceCents)],
          ['Current spend', `${rate(burnRateCents)}/hr`],
          ['Per day at this rate', usd(Math.round(burnRateCents * 24))],
          [
            'Credits last',
            runsOutAt === null
              ? 'Nothing is billing'
              : runsOutAt <= now
                ? 'Empty'
                : runsOutAt - now > 400 * DAY
                  ? 'Over a year'
                  : duration(Math.max(HOUR / 60, runsOutAt - now))
          ]
        ].map(([label, value]) => (
          <Card key={label} className='p-3.5'>
            <p className='text-xs text-neutral-500'>{label}</p>
            <p className='mt-1 truncate text-lg font-medium text-neutral-50 tabular-nums'>{value}</p>
          </Card>
        ))}
      </div>
      <Tabs<Tab>
        className='mb-5'
        value={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Credits and payments' },
          { id: 'usage', label: 'Usage' }
        ]}
      />
      {tab === 'usage' ? (
        <Explorer />
      ) : (
        <div className='grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2'>
          <AddCredits />
          <div className='grid grid-cols-1 gap-4'>
            <AutoPayCard />
            <SpendLimit />
            <Reservations />
            <Payments />
          </div>
        </div>
      )}
    </Page>
  );
}
