import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { openApp } from '@/os/api';
import { currentCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import { accountLabel, accountScreen, cashOf } from '@/world/pay';
import { midDate } from '../../engine/notice';
import { bank } from '../../engine/state';

/** All the cash there is: accounts here, linked accounts elsewhere, and what is under way between them. */
export function CashTotal(): React.JSX.Element | null {
  const state = money.use((s) => s);
  bank.use((s) => s.payments);
  const [open, setOpen] = useState(false);
  const personal = cashOf('personal', state);
  const business = cashOf('business', state);
  const outside = [...personal.accounts, ...business.accounts].filter((a) => a.institution !== 'chase');
  const underway = [...personal.underway, ...business.underway];
  const more = outside.length + underway.length;
  if (!personal.accounts.length && !business.accounts.length) return null;
  const total = personal.totalCents + business.totalCents;
  return (
    <section className='overflow-hidden rounded-lg border border-[#d6dade] bg-white shadow-[0_1px_4px_rgb(0_0_0/0.12)]'>
      <div className='px-4 pt-3.5 pb-3'>
        <h2 className='text-[14px] text-[#414042]'>Total cash</h2>
        <p
          className={cn(
            'text-[36px] leading-11 font-light tracking-[-0.02em] tabular-nums',
            total < 0 && 'text-[#bf2155]'
          )}
        >
          {usd(total)}
        </p>
        {business.accounts.length > 0 && (
          <p className='flex flex-wrap gap-x-5 text-[13px] text-[#5c5f61] tabular-nums'>
            <span>Personal {usd(personal.totalCents)}</span>
            <span>
              {currentCompany()?.name ?? 'Business'} {usd(business.totalCents)}
            </span>
          </p>
        )}
      </div>
      {more > 0 && (
        <button
          type='button'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex min-h-11 w-full items-center gap-2 border-t border-[#e3e6e8] px-4 text-left text-[14px] text-[#0060f0] hover:bg-[#f7fafd]'
        >
          <span className='flex-1'>
            {outside.length > 0 &&
              `${outside.length} linked external ${outside.length === 1 ? 'account' : 'accounts'}`}
            {outside.length > 0 && underway.length > 0 && ', '}
            {underway.length > 0 && `${underway.length} on the way`}
          </span>
          <ChevronDown
            className={cn('size-5 transition-transform', open && 'rotate-180')}
            strokeWidth={1.7}
          />
        </button>
      )}
      {open &&
        outside.map((account) => {
          const { appId, path } = accountScreen(account);
          return (
            <button
              key={account.id}
              type='button'
              onClick={() => openApp(appId, path)}
              className='flex min-h-13 w-full items-center gap-2 border-t border-[#e3e6e8] px-4 text-left text-[15px] hover:bg-[#f7fafd]'
            >
              <span className='min-w-0 flex-1 truncate'>{accountLabel(account)}</span>
              <span className='tabular-nums'>{usd(account.balanceCents)}</span>
              <ChevronRight className='size-4 text-[#0060f0]' />
            </button>
          );
        })}
      {open &&
        underway.map((move, i) => (
          <p key={i} className='flex min-h-13 items-center gap-2 border-t border-[#e3e6e8] px-4 text-[15px]'>
            <Clock className='size-4 shrink-0 text-[#5c5f61]' strokeWidth={1.6} />
            <span className='min-w-0 flex-1'>
              On the way from {move.from}
              <span className='block text-[13px] text-[#5c5f61]'>Arrives {midDate(move.arrivesAt)}</span>
            </span>
            <span className='tabular-nums'>{usd(move.cents)}</span>
          </p>
        ))}
    </section>
  );
}
