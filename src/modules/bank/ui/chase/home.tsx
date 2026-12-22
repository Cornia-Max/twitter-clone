import { useMemo } from 'react';
import cn from 'clsx';
import {
  CalendarClock,
  ChevronRight,
  CircleUserRound,
  HandCoins,
  MessageCircle,
  Plus,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Wallet
} from 'lucide-react';
import { clock, HOUR, useNow } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { currentCompany } from '@/world/company';
import { useHoldings } from '@/world/holdings';
import { availableCents, money, usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import { Menu } from '@/ui/menu';
import { chaseAccounts, isDeposit, pendingCents } from '../../engine/accounts';
import { amountDue, dueSoon, isCreditCard, pointsLeft } from '../../engine/credit-card';
import { answerFraud, openAlert } from '../../engine/fraud';
import { snapshot } from '../../engine/insights';
import { midDate } from '../../engine/notice';
import { creditScore, scoreWord } from '../../engine/score';
import { bank } from '../../engine/state';
import { CashTotal } from './cash';
import { Button, Note, title, useNav } from './kit';
import type { ReactNode } from 'react';
import type { MoneyAccount } from '@/contracts/money';

function greetingAt(now: number): string {
  const hour = Number(inHomeTime(now, { hour: 'numeric', hourCycle: 'h23' }));
  return hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

function Tile({ account, current }: { account: MoneyAccount; current?: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  const credit = isCreditCard(account);
  const debt = account.kind === 'loan';
  const due = credit ? amountDue(account) : null;
  const amount = credit || debt ? 0 - account.balanceCents : account.balanceCents;
  const pending = pendingCents(account.id);
  const caption =
    account.status === 'frozen'
      ? 'Restricted'
      : credit
        ? 'Current balance'
        : debt
          ? 'Principal balance'
          : 'Available balance';
  return (
    <button
      type='button'
      aria-current={current ? 'page' : undefined}
      onClick={() => navigate(`/account/${account.id}`)}
      className={cn(
        'block w-full border-t border-[#0a74da] px-4 pt-3 pb-3.5 text-left first:border-t-0 hover:bg-[#f7fafd]',
        current && 'bg-[#eef4ff] shadow-[inset_4px_0_0_#0060f0]'
      )}
    >
      <span className='flex items-center gap-1 text-[14px]'>
        <span className='truncate'>{title(account)}</span>
        <ChevronRight className='size-4 shrink-0' strokeWidth={1.6} />
      </span>
      <span
        className={cn(
          'mt-1.5 block text-right text-[31px] leading-9 font-light tracking-[-0.01em]',
          amount < 0 && 'text-[#bf2155]'
        )}
      >
        {usd(amount)}
      </span>
      <span
        className={cn(
          'block text-right text-[13px]',
          account.status === 'frozen' ? 'font-semibold text-[#bf2155]' : 'text-[#5c5f61]'
        )}
      >
        {caption}
      </span>
      {credit && due && due.minimumCents > 0 && due.dueAt && (
        <span
          className={cn(
            'mt-2 block text-right text-[13px]',
            due.overdue ? 'font-semibold text-[#bf2155]' : 'text-[#101820]'
          )}
        >
          {usd(due.minimumCents)} minimum {due.overdue ? 'was due' : 'due'} {midDate(due.dueAt)}
        </span>
      )}
      {credit && (
        <span className='block text-right text-[13px] text-[#5c5f61]'>
          {usd(Math.max(0, availableCents(account)))} available credit
        </span>
      )}
      {isDeposit(account) && pending !== 0 && (
        <span className='block text-right text-[13px] text-[#5c5f61]'>{usd(Math.abs(pending))} pending</span>
      )}
    </button>
  );
}

function Group({
  name,
  total,
  children
}: {
  name: string;
  total: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section className='overflow-hidden rounded-lg border border-[#0a74da] bg-white'>
      <h3 className='flex items-center justify-between bg-[#005eb8] px-4 py-3 text-[15px] text-white'>
        <span>{name}</span>
        <span>{total}</span>
      </h3>
      {children}
    </section>
  );
}

export function useChase(): MoneyAccount[] {
  const state = money.use((s) => s);
  bank.use((s) => ({ n: s.nicknames, c: s.cards, st: s.statements, d: s.disputes }));
  return useMemo(() => chaseAccounts(state), [state]);
}

function Notices(): React.JSX.Element | null {
  const { navigate } = useNav();
  const { fraud, applications, warned } = bank.use((s) => ({
    fraud: s.fraud,
    applications: s.applications,
    warned: s.warned
  }));
  const cards = money.use((s) => s.cards);
  const accounts = useChase();
  const now = clock.now();
  const check = fraud.length ? openAlert(now) : undefined;
  const offer = applications.find((a) => a.status === 'offer' && (a.offer?.expiresAt ?? 0) > now);
  const question = applications.find((a) => a.status === 'question');
  const soon = accounts.filter(isCreditCard).flatMap((a) => {
    const s = dueSoon(a, now);
    return s ? [{ account: a, due: s.dueAt! }] : [];
  })[0];
  return (
    <>
      {check && (
        <div className='rounded-lg border border-[#d97b0d] bg-white p-4' role='alert'>
          <p className='flex items-center gap-2 font-semibold'>
            <ShieldAlert className='size-5 text-[#d97b0d]' /> Did you make this purchase?
          </p>
          <p className='mt-1 text-[15px]'>
            {usd(check.amountCents)} at {check.merchant} with card ...{cards[check.cardId]?.last4}
          </p>
          <div className='mt-3 grid grid-cols-2 gap-3'>
            <Button kind='secondary' onClick={() => answerFraud(check.id, false)}>
              No
            </Button>
            <Button onClick={() => answerFraud(check.id, true)}>Yes</Button>
          </div>
        </div>
      )}
      {offer && (
        <button
          type='button'
          className='w-full rounded-lg border border-[#128842] bg-white p-4 text-left'
          onClick={() => navigate(`/applications/${offer.id}`)}
        >
          <p className='font-semibold'>Your offer is ready: {usd(offer.offer!.amountCents)}</p>
          <p className='text-[14px] text-[#5c5f61]'>Review the terms by {midDate(offer.offer!.expiresAt)}.</p>
        </button>
      )}
      {question && (
        <button
          type='button'
          className='w-full rounded-lg border border-[#0060f0] bg-white p-4 text-left'
          onClick={() => navigate(`/applications/${question.id}`)}
        >
          <p className='font-semibold'>We have a question about your application</p>
        </button>
      )}
      {soon && (
        <button
          type='button'
          className='flex w-full items-center gap-3 rounded-lg border border-[#d6dade] bg-white p-4 text-left'
          onClick={() => navigate(`/transfer/card/${soon.account.id}`)}
        >
          <CalendarClock className='size-6 shrink-0 text-[#0060f0]' strokeWidth={1.5} />
          <span className='text-[15px]'>
            {soon.due < now
              ? 'Your card payment is past due.'
              : `Your card payment is due ${soon.due - now < 24 * HOUR ? 'today' : midDate(soon.due)}.`}
          </span>
        </button>
      )}
      {warned.level >= 2 && (
        <button
          type='button'
          className='block w-full text-left [&>div]:mx-0 [&>div]:mt-0'
          onClick={() => navigate('/plan/cashflow')}
        >
          <Note tone={warned.level === 3 ? 'error' : 'warning'}>
            {warned.level === 3
              ? 'Payments are overdue and your balance does not cover them.'
              : 'Upcoming payments are more than your balance.'}{' '}
            <u>See what is due</u>
          </Note>
        </button>
      )}
    </>
  );
}

/** Everything the player has with the bank. `side` is the list next to an open account on wide screens. */
export function Home({ side, current }: { side?: boolean; current?: string }): React.JSX.Element {
  const { navigate, surface } = useNav();
  const accounts = useChase();
  const holdings = useHoldings().filter(({ share }) => share > 0);
  const unread = bank.use((s) => s.threads.filter((t) => !t.read).length);
  const now = useNow(60_000);
  const me = getPlayer();
  const today = snapshot(now, usd);
  const deposits = accounts.filter(isDeposit);
  const personal = deposits.filter((a) => a.owner === 'personal');
  const business = deposits.filter((a) => a.owner === 'business');
  const cards = accounts.filter(isCreditCard);
  const loans = accounts.filter((a) => a.kind === 'loan');
  const sum = (list: MoneyAccount[]): number => list.reduce((s, a) => s + a.balanceCents, 0);
  const points = cards.reduce((s, a) => s + pointsLeft(a), 0);
  const company = currentCompany();

  const groups = (
    <div className='space-y-4'>
      {!side && <h2 className='pt-1 text-[21px] font-semibold'>Accounts</h2>}
      {personal.length > 0 && (
        <Group name={`Bank accounts (${personal.length})`} total={usd(sum(personal))}>
          {personal.map((a) => (
            <Tile key={a.id} account={a} current={a.id === current} />
          ))}
        </Group>
      )}
      {business.length > 0 && (
        <Group
          name={company?.legalName ?? `Business accounts (${business.length})`}
          total={usd(sum(business))}
        >
          {business.map((a) => (
            <Tile key={a.id} account={a} current={a.id === current} />
          ))}
        </Group>
      )}
      {cards.length > 0 && (
        <Group name={`Credit cards (${cards.length})`} total={usd(0 - sum(cards))}>
          {cards.map((a) => (
            <Tile key={a.id} account={a} current={a.id === current} />
          ))}
        </Group>
      )}
      {loans.length > 0 && (
        <Group name={`Loans & lines (${loans.length})`} total={usd(0 - sum(loans))}>
          {loans.map((a) => (
            <Tile key={a.id} account={a} current={a.id === current} />
          ))}
        </Group>
      )}
      {!accounts.length && (
        <div className='rounded-lg border border-[#d6dade] bg-white p-6 text-center'>
          <p className='text-lg font-semibold'>You have no open account with us</p>
          <p className='mt-1 mb-4 text-[14px] text-[#5c5f61]'>Your statements stay here for seven years.</p>
          <Button onClick={() => navigate('/open')}>Open an account</Button>
        </div>
      )}
    </div>
  );
  if (side) return <div className='space-y-4 p-4'>{groups}</div>;

  const extras = (
    <div className='space-y-4'>
      <button
        type='button'
        onClick={() => navigate('/plan/credit')}
        className='flex w-full items-center gap-4 rounded-lg border border-[#d6dade] bg-white p-4 text-left hover:bg-[#f7fafd]'
      >
        <span className='text-[30px] leading-none font-light'>{creditScore(now)}</span>
        <span className='flex-1'>
          <span className='block text-[15px] font-semibold'>{scoreWord(creditScore(now))}</span>
          <span className='block text-[13px] text-[#5c5f61]'>Your credit score today</span>
        </span>
        <ChevronRight className='size-5 text-[#0060f0]' />
      </button>
      {points > 0 && (
        <button
          type='button'
          onClick={() => navigate('/benefits')}
          className='flex w-full items-center gap-4 rounded-lg border border-[#d6dade] bg-white p-4 text-left hover:bg-[#f7fafd]'
        >
          <Sparkles className='size-7 text-[#0060f0]' strokeWidth={1.4} />
          <span className='flex-1'>
            <span className='block text-[15px] font-semibold'>{points.toLocaleString('en-US')} points</span>
            <span className='block text-[13px] text-[#5c5f61]'>Worth {usd(points)} as cash back</span>
          </span>
          <ChevronRight className='size-5 text-[#0060f0]' />
        </button>
      )}
      <div className='grid grid-cols-2 gap-4'>
        {[
          { label: 'Open an account', path: '/open', icon: Wallet },
          {
            label: company ? 'Business financing' : 'Cards & loans',
            path: company ? '/loans/apply' : '/open',
            icon: HandCoins
          }
        ].map(({ label, path, icon: Icon }) => (
          <button
            key={label}
            type='button'
            onClick={() => navigate(path)}
            className='rounded-lg border border-[#d6dade] bg-white p-4 text-left hover:bg-[#f7fafd]'
          >
            <Icon className='mb-2 size-6 text-[#0060f0]' strokeWidth={1.4} />
            <span className='text-[14px]'>{label}</span>
          </button>
        ))}
      </div>
      <p className='pt-2 text-center text-[11px] text-[#5c5f61]'>
        Simulated bank. Balances are not real money.
      </p>
    </div>
  );

  const card = today && (
    <button
      type='button'
      onClick={() => navigate(today.path)}
      className='flex w-full items-center gap-3 rounded-lg border border-[#d6dade] bg-white p-4 text-left shadow-[0_1px_4px_rgb(0_0_0/0.12)]'
    >
      <span className='flex size-10 shrink-0 items-center justify-center rounded-full bg-[#e6f0ff] text-[#0060f0]'>
        <TrendingUp className='size-6' strokeWidth={1.6} />
      </span>
      <span className='flex-1'>
        <span className='flex items-center gap-2 text-[15px] font-semibold'>Today&apos;s Snapshot</span>
        <span className='block text-[14px] leading-snug text-[#414042]'>{today.text}</span>
      </span>
      <ChevronRight className='size-5 shrink-0 text-[#0060f0]' />
    </button>
  );
  const pill = 'flex h-9 shrink-0 items-center rounded-full bg-white px-4 text-[14px] text-[#0060f0]';
  const hello = (
    <p className='text-[15px]'>
      {greetingAt(now)}
      {me ? `, ${me.firstName}` : ''} <span className='mx-1.5 opacity-60'>|</span>{' '}
      {inHomeTime(now, { month: 'long', day: 'numeric', year: 'numeric' })}
    </p>
  );
  const chips = (
    <div className='flex gap-2.5 overflow-x-auto [scrollbar-width:none]'>
      <button type='button' className={pill} onClick={() => navigate('/statements')}>
        See statements
      </button>
      <button type='button' className={pill} onClick={() => navigate('/transfer/activity')}>
        Payment history
      </button>
      <Menu
        align='end'
        label='More shortcuts'
        className='w-56 rounded border border-[#ccc] bg-white py-1 text-[15px] text-[#101820] shadow-lg'
        itemClassName='px-4 py-2.5 hover:bg-[#f0f5ff]'
        trigger={
          <button
            type='button'
            aria-label='More shortcuts'
            className='flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-[#0060f0]'
          >
            <Plus className='size-5' strokeWidth={1.8} />
          </button>
        }
        items={[
          { label: 'Send with Zelle', onSelect: () => navigate('/transfer/zelle') },
          { label: 'Cards', onSelect: () => navigate('/cards') },
          {
            label: 'Investments & holdings',
            onSelect: () => navigate('/investments'),
            disabled: !holdings.length
          },
          { label: 'Fees & limits', onSelect: () => navigate('/support/fees') }
        ]}
      />
    </div>
  );

  if (surface === 'web')
    return (
      <div className='h-full overflow-y-auto'>
        <div className={cn('bg-[#005eb8] pt-5 text-white', 'pb-16')}>
          <div className='mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4'>
            {hello}
            {chips}
          </div>
        </div>
        <div
          className={cn(
            'mx-auto grid max-w-6xl items-start gap-5 px-4 pb-10 @3xl:grid-cols-[minmax(0,1fr)_340px]',
            '-mt-11'
          )}
        >
          <div className='space-y-4'>
            <CashTotal />
            {card}
            <Notices />
            {groups}
          </div>
          {extras}
        </div>
      </div>
    );
  return (
    <div className='relative h-full overflow-y-auto bg-[#f5f7f8]'>
      <div className={cn('absolute inset-x-0 top-0 bg-linear-to-b from-[#004b95] to-[#005eb8]', 'h-52')} />
      <div className='relative'>
        <div className='flex h-13 items-center justify-between px-2 text-white'>
          <button
            type='button'
            aria-label={`Messages, ${unread} unread`}
            className='relative flex size-11 items-center justify-center'
            onClick={() => navigate('/support')}
          >
            <MessageCircle className='size-6.5' strokeWidth={1.5} />
            {unread > 0 && (
              <span className='absolute top-1 right-0.5 min-w-4.5 rounded-full bg-[#c4122f] px-1 text-[11px] leading-4.5 font-semibold'>
                {unread}
              </span>
            )}
          </button>
          <button
            type='button'
            aria-label='Profile & settings'
            className='flex size-11 items-center justify-center'
            onClick={() => navigate('/profile')}
          >
            <CircleUserRound className='size-6.5' strokeWidth={1.5} />
          </button>
        </div>
        <div className='space-y-4 px-4 pt-1 text-white'>
          {hello}
          {chips}
        </div>
        <div className='space-y-4 px-4 pt-5 pb-8'>
          <CashTotal />
          {card}
          <Notices />
          {groups}
          {extras}
        </div>
      </div>
    </div>
  );
}
