import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { describeSource } from '@/ui/pay-with';
import { endpoints, newWallet } from '../../engine/endpoints/state';
import { dollars, includedLeft, monthlyCredits, monthOf, setCard } from '../../engine/endpoints/wallet';
import { btn, btnDark, line, mono, Notice, soft } from '../kit';
import { PayModal } from './credits';

/** Settings > Billing: what computing has cost, and what pays for it. */
export function ComputeBilling({ username }: { username: string }): React.JSX.Element {
  const wallet = endpoints.use((s) => s.wallets[username.toLowerCase()]) ?? newWallet();
  const [paying, setPaying] = useState(false);
  const month = monthOf(clock.now());
  const rows = [...(wallet.usage[month] ?? [])].sort((a, b) => b.micro - a.micro);
  const total = rows.reduce((sum, { micro }) => sum + micro, 0);
  const free = includedLeft(username);
  const card = describeSource(wallet.source);
  return (
    <section className={cn('mb-6 rounded-xl border p-4 @3xl:p-5', line)}>
      <h2 className='mb-3 text-lg font-semibold'>Compute credits</h2>
      <p className='text-xl font-semibold'>{dollars(wallet.credits + free)}</p>
      <p className='mt-1 text-sm text-gray-500'>
        {free > 0
          ? `${dollars(free)} of the ${dollars(monthlyCredits())} your account gets every month for Inference Providers, ${dollars(wallet.credits)} bought.`
          : 'For Inference Providers and Inference Endpoints.'}{' '}
        {card && `After that your card is charged: ${card.title}.`}
      </p>
      {wallet.refused && (
        <Notice tone='red' className='mt-3'>
          {`The last payment was refused: ${wallet.refused} Endpoints stay paused until it is paid.`}
        </Notice>
      )}
      <div className='mt-4 flex flex-wrap gap-2'>
        <button type='button' className={btnDark} onClick={() => setPaying(true)}>
          Add credits
        </button>
        {wallet.source && (
          <button type='button' className={btn} onClick={() => setCard(username, null)}>
            Remove card
          </button>
        )}
      </div>
      <h3 className='mt-5 mb-1 font-semibold'>Used this month</h3>
      {rows.length ? (
        <ul className='text-sm'>
          {rows.map(({ ref, label, units, micro }) => (
            <li key={ref} className={cn('flex items-center gap-3 border-t py-2', soft)}>
              <span className='min-w-0 flex-1'>
                <span className='block truncate'>{label}</span>
                <span className='block text-xs text-gray-500'>
                  {ref.startsWith('endpoint:')
                    ? `${units.toLocaleString('en-US')} minute${units === 1 ? '' : 's'}`
                    : `${units.toLocaleString('en-US')} request${units === 1 ? '' : 's'}`}
                </span>
              </span>
              <span className={mono}>{dollars(micro)}</span>
            </li>
          ))}
          <li className={cn('flex justify-between border-t py-2 font-semibold', soft)}>
            Total <span className={mono}>{dollars(total)}</span>
          </li>
          {wallet.owed > 0 && (
            <li className='flex justify-between text-gray-500'>
              Not charged yet <span className={mono}>{dollars(wallet.owed)}</span>
            </li>
          )}
        </ul>
      ) : (
        <p className='text-sm text-gray-500'>Nothing has been used yet.</p>
      )}
      <PayModal username={username} open={paying} onClose={() => setPaying(false)} />
    </section>
  );
}
