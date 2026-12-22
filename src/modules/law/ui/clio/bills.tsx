import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ChevronRight, ReceiptText } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { PayWith } from '@/ui/pay-with';
import { billDue, payBill } from '../../engine/counsel';
import { Button, Card, date, due, Problem, SOFT } from './parts';
import type { PaySource } from '@/contracts/money';
import type { Engagement, LawBill } from '../../engine/state';

type Props = { matter: Engagement; billId?: string; go: (to: string) => void };

export function Bills({ matter, billId, go }: Props): React.JSX.Element {
  const now = useNow(60_000);
  const [paid, setPaid] = useState(false);
  const bill = matter.bills.find(({ id }) => id === billId);
  if (bill) return <Bill matter={matter} bill={bill} go={go} />;
  const unpaid = matter.bills.filter((b) => billDue(b) > 0);
  const list = paid ? matter.bills.filter((b) => !billDue(b)) : unpaid;
  const pill = (on: boolean): string =>
    cn(
      'rounded-full border px-4 py-0.5 text-[14px]',
      on ? 'border-[#0a4a9c] bg-[#e1f1fd] font-medium text-[#0a4a9c]' : 'border-[#90a6bc]'
    );
  return (
    <div>
      <div className='border-b border-[#dde3e9] bg-white px-4 pt-3 pb-3'>
        <div className='flex items-center gap-3'>
          <button aria-label='Back' onClick={() => go('')}>
            <ArrowLeft className='size-5' />
          </button>
          <h2 className='text-[20px] font-semibold'>Bills</h2>
        </div>
        <div className='mt-2 flex gap-2 pl-8'>
          <button className={pill(!paid)} aria-pressed={!paid} onClick={() => setPaid(false)}>
            Unpaid
          </button>
          <button className={pill(paid)} aria-pressed={paid} onClick={() => setPaid(true)}>
            Paid
          </button>
        </div>
      </div>
      <div className='mx-auto max-w-[720px] space-y-3 p-3 @2xl:p-5'>
        {!paid && unpaid.length > 0 && (
          <Card className='flex items-center justify-between p-4'>
            <span>
              Balance due
              <span className='block text-[17px] font-medium'>
                {usd(unpaid.reduce((sum, b) => sum + billDue(b), 0))}
              </span>
            </span>
            <Button className='h-9 text-[15px]!' onClick={() => go(`bills/${unpaid[0].id}`)}>
              Pay bills
            </Button>
          </Card>
        )}
        {list.length ? (
          <Card className='p-0'>
            {[...list].reverse().map((b) => {
              const when = due(b.dueAt, now);
              return (
                <button
                  key={b.id}
                  className='flex w-full items-center gap-3 border-t border-[#e7ecf0] px-4 py-3 text-left first:border-t-0 hover:bg-[#f7f9fa]'
                  onClick={() => go(`bills/${b.id}`)}
                >
                  <ReceiptText className='size-5 text-[#1a8245]' />
                  <span className='flex-1'>
                    {b.kind === 'retainer' ? 'Retainer' : `Bill ${b.number}`}
                    <span
                      className={cn('block text-[13px]', !b.paidAt && when.late ? 'text-[#c20e2b]' : SOFT)}
                    >
                      {b.paidAt ? `Paid ${date(b.paidAt)}` : when.text}
                    </span>
                  </span>
                  {usd(b.paidAt ? b.amountCents : billDue(b))}
                  <ChevronRight className='size-4 text-[#576c82]' />
                </button>
              );
            })}
          </Card>
        ) : (
          <p className={cn(SOFT, 'p-4')}>
            {paid ? 'No bills have been paid yet.' : 'You have no unpaid bills.'}
          </p>
        )}
        <p className={cn(SOFT, 'px-1 text-[13px]')}>
          {usd(matter.trustCents)} of your money is held in the firm&apos;s trust account.
        </p>
      </div>
    </div>
  );
}

function Bill({
  matter,
  bill,
  go
}: {
  matter: Engagement;
  bill: LawBill;
  go: Props['go'];
}): React.JSX.Element {
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const owed = billDue(bill);
  const lines = matter.time.filter(({ billId }) => billId === bill.id).sort((a, b) => a.at - b.at);
  return (
    <div className='mx-auto max-w-[720px] space-y-3 p-3 @2xl:p-5'>
      <div className='flex items-center gap-3 py-1'>
        <button aria-label='Back' onClick={() => go('bills')}>
          <ArrowLeft className='size-5' />
        </button>
        <h2 className='text-[20px] font-semibold'>
          {bill.kind === 'retainer' ? 'Retainer' : `Bill ${bill.number}`}
        </h2>
      </div>
      <Card>
        <p className={cn(SOFT, 'text-[14px]')}>
          {matter.matter}, {date(bill.at)}
        </p>
        {lines.length > 0 && (
          <div className='mt-3 divide-y divide-[#e7ecf0]'>
            {lines.map((line, i) => (
              <div key={i} className='flex gap-3 py-2 text-[14px]'>
                <span className={cn(SOFT, 'w-14 shrink-0')}>{date(line.at).split(',')[0]}</span>
                <span className='min-w-0 flex-1'>
                  {line.what}
                  <span className={cn(SOFT, 'block')}>{line.hours.toFixed(1)} h</span>
                </span>
                <span>{usd(line.cents)}</span>
              </div>
            ))}
          </div>
        )}
        <dl className='mt-3 space-y-1 border-t border-[#dde3e9] pt-3'>
          <Line name='Total' value={usd(bill.amountCents)} />
          {bill.fromTrustCents > 0 && <Line name='Paid from trust' value={`-${usd(bill.fromTrustCents)}`} />}
          <div className='flex justify-between text-[17px] font-semibold'>
            <dt>{owed ? 'Balance due' : 'Paid'}</dt>
            <dd>{owed ? usd(owed) : date(bill.paidAt ?? bill.at)}</dd>
          </div>
        </dl>
      </Card>
      {owed > 0 && (
        <Card>
          <h3 className='mb-3 font-semibold'>Pay by {date(bill.dueAt)}</h3>
          <PayWith value={source} onChange={setSource} autoSelect />
          <Problem>{error}</Problem>
          <Button
            className='mt-4 h-11 w-full'
            disabled={!source}
            onClick={() => {
              if (!source) return;
              const result = payBill(matter.id, bill.id, source);
              setError(result.ok ? '' : result.message);
            }}
          >
            Pay {usd(owed)}
          </Button>
        </Card>
      )}
    </div>
  );
}

const Line = ({ name, value }: { name: string; value: string }): React.JSX.Element => (
  <div className='flex justify-between'>
    <dt>{name}</dt>
    <dd>{value}</dd>
  </div>
);
