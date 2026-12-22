import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { playerEmail, notifications } from '@/world/comms';
import { signOut, updateAccount } from '@/world/accounts';
import { money, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { localText } from '../../shared/zone';
import { campaignPath } from '../engine/messages';
import { stopMonthly, takeBack } from '../engine/giving';
import { bankAccounts, maskOf, setUpBank } from '../engine/payouts';
import { gofundme } from '../engine/state';
import css from './gofundme.module.css';
import { ago, Button, dollars, Field, Go, Initial, Notice, Problem, Tag, TextButton } from './kit';
import { Drawing, Icon } from './icons';
import { useMe, useMinute, useSite } from './site';
import type { Gift } from '../engine/types';

const Page = ({ title, children }: { title: string; children: React.ReactNode }): React.JSX.Element => (
  <div className='mx-auto max-w-[760px] px-5 pt-6 pb-10 @3xl:pt-10'>
    <h1 className={cn(css.display, 'mb-6 text-[36px] leading-10')}>{title}</h1>
    {children}
  </div>
);

/** Where the money of the player's fundraisers goes. */
export function BankPage(): React.JSX.Element {
  const { bank } = gofundme.use((s) => ({ bank: s.bank }));
  money.use((s) => ({ accounts: s.accounts }));
  const { go } = useSite();
  const accounts = bankAccounts();
  const [change, setChange] = useState(false);
  const [chosen, setChosen] = useState(bank?.accountId ?? accounts[0]?.id ?? '');
  const [holder, setHolder] = useState(bank?.holder ?? playerName());
  const [problem, setProblem] = useState<string | null>(null);
  const day = (at: number): string => localText(at, { weekday: 'long', month: 'long', day: 'numeric' });

  if (bank && !change && bank.status !== 'failed')
    return (
      <Page title='Bank transfers'>
        <div className='flex items-center gap-4 rounded-3xl border border-[#d8d8d8] p-5'>
          <Icon name='bank' size={28} className='shrink-0 text-[#274a34]' />
          <span className='min-w-0 flex-1'>
            <b className='block'>{bank.bank}</b>
            <span className='text-[15px] text-[#6f6f6f]'>{bank.holder}</span>
          </span>
          {bank.status === 'ready' ? <Tag tone='lime'>Verified</Tag> : <Tag tone='amber'>Being verified</Tag>}
        </div>
        <Notice className='mt-4'>
          {bank.status === 'ready'
            ? 'Money you transfer arrives in two to five business days.'
            : `We are checking the name and the account with your bank. This should be done on ${day(bank.readyAt)}.`}
        </Notice>
        <div className='mt-5 flex flex-wrap gap-2'>
          <Button onClick={() => go('/manage')}>Your fundraisers</Button>
          <Button tone='white' onClick={() => setChange(true)}>
            Use another account
          </Button>
        </div>
      </Page>
    );
  return (
    <Page title='Set up bank transfers'>
      <p className='-mt-3 mb-6 text-[#6f6f6f]'>
        The money you raise goes straight to a bank account. Its holder has to be you, or the person you raise
        money for.
      </p>
      {bank?.status === 'failed' && (
        <div className='mb-5'>
          <Problem>{bank.problem}</Problem>
        </div>
      )}
      {accounts.length ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const result = setUpBank(chosen, holder);
            setProblem(result.ok ? null : result.message);
            if (result.ok) setChange(false);
          }}
        >
          <div
            role='radiogroup'
            aria-label='Bank account'
            className='divide-y divide-[#d8d8d8] rounded-2xl border border-[#b7b7b6]'
          >
            {accounts.map((account) => (
              <label key={account.id} className='flex cursor-pointer items-center gap-4 px-4 py-4'>
                <input
                  type='radio'
                  name='bank'
                  checked={chosen === account.id}
                  onChange={() => setChosen(account.id)}
                  className='size-5 accent-[#274a34]'
                />
                <span className='flex-1'>
                  <b className='block'>{account.name}</b>
                  <span className='text-[14px] text-[#6f6f6f]'>
                    {account.kind === 'savings' ? 'Savings' : 'Checking'} {maskOf(account)}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <Field
            className='mt-4'
            label='Name on the account'
            value={holder}
            autoComplete='off'
            onChange={(event) => setHolder(event.target.value)}
          />
          {problem && (
            <div className='mt-4'>
              <Problem>{problem}</Problem>
            </div>
          )}
          <div className='mt-5 flex gap-2'>
            <Button type='submit'>Verify account</Button>
            {change && (
              <Button tone='white' onClick={() => setChange(false)}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : (
        <Notice tone='amber' title='You have no bank account'>
          Open a checking account at a bank first. It shows up here as soon as it is active.
        </Notice>
      )}
    </Page>
  );
}

function GiftRow({ gift }: { gift: Gift }): React.JSX.Element {
  const now = useMinute();
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const monthly = money.use((s) => ({
    active: !!gift.subscriptionId && s.subscriptions[gift.subscriptionId]?.status === 'active'
  })).active;
  return (
    <li className='py-5'>
      <div className='flex items-start justify-between gap-4'>
        <div className='min-w-0'>
          <Go to={campaignPath(gift.slug)} className='font-bold'>
            {gift.title}
          </Go>
          <p className='text-[14px] leading-5 text-[#6f6f6f]'>
            {localText(gift.at, { month: 'long', day: 'numeric', year: 'numeric' })}
            {gift.anonymous && ' · anonymous'}
            {gift.tipCents > 0 && ` · plus ${usd(gift.tipCents)} tip`}
          </p>
        </div>
        <span className='text-right'>
          <b className={cn('block text-[18px]', gift.refundedAt && 'line-through opacity-60')}>
            {usd(gift.cents)}
          </b>
          {gift.refundedAt ? <Tag>Refunded</Tag> : monthly ? <Tag tone='lime'>Monthly</Tag> : null}
        </span>
      </div>
      {!gift.refundedAt && (
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          {monthly && gift.subscriptionId && (
            <Button size='s' tone='white' onClick={() => stopMonthly(gift.subscriptionId!)}>
              Stop monthly donation
            </Button>
          )}
          {now - gift.at < 7 * DAY &&
            (asking ? (
              <>
                <span className='text-[14px]'>Take back {usd(gift.cents + gift.tipCents)}?</span>
                <Button
                  size='s'
                  tone='red'
                  onClick={() => {
                    const result = takeBack(gift.id);
                    if (!result.ok) setProblem(result.message);
                    setAsking(false);
                  }}
                >
                  Refund
                </Button>
                <Button size='s' tone='white' onClick={() => setAsking(false)}>
                  Keep it
                </Button>
              </>
            ) : (
              <TextButton className='text-[14px] text-[#6f6f6f]' onClick={() => setAsking(true)}>
                Request a refund
              </TextButton>
            ))}
        </div>
      )}
      {problem && (
        <div className='mt-3'>
          <Problem>{problem}</Problem>
        </div>
      )}
    </li>
  );
}

export function Donations(): React.JSX.Element {
  const { go } = useSite();
  const gifts = gofundme.use((s) => s.gifts);
  const given = gifts.filter(({ refundedAt }) => !refundedAt);
  const total = given.reduce((sum, { cents }) => sum + cents, 0);
  return (
    <Page title='Your impact'>
      {gifts.length ? (
        <>
          <div className='rounded-3xl bg-[#274a34] p-6 text-[#ccf88e]'>
            <p className='text-[44px] leading-[50px] font-bold tracking-[-.03em]'>{dollars(total)}</p>
            <p className='text-white'>
              given to {new Set(given.map(({ campaignId }) => campaignId)).size}{' '}
              {new Set(given.map(({ campaignId }) => campaignId)).size === 1 ? 'fundraiser' : 'fundraisers'}
            </p>
          </div>
          <ul className='mt-3 divide-y divide-[#e8e8e8]'>
            {gifts.map((gift) => (
              <GiftRow key={gift.id} gift={gift} />
            ))}
          </ul>
        </>
      ) : (
        <div className='rounded-3xl bg-[#eefbdd] px-6 py-12 text-center'>
          <Drawing name='donation' size={72} className='mx-auto text-[#274a34]' />
          <h2 className='mt-3 text-[22px] leading-7 font-bold'>You haven’t donated yet</h2>
          <p className='mx-auto mt-1 max-w-[400px]'>Find somebody whose story you believe in.</p>
          <Button className='mt-5' onClick={() => go('/discover')}>
            Find a fundraiser
          </Button>
        </div>
      )}
    </Page>
  );
}

export function Notifications(): React.JSX.Element {
  const { go } = useSite();
  const now = useMinute();
  // What was unread when the page was opened stays marked while it is open.
  const [read] = useState(() => gofundme.get().newsRead);
  const items = notifications
    .use((s) => s.items)
    .filter(({ appId }) => appId === 'gofundme')
    .sort((a, b) => b.at - a.at);
  useEffect(() => {
    gofundme.set((s) => void (s.newsRead = clock.now()));
  }, [items.length]);
  return (
    <Page title='Notifications'>
      {items.length ? (
        <ul className='divide-y divide-[#e8e8e8]'>
          {items.map((item) => (
            <li key={item.id}>
              <button
                type='button'
                onClick={() => go(item.path ?? '/')}
                className='flex w-full items-start gap-4 py-4 text-left hover:bg-[#fafafa]'
              >
                <span
                  className={cn('mt-2 size-2.5 shrink-0 rounded-full', item.at > read && 'bg-[#4a9d44]')}
                />
                <span className='min-w-0 flex-1'>
                  <b className='block'>{item.title}</b>
                  <span className='text-[#6f6f6f]'>{item.body}</span>
                </span>
                <span className='shrink-0 text-[14px] text-[#6f6f6f]'>{ago(item.at, now)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className='rounded-2xl bg-[#f5f5f5] p-5'>
          Nothing yet. You hear here about new donations, updates of fundraisers you follow, and transfers.
        </p>
      )}
    </Page>
  );
}

export function Account(): React.JSX.Element {
  const me = useMe()!;
  const { go } = useSite();
  const [name, setName] = useState(me.displayName);
  const [saved, setSaved] = useState(false);
  const links: [string, string][] = [
    ['Your fundraisers', '/manage'],
    ['Your donations', '/donations'],
    ['Bank transfers', '/transfers'],
    ['Notifications', '/notifications'],
    ['Help Center', '/help']
  ];
  return (
    <Page title='Account'>
      <div className='flex items-center gap-4'>
        <Initial name={me.displayName} size={64} />
        <div className='min-w-0'>
          <b className='block text-[20px] leading-7'>{me.displayName}</b>
          <span className='block truncate text-[#6f6f6f]'>{me.email ?? playerEmail()?.email}</span>
        </div>
      </div>
      <form
        className='mt-6 flex items-start gap-3'
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length < 2) return;
          updateAccount(me.id, { displayName: name.trim() });
          setSaved(true);
        }}
      >
        <Field
          className='flex-1'
          label='Name on donations and fundraisers'
          value={name}
          maxLength={60}
          hint={saved ? 'Saved.' : undefined}
          onChange={(event) => {
            setSaved(false);
            setName(event.target.value);
          }}
        />
        <Button
          type='submit'
          disabled={name.trim().length < 2 || name.trim() === me.displayName}
          className='mt-1'
        >
          Save
        </Button>
      </form>
      <ul className='mt-7 divide-y divide-[#e8e8e8] border-y border-[#e8e8e8]'>
        {links.map(([label, to]) => (
          <li key={to}>
            <button
              type='button'
              onClick={() => go(to)}
              className='flex w-full items-center justify-between py-4 text-left hover:bg-[#fafafa]'
            >
              {label} <Icon name='chevron-right' size={14} />
            </button>
          </li>
        ))}
      </ul>
      <Button tone='white' className='mt-6' onClick={() => (signOut('gofundme'), go('/'))}>
        Sign out
      </Button>
    </Page>
  );
}
