import { ArrowLeft, ChevronRight, Clock, Share2 } from 'lucide-react';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { shareAccount, SharedWallets, WalletCard } from '@/ui/pay';
import { currentCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import { accountLabel, accountScreen, cashOf, pay } from '@/world/pay';
import { shortDate } from '@/ui/format';
import { bank } from '../../engine/state';
import type { Cash } from '@/world/pay';

const useCash = (): { personal: Cash; business: Cash; total: number } => {
  const state = money.use((s) => s);
  bank.use((s) => s.payments);
  const personal = cashOf('personal', state);
  const business = cashOf('business', state);
  return { personal, business, total: personal.totalCents + business.totalCents };
};

/** On the first screen: one line with everything. */
export function CashTile({ onOpen }: { onOpen: () => void }): React.JSX.Element | null {
  const { personal, business, total } = useCash();
  if (!personal.accounts.length && !business.accounts.length) return null;
  return (
    <button
      type='button'
      onClick={onOpen}
      className='mx-4 mb-3 flex w-[calc(100%-2rem)] items-center gap-3 rounded-[20px] bg-(--tile) px-5 py-4 text-left'
    >
      <span className='min-w-0 flex-1'>
        <span className='block text-[14px] text-(--muted)'>Total cash</span>
        <span className='block truncate text-[26px] leading-9 tracking-[-0.01em] tabular-nums'>
          {usd(total)}
        </span>
        {business.accounts.length > 0 && (
          <span className='block text-[13px] text-(--muted) tabular-nums'>
            Personal {usd(personal.totalCents)} · {currentCompany()?.name ?? 'Business'}{' '}
            {usd(business.totalCents)}
          </span>
        )}
      </span>
      <ChevronRight className='size-6 text-(--muted)' />
    </button>
  );
}

const ROW = 'flex min-h-16 w-full items-center gap-4 rounded-[3px] bg-(--tile) px-4 py-3 text-left';

function Side({ name, cash }: { name: string; cash: Cash }): React.JSX.Element | null {
  if (!cash.accounts.length) return null;
  return (
    <section className='px-4 pb-6'>
      <h2 className='flex justify-between px-2 pb-2 text-[14px] font-medium text-(--muted)'>
        {name} <span className='tabular-nums'>{usd(cash.totalCents)}</span>
      </h2>
      <div className='flex flex-col gap-0.5 overflow-hidden rounded-[20px]'>
        {cash.accounts.map((account) => {
          const { appId, path } = accountScreen(account);
          return (
            <button key={account.id} type='button' className={ROW} onClick={() => openApp(appId, path)}>
              <BrandLogo brand={account.institution} variant='tile' size={36} />
              <span className='min-w-0 flex-1 text-[16px] leading-5'>{accountLabel(account)}</span>
              <span className='text-[16px] tabular-nums'>{usd(account.balanceCents)}</span>
            </button>
          );
        })}
        {cash.underway.map((move, i) => (
          <div key={i} className={ROW}>
            <span className='grid size-9 place-items-center text-(--muted)'>
              <Clock className='size-5' />
            </span>
            <span className='min-w-0 flex-1 text-[16px] leading-5'>
              On the way from {move.from}
              <span className='block text-[14px] text-(--muted)'>Arrives {shortDate(move.arrivesAt)}</span>
            </span>
            <span className='text-[16px] tabular-nums'>{usd(move.cents)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Every account with money in it, and who may look at them. */
export function CashPage({ back }: { back: () => void }): React.JSX.Element {
  const { personal, business, total } = useCash();
  return (
    <div className='h-full overflow-y-auto'>
      <div className='mx-auto w-full max-w-xl pb-10'>
        <div className='flex h-16 items-center px-2'>
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='flex size-11 items-center justify-center rounded-full hover:bg-black/8 dark:hover:bg-white/10'
          >
            <ArrowLeft className='size-6' />
          </button>
        </div>
        <p className='px-6 text-[14px] text-(--muted)'>Total cash</p>
        <p className='px-6 pb-5 text-[40px] leading-[52px] tracking-[-0.02em] tabular-nums'>{usd(total)}</p>
        <div className='px-4 pb-7'>
          <button
            type='button'
            onClick={() => void shareAccount()}
            className='flex h-12 items-center gap-2.5 rounded-full bg-(--accent) px-6 text-[15px] font-medium text-(--on-accent)'
          >
            <Share2 className='size-5' /> Share wallet
          </button>
        </div>
        <Side name='Personal' cash={personal} />
        <Side name={currentCompany()?.name ?? 'Business'} cash={business} />
        <section className='px-4'>
          <h2 className='px-2 pb-2 text-[14px] font-medium text-(--muted)'>Who can see your accounts</h2>
          <div className='overflow-hidden rounded-[20px] bg-(--tile)'>
            <SharedWallets />
          </div>
        </section>
      </div>
    </div>
  );
}

/** What somebody sees who opens the link. */
export function SharedPage({ slug }: { slug: string }): React.JSX.Element {
  const known = pay.use((s) => ({ on: !!(s.wallets[slug] ?? s.shown[slug]) })).on;
  return (
    <div className='grid h-full place-items-center overflow-y-auto p-5'>
      {known ? (
        <WalletCard slug={slug} look='sms' />
      ) : (
        <p className='text-center text-[16px] text-(--muted)'>
          This link does not work. Ask the person who sent it for a new one.
        </p>
      )}
    </div>
  );
}
