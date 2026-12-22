import { useState } from 'react';
import cn from 'clsx';
import { ArrowDownToLine } from 'lucide-react';
import { DAY, MINUTE, useNow } from '@/kernel/clock';
import { duration } from '@/ui/format';
import { PayWith } from '@/ui/pay-with';
import { useMethodOnFile } from '@/world/methods';
import { usd } from '@/world/money';
import { cloud, useCredits, usePayments, useUsage } from '../../engine';
import { balanceText, dateTime, disputeNote, download, rate, skuName } from '../shared/labels';
import { useHeld } from '../shared/held';
import { usageOf } from '../shared/owners';
import { spendByResource, toCsv, totalCents } from '../shared/spend';
import { Button, CARD, Field, Input, Modal, Note, Panel, PAY, Switch } from './kit';
import type { PaySource } from '@/contracts/money';

function AddCredit({ onClose }: { onClose: () => void }): React.JSX.Element {
  const onFile = useMethodOnFile('vast');
  const [chosen, setChosen] = useState<PaySource | null>(null);
  const [amount, setAmount] = useState('20');
  const [error, setError] = useState<string | null>(null);
  // Only cards are offered here: never charge something that is not on the screen.
  const source = chosen ?? (onFile && 'cardId' in onFile ? onFile : null);
  const pay = (): void => {
    if (!source) return setError('Choose a card.');
    const result = cloud.topUp(Math.round(Number(amount) * 100), source, 'vast');
    if (!result.ok) return setError(result.message);
    onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title='Add Credit'
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button tone='primary' disabled={!(Number(amount) > 0)} onClick={pay}>
            Add {Number(amount) > 0 ? usd(Math.round(Number(amount) * 100)) : ''}
          </Button>
        </>
      }
    >
      <div className='grid grid-cols-1 gap-4'>
        <Field label='Amount ($)' hint='The minimum is $5.'>
          <Input
            name='amount'
            inputMode='decimal'
            value={amount}
            onChange={(e) => (setAmount(e.target.value.replace(/[^\d.]/g, '')), setError(null))}
          />
        </Field>
        <PayWith
          value={source}
          onChange={(next) => (setChosen(next), setError(null))}
          autoSelect
          allowAccounts={false}
          appearance={PAY}
          cardForm={{ appearance: CARD }}
        />
        {error && <Note tone='error'>{error}</Note>}
      </div>
    </Modal>
  );
}

export function VastBilling(): React.JSX.Element {
  const now = useNow(MINUTE);
  const { balanceCents, burnRateCents, runsOutAt, autoPay } = useCredits('vast');
  const method = useMethodOnFile('vast');
  const held = useHeld('vast');
  const payments = [...usePayments('vast')].sort((a, b) => b.at - a.at);
  const [adding, setAdding] = useState(false);
  const [threshold, setThreshold] = useState(String(autoPay.thresholdCents / 100));
  const [amount, setAmount] = useState(String(autoPay.amountCents / 100));
  const to = Math.ceil(now / MINUTE) * MINUTE;
  const usage = usageOf(useUsage({ from: to - 30 * DAY, to }), 'vast');
  const rows = spendByResource(usage);
  const save = (enabled: boolean): void => {
    cloud.setAutoPay(
      {
        enabled,
        thresholdCents: Math.round(Number(threshold) * 100) || 0,
        amountCents: Math.round(Number(amount) * 100) || 0
      },
      'vast'
    );
    const saved = cloud.autoPay('vast');
    setThreshold(String(saved.thresholdCents / 100));
    setAmount(String(saved.amountCents / 100));
  };
  return (
    <div className='mx-auto grid max-w-[1000px] grid-cols-1 items-start gap-4 px-4 py-5 @3xl:grid-cols-2 @3xl:px-6'>
      <Panel className='p-5'>
        <h2 className='text-sm text-neutral-600'>Current credit</h2>
        <p className='text-4xl font-light tabular-nums'>{balanceText(balanceCents)}</p>
        <p className='mt-1 mb-4 text-[13px] text-neutral-600'>
          {burnRateCents > 0
            ? `Spending ${rate(burnRateCents)}/hr${runsOutAt ? `, lasts ${duration(Math.max(0, runsOutAt - now))}` : ''}`
            : 'Nothing is running'}
        </p>
        <Button tone='primary' onClick={() => setAdding(true)}>
          Add Credit
        </Button>
      </Panel>
      <Panel className='grid grid-cols-1 gap-3 p-5'>
        <div className='flex items-center justify-between'>
          <h2 className='text-sm font-semibold'>Autobilling</h2>
          <Switch
            label='Autobilling'
            on={autoPay.enabled}
            onChange={(on) => (on && !method ? setAdding(true) : save(on))}
          />
        </div>
        <p className='text-[13px] text-neutral-600'>
          {method
            ? 'Charges your saved card when the credit falls below the threshold.'
            : 'Add credit once to save a card.'}
        </p>
        <form className='flex items-end gap-2' onSubmit={(e) => (e.preventDefault(), save(autoPay.enabled))}>
          <Field label='Below ($)'>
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
          <Button type='submit' disabled={!method}>
            Save
          </Button>
        </form>
      </Panel>
      {held.length > 0 && (
        <Panel className='p-5 @3xl:col-span-2'>
          <h2 className='mb-2 text-sm font-semibold'>Reserved GPUs</h2>
          {held.map(({ id, lines }) => (
            <dl key={id} className='border-t border-neutral-200 py-2 text-[13px] first:border-0'>
              {lines.map(([label, value]) => (
                <div key={label} className='flex justify-between gap-4 py-0.5'>
                  <dt className='text-neutral-600'>{label}</dt>
                  <dd className='text-right tabular-nums'>{value}</dd>
                </div>
              ))}
            </dl>
          ))}
        </Panel>
      )}
      <Panel className='p-5 @3xl:col-span-2'>
        <div className='mb-2 flex items-center justify-between gap-3'>
          <h2 className='text-sm font-semibold'>
            Charges, last 30 days: <span className='tabular-nums'>{usd(Math.round(totalCents(usage)))}</span>
          </h2>
          <Button
            className='h-8!'
            disabled={!rows.length}
            onClick={() =>
              download(
                'vast-charges.csv',
                toCsv([
                  ['time', 'instance', 'type', 'seconds', 'amount_usd'],
                  ...usage.map((u) => [
                    new Date(u.at).toISOString(),
                    u.resourceId,
                    u.kind === 'gpu' ? 'GPU' : 'Disk',
                    Math.round(u.seconds),
                    (u.cents / 100).toFixed(4)
                  ])
                ])
              )
            }
          >
            <ArrowDownToLine size={14} /> CSV
          </Button>
        </div>
        {rows.length ? (
          <div className='overflow-x-auto'>
            <table className='w-full text-left text-[13px]'>
              <thead className='text-xs text-neutral-500'>
                <tr>
                  {['Instance', 'Type', 'Time', 'Amount'].map((h, i) => (
                    <th key={h} className={`py-1.5 pr-3 font-normal ${i > 1 ? 'text-right' : ''}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className='tabular-nums'>
                {rows.map((r) => (
                  <tr key={`${r.id}:${r.kind}`} className='border-t border-neutral-200'>
                    <td className='max-w-40 truncate py-2 pr-3'>{r.name}</td>
                    <td className='py-2 pr-3'>{r.kind === 'gpu' ? skuName(r.skuId ?? '') : 'Disk'}</td>
                    <td className='py-2 pr-3 text-right'>{duration(r.seconds * 1000)}</td>
                    <td className='py-2 pr-3 text-right'>
                      {r.cents < 1 ? rate(r.cents) : usd(Math.round(r.cents))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className='py-6 text-center text-sm text-neutral-500'>No charges yet.</p>
        )}
      </Panel>
      <Panel className='p-5 @3xl:col-span-2'>
        <h2 className='mb-2 text-sm font-semibold'>Payments</h2>
        {payments.length ? (
          <ul className='divide-y divide-neutral-200 text-[13px]'>
            {payments.slice(0, 20).map((p) => (
              <li key={p.id} className='flex justify-between gap-3 py-2'>
                <span>
                  {dateTime(p.at)}
                  <span className='ml-2 text-neutral-500'>
                    {p.status === 'declined' ? p.message : p.receiptNumber}
                  </span>
                  {p.dispute && <span className='block text-xs text-amber-700'>{disputeNote(p)}</span>}
                </span>
                <span
                  className={cn(
                    p.status === 'declined' ? 'text-red-700' : 'tabular-nums',
                    p.dispute?.status === 'reversed' && 'line-through'
                  )}
                >
                  {p.status === 'declined' ? 'Declined' : `+${usd(p.amountCents)}`}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className='py-6 text-center text-sm text-neutral-500'>No payments yet.</p>
        )}
      </Panel>
      {adding && <AddCredit onClose={() => setAdding(false)} />}
    </div>
  );
}
