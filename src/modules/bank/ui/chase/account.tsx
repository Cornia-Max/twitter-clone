import { useMemo, useState } from 'react';
import cn from 'clsx';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Ellipsis,
  FileText,
  HandCoins,
  Pencil,
  Search,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { openSheet, toast } from '@/os/api';
import { availableCents, usd } from '@/world/money';
import { Menu } from '@/ui/menu';
import { shareAccount } from '@/ui/pay';
import {
  cardsOf,
  depositProduct,
  ending,
  isDeposit,
  nameOf,
  pendingCents,
  productOf,
  setAccount,
  txnsOf
} from '../../engine/accounts';
import { monthsLater } from '../../engine/calendar';
import { amountDue, isCreditCard, pointsLeft, settingsOf } from '../../engine/credit-card';
import { cycleOf, OVERDRAFT_FEE } from '../../engine/deposits';
import { directDepositPdf, saveDocument } from '../../engine/documents';
import { CATEGORY_NAMES } from '../../engine/insights';
import { loanOf } from '../../engine/loans';
import { longDate, midDate } from '../../engine/notice';
import { bank } from '../../engine/state';
import styles from '../bank.module.css';
import { confirmPin } from '../kit/pin';
import { useMoney } from '../kit/hooks';
import { LoanCard } from './loans';
import { Button, Chip, Empty, Facts, Field, LinkButton, Note, Row, Screen, title, useNav } from './kit';
import { TxnList } from './txn-list';
import type { ReactNode } from 'react';
import type { MoneyAccount, Txn, TxnCategory } from '@/contracts/money';

/** Asks for a line of text over the screen. */
export const askText = (question: string, value: string, hint?: string): Promise<string | undefined> =>
  openSheet<string>((close) => <TextSheet question={question} value={value} hint={hint} close={close} />);
function TextSheet({
  question,
  value,
  hint,
  close
}: {
  question: string;
  value: string;
  hint?: string;
  close: (text?: string) => void;
}): React.JSX.Element {
  const [text, setText] = useState(value);
  return (
    <form
      className={cn(styles.chase, 'rounded-t-2xl px-2 pt-5 pb-6')}
      onSubmit={(event) => {
        event.preventDefault();
        close(text.trim());
      }}
    >
      <h2 className='px-4 text-lg font-semibold'>{question}</h2>
      <Field label={hint ?? ''} value={text} onChange={setText} maxLength={40} autoFocus />
      <div className='mt-5 grid grid-cols-2 gap-3 px-4'>
        <Button kind='secondary' onClick={() => close()}>
          Cancel
        </Button>
        <Button type='submit'>Save</Button>
      </div>
    </form>
  );
}

interface Filter {
  text: string;
  kind: 'all' | 'in' | 'out' | 'pending';
  category?: TxnCategory;
  days?: number;
}
const matches = (t: Txn, f: Filter, now: number): boolean => {
  if (f.kind === 'in' && t.amountCents <= 0) return false;
  if (f.kind === 'out' && t.amountCents >= 0) return false;
  if (f.kind === 'pending' && t.status !== 'pending') return false;
  if (f.category && t.category !== f.category) return false;
  if (f.days && now - t.at > f.days * 86_400_000) return false;
  const words = f.text.trim().toLowerCase();
  if (!words) return true;
  return `${t.merchant} ${t.memo ?? ''} ${CATEGORY_NAMES[t.category]} ${usd(Math.abs(t.amountCents))} ${(Math.abs(t.amountCents) / 100).toFixed(2)}`
    .toLowerCase()
    .includes(words);
};

function Activity({ account }: { account: MoneyAccount }): React.JSX.Element {
  const { navigate } = useNav();
  const txns = useMoney((s) => txnsOf(account.id, s as never));
  const [filter, setFilter] = useState<Filter>({ text: '', kind: 'all' });
  const [open, setOpen] = useState(false);
  const newest = txns[0]?.at ?? 0;
  const shown = useMemo(() => txns.filter((t) => matches(t, filter, newest)), [txns, filter, newest]);
  const categories = useMemo(() => [...new Set(txns.map((t) => t.category))], [txns]);
  const filtered = filter.kind !== 'all' || filter.category || filter.days || filter.text;
  return (
    <section className='border-t-4 border-[#0a74da] bg-white'>
      <div className='flex items-center gap-2 px-4 pt-4 pb-2'>
        <h2 className='flex-1 text-[15px] tracking-wide'>RECENT TRANSACTIONS</h2>
        <button
          type='button'
          aria-label='Filter'
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className='flex size-10 items-center justify-center text-[#0060f0]'
        >
          <SlidersHorizontal className='size-5' strokeWidth={1.7} />
        </button>
      </div>
      <div className='mx-4 mb-3 flex h-11 items-center gap-2 rounded border border-[#8c8e90] px-3 focus-within:border-[#0060f0]'>
        <Search className='size-4.5 text-[#0060f0]' />
        <input
          value={filter.text}
          onChange={(event) => setFilter({ ...filter, text: event.target.value })}
          placeholder='Search merchant, amount or category'
          aria-label='Search transactions'
          className='min-w-0 flex-1 bg-transparent text-[15px] outline-none'
        />
        {filter.text && (
          <button type='button' aria-label='Clear search' onClick={() => setFilter({ ...filter, text: '' })}>
            <X className='size-4.5' />
          </button>
        )}
      </div>
      {open && (
        <div className='space-y-2 px-4 pb-3'>
          <div className='flex flex-wrap gap-2'>
            {(['all', 'in', 'out', 'pending'] as const).map((kind) => (
              <Chip key={kind} on={filter.kind === kind} onClick={() => setFilter({ ...filter, kind })}>
                {{ all: 'All', in: 'Deposits', out: 'Withdrawals', pending: 'Pending' }[kind]}
              </Chip>
            ))}
            {[30, 90].map((days) => (
              <Chip
                key={days}
                on={filter.days === days}
                onClick={() => setFilter({ ...filter, days: filter.days === days ? undefined : days })}
              >
                Last {days} days
              </Chip>
            ))}
          </div>
          <div className='flex flex-wrap gap-2'>
            {categories.map((category) => (
              <Chip
                key={category}
                on={filter.category === category}
                onClick={() =>
                  setFilter({ ...filter, category: filter.category === category ? undefined : category })
                }
              >
                {CATEGORY_NAMES[category]}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {shown.length ? (
        <TxnList txns={shown} onOpen={(t) => navigate(`/account/${account.id}/txn/${t.id}`)} />
      ) : (
        <Empty title={filtered ? 'Nothing matches your search' : 'No activity yet'}>
          {filtered ? (
            <LinkButton onClick={() => setFilter({ text: '', kind: 'all' })}>
              Clear search and filters
            </LinkButton>
          ) : (
            'Money that comes in or goes out appears here right away.'
          )}
        </Empty>
      )}
    </section>
  );
}

function Actions({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    <div className='grid auto-cols-fr grid-flow-col divide-x divide-[#d6dade] border-t border-[#d6dade]'>
      {children}
    </div>
  );
}
const act =
  'flex h-14 items-center justify-center gap-2 text-[14px] text-[#0060f0] hover:bg-[#f7fafd] disabled:text-[#959595]';

function Details({ account }: { account: MoneyAccount }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [full, setFull] = useState(false);
  bank.use((s) => ({ c: s.cycles, o: s.overdrafts, k: s.cards }));
  const credit = isCreditCard(account);
  const due = credit ? amountDue(account) : null;
  const pending = pendingCents(account.id);
  const settings = settingsOf(account.id);
  const product = depositProduct(account);
  const cycle = cycleOf(account);
  const overdrawn = bank.get().overdrafts[account.id];
  const showNumbers = async (): Promise<void> => {
    if (full) setFull(false);
    else if (await confirmPin('Show account and routing numbers')) setFull(true);
  };
  return (
    <section className='bg-white'>
      <h2 className='px-4 pt-4 pb-1 text-lg'>Account details</h2>
      {credit ? (
        <Facts
          rows={[
            ['Statement balance', usd(due!.statement?.closingCents ?? 0)],
            ['Minimum payment due', usd(due!.minimumCents)],
            due!.dueAt
              ? ['Payment due date', midDate(due!.dueAt)]
              : ['Next closing date', midDate(cycle.nextAt)],
            ['Available credit', usd(Math.max(0, availableCents(account)))]
          ]}
        />
      ) : (
        <Facts
          rows={[
            ['Available balance', usd(account.balanceCents)],
            ['Present balance', usd(account.balanceCents - pending)]
          ]}
        />
      )}
      {open && (
        <Facts
          rows={
            credit
              ? [
                  ['Credit limit', usd(account.creditLimitCents ?? 0)],
                  ['Purchase APR', `${((account.aprBps ?? 0) / 100).toFixed(2)}%`],
                  ['Next closing date', midDate(cycle.nextAt)],
                  [
                    'Automatic payments',
                    settings.autopay === 'off'
                      ? 'Off'
                      : settings.autopay === 'minimum'
                        ? 'Minimum due'
                        : 'Statement balance'
                  ],
                  ['Points', pointsLeft(account).toLocaleString('en-US')],
                  ['Annual fee', usd(productOf(account)?.annualFeeCents ?? 0)],
                  ['Opened', longDate(account.openedAt)]
                ]
              : [
                  pending !== 0 && ['Pending', usd(pending)],
                  ['Account holder', account.holder],
                  [
                    'Account number',
                    <span key='number' className='tabular-nums'>
                      {full ? account.number : `...${account.number.slice(-4)}`}
                    </span>
                  ],
                  full && ['Routing number', account.routing],
                  ['Interest rate', `${((account.aprBps ?? 0) / 100).toFixed(2)}%`],
                  product && [
                    'Monthly service fee',
                    `${usd(product.monthlyFeeCents)}, next on ${midDate(cycle.nextAt)}`
                  ],
                  product?.waiverDailyCents && [
                    'No fee with a daily balance of',
                    usd(product.waiverDailyCents)
                  ],
                  overdrawn && ['Overdrawn since', midDate(overdrawn.since)],
                  ['Opened', longDate(account.openedAt)]
                ]
          }
        />
      )}
      <div className='flex items-center justify-between px-4 py-3'>
        <button
          type='button'
          className='flex items-center gap-1 text-[14px] text-[#0060f0]'
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          {open ? 'Hide details' : 'Show details'}{' '}
          {open ? <ChevronUp className='size-4' /> : <ChevronDown className='size-4' />}
        </button>
        {open && !credit && (
          <LinkButton onClick={() => void showNumbers()}>
            {full ? 'Hide numbers' : 'Show full numbers'}
          </LinkButton>
        )}
      </div>
    </section>
  );
}

export function Account({ id }: { id: string }): React.JSX.Element {
  const { navigate, surface, back } = useNav();
  const account = useMoney((s) => s.accounts[id]);
  bank.use((s) => ({ n: s.nicknames, st: s.statements, l: s.loans }));
  if (!account || account.institution !== 'chase')
    return (
      <Screen title='Account'>
        <Empty title='This account does not exist'>
          <LinkButton onClick={() => navigate('/')}>Go to your accounts</LinkButton>
        </Empty>
      </Screen>
    );
  const credit = isCreditCard(account);
  const deposit = isDeposit(account);
  const loan = loanOf(id);
  const closed = account.status === 'closed';
  const [plastic] = cardsOf(id);
  const due = credit ? amountDue(account) : null;
  const amount = credit || loan ? 0 - account.balanceCents : account.balanceCents;
  const rename = async (): Promise<void> => {
    const name = await askText('Name this account', nameOf(account), 'Only you see this name');
    if (name === undefined) return;
    bank.set((s) => {
      if (name && name !== account.name) s.nicknames[id] = name;
      else delete s.nicknames[id];
    });
  };
  const depositForm = async (): Promise<void> => {
    const path = await saveDocument(
      `Direct deposit form ${account.number.slice(-4)}.pdf`,
      directDepositPdf(id)
    );
    toast(`Saved as ${path.split('/').at(-1)} in Downloads`);
  };
  const close = async (): Promise<void> => {
    if (account.balanceCents !== 0)
      return toast(
        account.balanceCents > 0 ? 'Move the balance to another account first.' : 'Pay what you owe first.'
      );
    if (!(await confirmPin(`Close ${title(account)}?`, 'This cannot be undone. Statements stay available.')))
      return;
    setAccount(id, { status: 'closed' });
    toast('Your account is closed.');
    navigate('/', { replace: true });
  };
  return (
    <Screen title={surface === 'app' ? '' : title(account)} wide tone='band'>
      <div
        className={cn(
          surface === 'app' && 'bg-linear-to-b from-[#004b95] to-[#0a74da] px-4 pt-4 pb-0',
          surface === 'web' && 'px-4 pt-2'
        )}
      >
        <div className='overflow-hidden rounded-t-lg border border-b-0 border-[#d6dade] bg-white'>
          <button
            type='button'
            onClick={() => void rename()}
            className='flex items-center gap-2 px-4 pt-4 text-left text-[15px]'
          >
            {title(account)} <Pencil className='size-3.5 text-[#0060f0]' aria-label='Rename' />
          </button>
          <p
            className={cn(
              'px-4 pt-1 text-[38px] leading-tight font-light tracking-[-0.01em]',
              amount < 0 && 'text-[#bf2155]'
            )}
          >
            {usd(amount)}
          </p>
          <p className='px-4 pb-4 text-[13px] text-[#5c5f61]'>
            {closed
              ? 'This account is closed'
              : credit
                ? 'Current balance'
                : loan
                  ? 'Principal balance'
                  : 'Available balance'}
          </p>
          <Actions>
            {credit && (
              <button
                type='button'
                className={act}
                disabled={closed || account.balanceCents >= 0}
                onClick={() => navigate(`/transfer/card/${id}`)}
              >
                <HandCoins className='size-5' strokeWidth={1.5} /> Pay card
              </button>
            )}
            {deposit && (
              <>
                <button
                  type='button'
                  className={act}
                  disabled={closed}
                  onClick={() => navigate(`/transfer/zelle?from=${id}`)}
                >
                  <HandCoins className='size-5' strokeWidth={1.5} /> Pay
                </button>
                <button
                  type='button'
                  className={act}
                  disabled={closed}
                  onClick={() => navigate(`/transfer/own?from=${id}`)}
                >
                  <ArrowLeftRight className='size-5' strokeWidth={1.5} /> Transfer
                </button>
              </>
            )}
            {loan && (
              <button
                type='button'
                className={act}
                disabled={closed}
                onClick={() => navigate(`/loans/${loan.id}`)}
              >
                <HandCoins className='size-5' strokeWidth={1.5} /> Payments
              </button>
            )}
            {plastic && (
              <button
                type='button'
                className={act}
                disabled={closed}
                onClick={() => navigate(`/cards/${plastic.id}`)}
              >
                <CreditCard className='size-5' strokeWidth={1.5} /> Card
              </button>
            )}
            <Menu
              align='end'
              label='More'
              className='w-64 rounded border border-[#ccc] bg-white py-1 text-[15px] text-[#101820] shadow-lg'
              itemClassName='px-4 py-2.5 hover:bg-[#f0f5ff]'
              trigger={
                <button type='button' aria-label='More' className={cn(act, 'w-full')}>
                  <Ellipsis className='size-6' strokeWidth={1.5} />
                </button>
              }
              items={[
                { label: 'Statements & documents', onSelect: () => navigate(`/statements?account=${id}`) },
                credit &&
                  !closed && {
                    label: 'Automatic payments',
                    onSelect: () => navigate(`/transfer/card/${id}?autopay=1`)
                  },
                credit && { label: 'Rewards', onSelect: () => navigate('/benefits') },
                deposit &&
                  !closed && { label: 'Share account details', onSelect: () => void shareAccount(id) },
                deposit && !closed && { label: 'Direct deposit form', onSelect: () => void depositForm() },
                { label: 'Rename', onSelect: () => void rename() },
                { label: 'Alerts', onSelect: () => navigate('/profile/alerts') },
                !closed && !loan && { label: 'Close account', onSelect: () => void close(), danger: true }
              ]}
            />
          </Actions>
        </div>
      </div>
      <div className='bg-white pb-1 @3xl:mx-4 @3xl:border-x @3xl:border-b @3xl:border-[#d6dade]'>
        {account.status === 'frozen' && (
          <Note tone='error'>
            {credit
              ? 'This card is suspended until the past due amount is paid.'
              : account.balanceCents < 0
                ? 'This account is overdrawn and restricted. Deposits are still possible.'
                : 'This account is restricted. Deposits are still possible, but nothing can be paid.'}{' '}
            <LinkButton onClick={() => navigate('/messages')}>Read our messages</LinkButton>
          </Note>
        )}
        {deposit && account.balanceCents < 0 && account.status === 'active' && (
          <Note tone='warning'>
            You are overdrawn by {usd(0 - account.balanceCents)}. Bring the account back within $50 of zero by
            the end of the next banking day to avoid a fee of {usd(OVERDRAFT_FEE)}.
          </Note>
        )}
        {due?.overdue && (
          <Note tone='error'>
            Your payment is past due. Pay at least {usd(due.minimumCents)} to stop further fees and reports to
            the credit bureaus.
          </Note>
        )}
        {loan && <LoanCard loan={loan} />}
        {!loan && <Details account={account} />}
        {credit && !closed && cycleOf(account).nextAt > 0 && !due?.statement && (
          <p className='px-4 pb-3 text-[13px] text-[#5c5f61]'>
            Your first statement closes on {midDate(cycleOf(account).nextAt)}. The payment is due 25 days
            later.
          </p>
        )}
        <Activity key={id} account={account} />
        {!closed && deposit && (
          <Row
            icon={<FileText strokeWidth={1.4} />}
            onClick={() => navigate(`/statements?account=${id}`)}
            detail={`Next statement ${midDate(monthsLater(cycleOf(account).from, 1, cycleOf(account).day))}`}
          >
            Statements &amp; documents {ending(account)}
          </Row>
        )}
      </div>
      {surface === 'app' && closed && (
        <div className='p-4'>
          <Button kind='secondary' onClick={back}>
            Back
          </Button>
        </div>
      )}
    </Screen>
  );
}
