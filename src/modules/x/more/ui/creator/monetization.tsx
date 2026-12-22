import { useState } from 'react';
import cn from 'clsx';
import { openApp } from '@/os/api';
import { getBrand } from '@/ui/brands';
import { compact, shortDate } from '@/ui/format';
import { money, usd } from '@/world/money';
import { useMe } from '../../../engine';
import { ConfirmDialog, Icon, PageHeader, to, useActions, useNav, XButton, XTabs } from '../../../ui';
import {
  activeSubscribers,
  earnings,
  nextPayout,
  requirements,
  setPayoutAccount,
  startEarning,
  stopEarning,
  SUB_PRICES,
  SUB_SHARE,
  useCreator
} from '../../engine/creator';
import { useMembership, isCreatorPlan } from '../../engine/premium';
import { Card, CheckRow, Chip, Meter, useTime } from '../parts';
import { AdsHome } from './ads';
import { Partnerships } from './partnerships';
import type { MoreScreenProps } from '../../../ui';
import type { Requirement } from '../../engine/creator';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'revenue', label: 'Revenue sharing' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'partnerships', label: 'Partnerships' },
  { id: 'ads', label: 'Ads' }
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Creator Studio: everything that has to do with money on X. */
export default function Monetization({ path }: MoreScreenProps): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const tab = TABS.find(({ id }) => path.split(/[/?]/).includes(id))?.id ?? 'overview';
  if (!me) return null;
  return (
    <>
      <PageHeader
        title='Creator Studio'
        subtitle={`@${me.handle}`}
        below={
          <XTabs
            label='Creator Studio'
            value={tab}
            onChange={(id: Tab) =>
              navigate(id === 'overview' ? to.monetization : `${to.monetization}/${id}`, { replace: true })
            }
            tabs={[...TABS]}
          />
        }
      />
      <div className='pb-16'>
        {tab === 'overview' && <Overview />}
        {tab === 'revenue' && <Revenue />}
        {tab === 'subscriptions' && <Subscriptions />}
        {tab === 'partnerships' && <Partnerships />}
        {tab === 'ads' && <AdsHome />}
      </div>
    </>
  );
}

function Overview(): React.JSX.Element | null {
  const { navigate } = useNav();
  const me = useMe();
  const creator = useCreator();
  const membership = useMembership();
  const now = useTime(60_000);
  if (!me) return null;
  const next = nextPayout(me.id);
  const running = next ? earnings(me.id, next.from, now) : undefined;
  const total = creator.payouts.reduce((sum, p) => sum + p.revenueCents + p.subscriptionCents, 0);
  return (
    <div className='flex flex-col gap-4 p-4'>
      <Card>
        <p className='text-(--x-dim)'>Earned in this period</p>
        <p className='mt-1 text-[40px] leading-12 font-extrabold tabular-nums'>
          {usd((running?.revenueCents ?? 0) + (running?.subscriptionCents ?? 0) + creator.owedCents)}
        </p>
        <p className='text-(--x-dim)'>
          {next
            ? `Next payout ${shortDate(next.at)} · ${usd(total)} paid so far`
            : 'Nothing is switched on yet. Start with one of the programs below.'}
        </p>
      </Card>
      <PayoutAccount />
      {(
        [
          [
            'revenue',
            'Creator Revenue Sharing',
            'Get a share of what ads around your posts bring in, every two weeks.',
            creator.revenueSince
          ],
          [
            'subscriptions',
            'Subscriptions',
            'Followers pay you every month for more of what you do.',
            creator.subsSince
          ],
          ['partnerships', 'Paid partnerships', 'Brands pay for a post that shows their product.', undefined],
          ['ads', 'Promote a post', 'Pay to show one of your posts to more people.', undefined]
        ] as const
      ).map(([id, title, text, since]) => (
        <button
          key={id}
          type='button'
          onClick={() => navigate(`${to.monetization}/${id}`, { replace: true })}
          className='flex items-center gap-3 rounded-2xl border border-(--x-line) p-4 text-left hover:bg-(--x-hover)'
        >
          <span className='min-w-0 flex-1'>
            <b className='block text-[17px]'>{title}</b>
            <span className='text-(--x-dim)'>{text}</span>
          </span>
          {since && (
            <span className='rounded-full bg-(--x-accent-soft) px-2 py-0.5 text-[13px] font-bold text-(--x-accent)'>
              On
            </span>
          )}
          <Icon name='chevron' size={18} className='text-(--x-dim)' />
        </button>
      ))}
      {!isCreatorPlan(membership?.plan) && (
        <Card className='bg-(--x-card)'>
          <b>Premium is the first step</b>
          <p className='mt-1 mb-3 text-(--x-dim)'>
            Revenue sharing and Subscriptions are open to accounts with X Premium or Premium+.
          </p>
          <XButton onClick={() => navigate(to.premium)}>See the plans</XButton>
        </Card>
      )}
      {creator.payouts.length > 0 && (
        <section>
          <h2 className='mb-2 text-xl font-extrabold'>Payouts</h2>
          <ul>
            {creator.payouts.map((p) => (
              <li
                key={p.id}
                className='flex items-center justify-between gap-3 border-b border-(--x-line) py-3'
              >
                <span>
                  <span className='block'>
                    {shortDate(p.from)} – {shortDate(p.to)}
                  </span>
                  <span className='text-[13px] text-(--x-dim)'>
                    {compact(p.impressions)} impressions
                    {p.held ? ` · ${p.held}` : ''}
                  </span>
                </span>
                <b className={cn('tabular-nums', p.held && 'text-(--x-dim)')}>
                  {usd(p.revenueCents + p.subscriptionCents)}
                </b>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function PayoutAccount(): React.JSX.Element {
  const creator = useCreator();
  const list = money.use((s) =>
    Object.values(s.accounts).filter(
      ({ status, kind }) => status === 'active' && kind !== 'savings' && kind !== 'credit' && kind !== 'loan'
    )
  );
  return (
    <Card>
      <b>Payout account</b>
      {list.length ? (
        <div className='-mx-4 mt-1'>
          {list.map((account) => (
            <CheckRow
              key={account.id}
              round
              title={account.name}
              text={`${getBrand(account.institution)?.name ?? account.institution} •••• ${account.number.slice(-4)}`}
              checked={creator.payoutAccountId === account.id}
              onChange={() => setPayoutAccount(account.id)}
            />
          ))}
        </div>
      ) : (
        <>
          <p className='mt-1 mb-3 text-(--x-dim)'>You need a bank account to be paid.</p>
          <XButton look='outline' onClick={() => openApp('bank')}>
            Open a bank account
          </XButton>
        </>
      )}
    </Card>
  );
}

function Rules({ rows }: { rows: Requirement[] }): React.JSX.Element {
  return (
    <ul className='flex flex-col gap-4'>
      {rows.map(({ label, now, needed, met }) => (
        <li key={label} className='flex gap-3'>
          <span
            className={cn(
              'mt-0.5 grid size-5 shrink-0 place-items-center rounded-full',
              met ? 'bg-(--x-repost) text-white' : 'border-2 border-(--x-line-strong)'
            )}
          >
            {met && <Icon name='check' size={12} aria-label='Met' />}
          </span>
          <span className='min-w-0 flex-1'>
            <span className='flex justify-between gap-3'>
              <span>{label}</span>
              {needed > 1 && (
                <span className='shrink-0 text-(--x-dim)'>
                  {compact(now)} / {compact(needed)}
                </span>
              )}
            </span>
            {needed > 1 && (
              <span className='mt-2 block'>
                <Meter value={now} max={needed} tone={met ? 'var(--x-repost)' : undefined} />
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Revenue(): React.JSX.Element | null {
  const me = useMe();
  const creator = useCreator();
  const { attempt, toast } = useActions();
  const [asking, setAsking] = useState(false);
  const now = useTime(60_000);
  if (!me) return null;
  const rows = requirements(me.id, 'revenue', now);
  const ready = rows.every(({ met }) => met);
  const next = nextPayout(me.id);
  const running = next && creator.revenueSince ? earnings(me.id, next.from, now) : undefined;
  return (
    <div className='flex flex-col gap-4 p-4'>
      <h2 className='text-xl font-extrabold'>Creator Revenue Sharing</h2>
      <p className='text-(--x-dim)'>
        X pays you a share of its revenue for the attention your posts get from other people. Paid promotion
        doesn’t count. Payouts go out every two weeks, from {usd(3000)} on.
      </p>
      {running && (
        <Card>
          <p className='text-(--x-dim)'>This period so far</p>
          <p className='text-[31px] leading-10 font-extrabold'>{usd(running.revenueCents)}</p>
          <p className='text-(--x-dim)'>{compact(running.impressions)} impressions</p>
        </Card>
      )}
      <Card>
        <h3 className='mb-4 font-bold'>Eligibility</h3>
        <Rules rows={rows} />
      </Card>
      <PayoutAccount />
      {creator.revenueSince ? (
        <XButton look='outline-danger' size='lg' onClick={() => setAsking(true)}>
          Leave the program
        </XButton>
      ) : (
        <XButton
          size='lg'
          disabled={!ready}
          onClick={() => {
            if (attempt(() => startEarning('revenue')))
              toast('You’re in. Your first payout is in two weeks.');
          }}
        >
          {ready ? 'Join and get paid' : 'Not eligible yet'}
        </XButton>
      )}
      <ConfirmDialog
        open={asking}
        title='Leave revenue sharing?'
        text='What this period earned until now is still paid out. You can join again while you’re eligible.'
        confirm='Leave'
        danger
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          stopEarning('revenue');
        }}
      />
    </div>
  );
}

function Subscriptions(): React.JSX.Element | null {
  const me = useMe();
  const creator = useCreator();
  const { attempt, toast } = useActions();
  const [price, setPrice] = useState(creator.subPriceCents);
  const [asking, setAsking] = useState(false);
  const now = useTime(60_000);
  if (!me) return null;
  const rows = requirements(me.id, 'subs', now);
  const ready = rows.every(({ met }) => met);
  const active = activeSubscribers(creator, now);
  return (
    <div className='flex flex-col gap-4 p-4'>
      <h2 className='text-xl font-extrabold'>Subscriptions</h2>
      <p className='text-(--x-dim)'>
        Your most engaged followers support you with a monthly payment. You keep {Math.round(SUB_SHARE * 100)}
        % of it after payment processing.
      </p>
      {creator.subsSince && (
        <Card>
          <p className='text-(--x-dim)'>Subscribers</p>
          <p className='text-[31px] leading-10 font-extrabold'>{active}</p>
          <p className='text-(--x-dim)'>
            {usd(Math.round(active * creator.subPriceCents * SUB_SHARE))} a month at{' '}
            {usd(creator.subPriceCents)}
          </p>
        </Card>
      )}
      <Card>
        <h3 className='mb-3 font-bold'>Monthly price</h3>
        <div className='flex flex-wrap gap-2'>
          {SUB_PRICES.map((cents) => (
            <Chip key={cents} on={price === cents} onClick={() => setPrice(cents)}>
              {usd(cents)}
            </Chip>
          ))}
        </div>
      </Card>
      {!creator.subsSince && (
        <Card>
          <h3 className='mb-4 font-bold'>Eligibility</h3>
          <Rules rows={rows} />
        </Card>
      )}
      <PayoutAccount />
      {creator.subsSince ? (
        <div className='flex gap-2'>
          <XButton
            size='lg'
            className='flex-1'
            disabled={price === creator.subPriceCents}
            onClick={() => {
              if (attempt(() => startEarning('subs', price))) toast('Your new price is live.');
            }}
          >
            Change the price
          </XButton>
          <XButton look='outline-danger' size='lg' onClick={() => setAsking(true)}>
            Stop
          </XButton>
        </div>
      ) : (
        <XButton
          size='lg'
          disabled={!ready}
          onClick={() => {
            if (attempt(() => startEarning('subs', price))) toast('Subscriptions are open.');
          }}
        >
          {ready ? 'Open Subscriptions' : 'Not eligible yet'}
        </XButton>
      )}
      <ConfirmDialog
        open={asking}
        title='Stop Subscriptions?'
        text='Your subscribers are told, and nobody is charged again.'
        confirm='Stop'
        danger
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          stopEarning('subs');
        }}
      />
    </div>
  );
}
