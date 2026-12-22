import { useState } from 'react';
import cn from 'clsx';
import { Check, Eye, EyeOff } from 'lucide-react';
import { openSheet, toast } from '@/os/api';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import {
  accountLabel,
  cashAccounts,
  endWallet,
  pay,
  shareWallet,
  walletAccounts,
  walletCents,
  walletUrl
} from '@/world/pay';
import { WayMark } from './marks';
import type { Id } from '@/contracts/common';
import type { MoneyAccount } from '@/contracts/money';

const FIELD =
  'h-12 w-full rounded-xl border border-neutral-500/35 bg-transparent px-3.5 text-[16px] outline-none focus:border-[#1a73e8]';

function Sheet({
  audience,
  everybody,
  first,
  close
}: {
  audience: string;
  everybody: boolean;
  first?: Id;
  close: (url?: string) => void;
}): React.JSX.Element {
  const state = money.use((s) => s);
  const [owner, setOwner] = useState<MoneyAccount['owner']>(
    (first && state.accounts[first]?.owner) || 'personal'
  );
  const [picked, setPicked] = useState<Id[]>(first ? [first] : []);
  const [balance, setBalance] = useState(false);
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const all = cashAccounts(owner, state);
  const company = cashAccounts('business', state).length > 0;
  const total = all
    .filter(({ id }) => !picked.length || picked.includes(id))
    .reduce((sum, { balanceCents }) => sum + balanceCents, 0);
  const row =
    'flex min-h-14 w-full items-center gap-3 border-b border-neutral-500/15 text-left last:border-0';
  const box = (on: boolean): React.JSX.Element => (
    <span
      className={cn(
        'grid size-5 shrink-0 place-items-center rounded-[5px] border-2',
        on ? 'border-[#1a73e8] bg-[#1a73e8] text-white' : 'border-neutral-500/60'
      )}
    >
      {on && <Check size={14} strokeWidth={3} />}
    </span>
  );
  return (
    <div className='px-5 pt-1 pb-6'>
      <h2 className='flex items-center justify-center gap-2 pb-1 text-[18px] font-medium'>
        <WayMark way='wallet' size={26} /> Share wallet
      </h2>
      <p className='pb-4 text-center text-[13px] opacity-65'>{audience}</p>
      {company && (
        <div className='mb-3 grid grid-cols-2 rounded-full bg-neutral-500/15 p-1 text-[14px] font-medium'>
          {(['personal', 'business'] as const).map((side) => (
            <button
              key={side}
              type='button'
              aria-pressed={owner === side}
              onClick={() => (setOwner(side), setPicked([]))}
              className={cn('h-9 truncate rounded-full px-3', owner === side && 'bg-[#1a73e8] text-white')}
            >
              {side === 'personal' ? 'Personal' : (currentCompany()?.name ?? 'Business')}
            </button>
          ))}
        </div>
      )}
      {all.length ? (
        <div className='rounded-2xl bg-neutral-500/10 px-4'>
          <button
            type='button'
            role='checkbox'
            aria-checked={!picked.length}
            className={row}
            onClick={() => setPicked([])}
          >
            {box(!picked.length)}
            <span className='flex-1 text-[15px] font-medium'>All accounts together</span>
          </button>
          {all.map((account) => (
            <button
              key={account.id}
              type='button'
              role='checkbox'
              aria-checked={picked.includes(account.id)}
              className={row}
              onClick={() =>
                setPicked((ids) =>
                  ids.includes(account.id) ? ids.filter((id) => id !== account.id) : [...ids, account.id]
                )
              }
            >
              {box(picked.includes(account.id))}
              <span className='min-w-0 flex-1 truncate text-[15px]'>{accountLabel(account)}</span>
              <span className='text-[14px] tabular-nums opacity-70'>{usd(account.balanceCents)}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className='rounded-2xl bg-neutral-500/10 p-4 text-[15px]'>
          There is no open account to share yet.
        </p>
      )}
      <button
        type='button'
        role='switch'
        aria-checked={balance}
        onClick={() => setBalance(!balance)}
        className='mt-3 flex w-full items-center gap-3 rounded-2xl bg-neutral-500/10 px-4 py-3 text-left'
      >
        {balance ? <Eye size={20} className='shrink-0' /> : <EyeOff size={20} className='shrink-0' />}
        <span className='flex-1'>
          <span className='block text-[15px] font-medium'>Show my balance</span>
          <span className='block text-[13px] leading-[18px] opacity-70'>
            {balance
              ? `${everybody ? 'Everybody there sees' : 'They see'} ${usd(total)}, and how it changes, until you stop.`
              : 'Nobody learns how much you have.'}
          </span>
        </span>
        <span
          className={cn(
            'relative h-7 w-12 shrink-0 rounded-full transition-colors',
            balance ? 'bg-[#1a73e8]' : 'bg-neutral-500/40'
          )}
        >
          <span
            className={cn(
              'absolute top-1 size-5 rounded-full bg-white transition-[left]',
              balance ? 'left-6' : 'left-1'
            )}
          />
        </span>
      </button>
      <div className='mt-3 grid grid-cols-[7.5rem_1fr] gap-2.5'>
        <input
          aria-label='Ask for an amount (optional)'
          placeholder='$ amount'
          inputMode='decimal'
          className={FIELD}
          value={amount}
          onChange={({ target }) => {
            const next = target.value.replace(/[^\d.]/g, '');
            if (/^\d{0,8}(\.\d{0,2})?$/.test(next)) setAmount(next);
          }}
        />
        <input
          aria-label='What it is for (optional)'
          placeholder='What for (optional)'
          className={FIELD}
          maxLength={80}
          value={what}
          onChange={({ target }) => setWhat(target.value)}
        />
      </div>
      <div className='mt-5 flex gap-2.5'>
        <button
          type='button'
          className='h-12 flex-1 rounded-full bg-neutral-500/15 text-[15px] font-medium'
          onClick={() => close()}
        >
          Cancel
        </button>
        <button
          type='button'
          disabled={!all.length}
          className='h-12 flex-1 rounded-full bg-[#1a73e8] text-[15px] font-medium text-white disabled:opacity-40'
          onClick={() => {
            const wallet = shareWallet({
              accountIds: picked,
              owner,
              withBalance: balance,
              askCents: Math.round(Number(amount) * 100) || undefined,
              what: what.trim() || undefined
            });
            close(walletUrl(wallet.slug));
          }}
        >
          Share
        </button>
      </div>
    </div>
  );
}

/**
 * Asks which accounts, with or without the balance. Resolves with the link to send, or nothing when they changed their mind.
 * `everybody`: strangers read along where it goes.
 */
export const openShareWallet = (input: {
  audience: string;
  everybody?: boolean;
  accountId?: Id;
}): Promise<string | undefined> =>
  openSheet<string>((close) => (
    <Sheet audience={input.audience} everybody={!!input.everybody} first={input.accountId} close={close} />
  ));

/** Who can look into the player's wallet right now, and an end to it. */
export function SharedWallets({ rowClass }: { rowClass?: string }): React.JSX.Element {
  const wallets = pay.use((s) => Object.values(s.wallets).filter((w) => !w.endedAt && w.where));
  money.use((s) => s.accounts);
  if (!wallets.length)
    return <p className='px-4 py-3 text-[14px] opacity-70'>Nobody. Your accounts are not shared.</p>;
  return (
    <ul>
      {wallets
        .sort((a, b) => b.at - a.at)
        .map((wallet) => (
          <li key={wallet.slug} className={cn('flex items-center gap-3 px-4 py-3', rowClass)}>
            <span className='min-w-0 flex-1'>
              <span className='block text-[15px] leading-5 break-words'>{wallet.where}</span>
              <span className='block text-[13px] leading-[18px] opacity-70'>
                {walletAccounts(wallet).map(accountLabel).slice(0, 2).join(', ')}
                {walletAccounts(wallet).length > 2 && ` and ${walletAccounts(wallet).length - 2} more`}
              </span>
              <span className='block text-[13px] leading-[18px] opacity-70'>
                {wallet.withBalance ? `Balance visible: ${usd(walletCents(wallet))}` : 'Balance hidden'},
                since{' '}
                {inHomeTime(wallet.at, {
                  month: 'short',
                  day: 'numeric',
                  hour: 'numeric',
                  minute: '2-digit'
                })}
              </span>
            </span>
            <button
              type='button'
              className='h-10 shrink-0 rounded-full border border-current/30 px-4 text-[14px] font-medium'
              onClick={() => {
                endWallet(wallet.slug);
                toast('You stopped sharing');
              }}
            >
              Stop
            </button>
          </li>
        ))}
    </ul>
  );
}
