import { useState } from 'react';
import cn from 'clsx';
import { usd } from '@/world/money';
import { dayOf } from '../../engine/calendar';
import { midDate } from '../../engine/notice';
import { postedOn } from '../../engine/settle';
import { MerchantIcon } from '../kit/merchant-icon';
import type { Txn } from '@/contracts/money';

export const TxnRow = ({ txn, onOpen }: { txn: Txn; onOpen: () => void }): React.JSX.Element => {
  const declined = txn.status === 'declined';
  return (
    <button
      type='button'
      onClick={onOpen}
      className='flex min-h-16 w-full items-center gap-3 border-b border-[#e3e6e8] px-4 py-2.5 text-left hover:bg-[#f7fafd]'
    >
      <MerchantIcon txn={txn} />
      <span className='min-w-0 flex-1'>
        <span className='block truncate text-[14px]'>{txn.merchant.toUpperCase()}</span>
        <span className='block text-[13px] text-[#5c5f61]'>
          {txn.status === 'pending'
            ? 'Pending'
            : declined
              ? 'Declined'
              : txn.status === 'refunded'
                ? 'Refunded'
                : midDate(postedOn(txn))}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 text-[15px]',
          txn.amountCents > 0 && 'text-[#128842]',
          declined && 'text-[#5c5f61] line-through'
        )}
      >
        {usd(txn.amountCents, { sign: true })}
      </span>
    </button>
  );
};

/** Pending on top, then month by month. Long lists open in pieces. */
export function TxnList({ txns, onOpen }: { txns: Txn[]; onOpen: (txn: Txn) => void }): React.JSX.Element {
  const [shown, setShown] = useState(40);
  const pending = txns.filter((t) => t.status === 'pending');
  const rest = txns.filter((t) => t.status !== 'pending').sort((a, b) => b.at - a.at);
  return (
    <div>
      {pending.length > 0 && (
        <>
          <h3 className='bg-[#f5f7f8] px-4 py-2 text-[13px] font-semibold text-[#414042]'>Pending</h3>
          {pending.map((t) => (
            <TxnRow key={t.id} txn={t} onOpen={() => onOpen(t)} />
          ))}
        </>
      )}
      {rest.slice(0, shown).map((t, i) => {
        const day = dayOf(t.at);
        const before = i ? dayOf(rest[i - 1].at) : null;
        const head = day.month !== before?.month || day.year !== before.year;
        return (
          <div key={t.id}>
            {head && (
              <h3 className='bg-[#f5f7f8] px-4 py-2 text-[13px] font-semibold text-[#414042]'>
                {new Date(Date.UTC(day.year, day.month, 15)).toLocaleDateString('en-US', {
                  month: 'long',
                  year: 'numeric',
                  timeZone: 'UTC'
                })}
              </h3>
            )}
            <TxnRow txn={t} onOpen={() => onOpen(t)} />
          </div>
        );
      })}
      {rest.length > shown && (
        <button
          type='button'
          className='h-12 w-full text-[15px] text-[#0060f0] hover:underline'
          onClick={() => setShown((n) => n + 60)}
        >
          See more activity ({(rest.length - shown).toLocaleString('en-US')})
        </button>
      )}
    </div>
  );
}
