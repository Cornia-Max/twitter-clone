import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Building2,
  Check,
  ChevronRight,
  FileText,
  Landmark,
  LifeBuoy,
  List,
  LogOut,
  Receipt,
  Repeat,
  Search as SearchIcon,
  X
} from 'lucide-react';
import { clock } from '@/kernel/clock';
import { newId } from '@/kernel/ids';
import { mirror, useMirror } from '@/mirror';
import { openApp, toast } from '@/os/api';
import { signOut, useAccount } from '@/world/accounts';
import { money, usd } from '@/world/money';
import { Avatar } from '@/ui/avatar';
import { PayWith } from '@/ui/pay-with';
import { useQuotes, shortName } from '../../engine/book';
import {
  broker,
  DAILY_DEPOSIT,
  deposit,
  INSTANT_FEE,
  INSTANT_LIMIT,
  linkBank,
  SERVICE,
  unlinkBank,
  WIRE_FEE,
  withdraw
} from '../../engine/broker';
import { endChat, openChat, support, tellSupport } from '../../engine/desk';
import { payTax, taxes, yearSoFar } from '../../engine/yearly';
import {
  Choice,
  day,
  Input,
  Labelled,
  Line,
  moment,
  Notice,
  Pill,
  Screen,
  Sheet,
  signedCents,
  Title,
  useNav
} from './kit';
import { NewsList } from './news';
import { StockRow } from './home';
import { usePortfolio } from './portfolio';
import type { ReactNode } from 'react';
import type { Brokerage } from '../../engine/broker';
import type { PaySource } from '@/contracts/money';
import type { TickerItem } from '@/contracts/mirror';

const Item = ({
  icon,
  title,
  sub,
  value,
  onOpen
}: {
  icon?: ReactNode;
  title: string;
  sub?: string;
  value?: string;
  onOpen: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onOpen}
    className='flex w-full items-center gap-4 border-b border-(--rh-line) py-4.5 text-left text-[14px]'
  >
    {icon}
    <span className='min-w-0 flex-1'>
      {title}
      {sub && <span className='block text-[12px] leading-5 text-(--rh-muted)'>{sub}</span>}
    </span>
    {value && <span className='tabular-nums'>{value}</span>}
    <ChevronRight size={16} className='text-(--rh-muted)' />
  </button>
);

export function Account({ own }: { own: Brokerage }): React.JSX.Element {
  const { navigate } = useNav();
  const login = useAccount(SERVICE);
  const { funds, totalCents } = usePortfolio(own);
  return (
    <Screen title='Account'>
      <div className='flex items-center gap-4 pt-4 pb-6'>
        <Avatar src={login?.avatarUrl} name={own.application.legalName} size={52} />
        <div>
          <p className='text-[20px] leading-7'>{own.application.legalName}</p>
          <p className='text-[13px] text-(--rh-muted)'>{login?.email}</p>
        </div>
      </div>
      <Title>Individual investing</Title>
      <div className='space-y-4 border-b border-(--rh-line) py-5'>
        <Line label='Total account value' value={usd(totalCents)} strong />
        <Line label='Individual cash' value={usd(funds.cash)} />
        <Line label='Buying power' value={usd(funds.buyingPower)} />
        {funds.inOrders > 0 && <Line label='Held by orders' value={usd(funds.inOrders)} />}
        {funds.pending > 0 && <Line label='Pending deposits' value={usd(funds.pending)} />}
        {funds.unsettled > 0 && <Line label='Unsettled funds' value={usd(funds.unsettled)} />}
        <Line label='Withdrawable cash' value={usd(funds.withdrawable)} />
        <Line label='Account number' value={own.number} />
      </div>
      <Item
        icon={<Repeat size={19} />}
        title='Transfers'
        sub='Deposit, withdraw, linked banks'
        onOpen={() => navigate('/transfer')}
      />
      <Item icon={<List size={19} />} title='History' onOpen={() => navigate('/history')} />
      <Item icon={<FileText size={19} />} title='Statements' onOpen={() => navigate('/statements')} />
      <Item icon={<Receipt size={19} />} title='Taxes' onOpen={() => navigate('/taxes')} />
      <Item
        icon={<LifeBuoy size={19} />}
        title='Help'
        sub='Chat with support'
        onOpen={() => navigate('/support')}
      />
      <button
        type='button'
        onClick={() => {
          signOut(SERVICE);
          navigate('/', { replace: true });
        }}
        className='flex w-full items-center gap-4 py-5 text-[14px]'
      >
        <LogOut size={19} /> Log out
      </button>
      <p className='pt-4 text-[11px] leading-[17px] text-(--rh-muted)'>
        Everything here is simulated. No real account exists, nothing is traded on a real market and no real
        money moves.
      </p>
    </Screen>
  );
}

/* ------------------------------------------------------- transfers ------------------------------------------------ */

const isBank = (kind: string): boolean => kind === 'checking' || kind === 'savings' || kind === 'business';
const useBanks = (): { id: string; name: string; institution: string; balance: number }[] => {
  const linked = broker.use((s) => s.banks);
  const accounts = money.use((s) => s.accounts);
  return linked.flatMap((id) =>
    accounts[id] && accounts[id].status !== 'closed'
      ? [
          {
            id,
            name: accounts[id].name,
            institution: accounts[id].institution,
            balance: accounts[id].balanceCents
          }
        ]
      : []
  );
};

export function Transfers(): React.JSX.Element {
  const { navigate } = useNav();
  const banks = useBanks();
  return (
    <Screen title='Transfers'>
      <Item title='Deposit' sub='Bank transfer or wire' onOpen={() => navigate('/transfer/deposit')} />
      <Item title='Withdraw' sub='To a linked bank' onOpen={() => navigate('/transfer/withdraw')} />
      <div className='pt-9'>
        <Title>Linked accounts</Title>
      </div>
      {banks.map((b) => (
        <div key={b.id} className='flex items-center gap-4 border-b border-(--rh-line) py-4.5 text-[14px]'>
          <Landmark size={19} />
          <span className='flex-1'>{b.name}</span>
          <button
            type='button'
            className='text-[13px] font-bold text-(--rh-accent)'
            onClick={() => unlinkBank(b.id)}
          >
            Unlink
          </button>
        </div>
      ))}
      <button
        type='button'
        onClick={() => navigate('/transfer/link')}
        className='py-5 text-[13px] font-bold text-(--rh-accent)'
      >
        + Add new account
      </button>
    </Screen>
  );
}

/** Banks are chosen among the accounts the player has in this world. Nothing about a real bank is asked. */
export function LinkBank(): React.JSX.Element {
  const { back } = useNav();
  const accounts = money.use((s) =>
    Object.values(s.accounts).filter((a) => isBank(a.kind) && a.status !== 'closed')
  );
  const linked = broker.use((s) => s.banks);
  const [busy, setBusy] = useState('');
  const link = (id: string): void => {
    setBusy(id);
    setTimeout(() => {
      linkBank(id);
      toast('Bank linked');
      back();
    }, 1400);
  };
  const free = accounts.filter((a) => !linked.includes(a.id));
  return (
    <Screen title='Link your bank'>
      <p className='pt-2 pb-6 text-[15px] leading-6 text-(--rh-muted)'>
        Choose one of your accounts in this world. No login of a real bank is needed or asked for.
      </p>
      {free.map((a) => (
        <button
          key={a.id}
          type='button'
          disabled={!!busy}
          onClick={() => link(a.id)}
          className='flex w-full items-center gap-4 border-b border-(--rh-line) py-4.5 text-left text-[14px]'
        >
          <Building2 size={20} />
          <span className='flex-1'>
            {a.name}
            <span className='block text-[12px] text-(--rh-muted)'>{a.holder ?? ''}</span>
          </span>
          {busy === a.id ? (
            <span className='text-[13px] text-(--rh-muted)'>Connecting…</span>
          ) : (
            <span className='tabular-nums'>{usd(a.balanceCents)}</span>
          )}
        </button>
      ))}
      {!free.length && (
        <>
          <Notice>
            {accounts.length
              ? 'All of your bank accounts are linked already.'
              : 'You don’t have a bank account yet. Open one first, then come back.'}
          </Notice>
          {!accounts.length && (
            <Pill className='mt-5' onClick={() => openApp('bank')}>
              Open a bank account
            </Pill>
          )}
        </>
      )}
    </Screen>
  );
}

export function Move({ kind, own }: { kind: 'deposit' | 'withdraw'; own: Brokerage }): React.JSX.Element {
  const { navigate } = useNav();
  const banks = useBanks();
  const { funds } = usePortfolio(own);
  const [amount, setAmount] = useState('');
  const [bank, setBank] = useState(banks[0]?.id ?? '');
  const [method, setMethod] = useState<'ach' | 'wire' | 'instant'>('ach');
  const [step, setStep] = useState<'edit' | 'review' | 'done'>('edit');
  const [problem, setProblem] = useState<{ title: string; message: string } | null>(null);
  const [settles, setSettles] = useState(0);
  const chosen = banks.find((b) => b.id === bank) ?? banks[0];
  const cents = Math.round((Number(amount.replace(/[$,\s]/g, '')) || 0) * 100);
  const fee =
    method === 'wire' ? WIRE_FEE : method === 'instant' ? Math.max(100, Math.round(cents * INSTANT_FEE)) : 0;
  const submit = (): void => {
    const result =
      kind === 'deposit'
        ? deposit(chosen.id, cents, method === 'wire' ? 'wire' : 'ach')
        : withdraw(chosen.id, cents, method === 'instant' ? 'instant' : 'ach');
    if (!result.ok) {
      setProblem(result);
      return setStep('edit');
    }
    setSettles(result.transfer.settlesAt);
    setStep('done');
  };
  const word = kind === 'deposit' ? 'Deposit' : 'Withdraw';
  if (own.status !== 'active')
    return (
      <Screen title={word}>
        <div className='pt-8'>
          <Notice>
            We’re reviewing your application. You can move money as soon as your account is open.
          </Notice>
        </div>
      </Screen>
    );
  if (!chosen)
    return (
      <Screen
        title={word}
        footer={
          <Pill className='w-full' onClick={() => navigate('/transfer/link')}>
            Link bank account
          </Pill>
        }
      >
        <h2 className='pt-8 text-[28px] leading-9'>Link your bank first</h2>
        <p className='mt-3 text-[15px] leading-6 text-(--rh-muted)'>
          {kind === 'deposit'
            ? 'Money comes from a bank account you own.'
            : 'Money goes to a bank account you own.'}
        </p>
      </Screen>
    );
  if (step === 'done')
    return (
      <Screen
        title={word}
        footer={
          <Pill className='w-full' onClick={() => navigate('/', { replace: true })}>
            Done
          </Pill>
        }
      >
        <span className='mt-10 mb-6 grid size-14 place-items-center rounded-full border-2 border-(--rh-accent) text-(--rh-accent)'>
          <Check size={28} />
        </span>
        <h2 className='text-[28px] leading-9'>
          Your {kind === 'deposit' ? 'deposit' : 'withdrawal'} is on its way
        </h2>
        <p className='mt-3 text-[15px] leading-6 text-(--rh-muted)'>
          {kind === 'deposit'
            ? method === 'wire'
              ? `${usd(cents)} should arrive by ${moment(settles)}.`
              : `You can invest up to ${usd(Math.min(cents, INSTANT_LIMIT))} of it now. Everything settles by ${day(settles)}.`
            : `${usd(cents)} should reach ${chosen.name} by ${moment(settles)}.`}
        </p>
      </Screen>
    );
  if (step === 'review')
    return (
      <Screen
        title='Review transfer'
        onBack={() => setStep('edit')}
        footer={
          <Pill className='w-full' onClick={submit}>
            Submit
          </Pill>
        }
      >
        <p className='pt-8 pb-8 text-[44px] leading-none tracking-[-1px]'>{usd(cents)}</p>
        <div className='space-y-4 border-y border-(--rh-line) py-5'>
          <Line label='From' value={kind === 'deposit' ? chosen.name : 'Individual investing'} />
          <Line label='To' value={kind === 'deposit' ? 'Individual investing' : chosen.name} />
          <Line
            label='Method'
            value={method === 'ach' ? 'Bank transfer' : method === 'wire' ? 'Wire' : 'Instant'}
          />
          <Line label='Fee' value={usd(fee)} />
          <Line
            strong
            label={kind === 'deposit' ? 'Leaves your bank' : 'Leaves your account'}
            value={usd(cents + fee)}
          />
        </div>
      </Screen>
    );
  return (
    <Screen
      title={word}
      footer={
        <Pill
          className='w-full'
          disabled={!cents}
          onClick={() => {
            setProblem(null);
            setStep('review');
          }}
        >
          Review transfer
        </Pill>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (cents) setStep('review');
        }}
      >
        <input
          aria-label='Amount'
          name='amount'
          inputMode='decimal'
          autoFocus
          placeholder='$0'
          value={amount}
          onChange={(e) => {
            const v = e.target.value.replace(/[^\d.]/g, '');
            setProblem(null);
            setAmount(
              v
                ? `$${Number(v.split('.')[0]).toLocaleString('en-US')}${v.includes('.') ? `.${v.split('.')[1].slice(0, 2)}` : ''}`
                : ''
            );
          }}
          className='w-full bg-transparent pt-8 pb-8 text-center text-[52px] leading-none tracking-[-1.5px] text-(--rh-accent) outline-none placeholder:text-(--rh-muted)'
        />
      </form>
      <div className='space-y-5 border-t border-(--rh-line) pt-6'>
        <Labelled label={kind === 'deposit' ? 'From' : 'To'}>
          <Choice
            label='Bank'
            className='w-full'
            value={chosen.id}
            onChange={setBank}
            options={banks.map((b) => ({
              id: b.id,
              label: kind === 'deposit' ? `${b.name} · ${usd(b.balance)}` : b.name
            }))}
          />
        </Labelled>
        <Labelled label='Speed'>
          {kind === 'deposit' ? (
            <Choice
              label='Method'
              className='w-full'
              value={method}
              onChange={setMethod}
              options={[
                { id: 'ach', label: 'Bank transfer · free · about 4 business days' },
                { id: 'wire', label: `Wire · ${usd(WIRE_FEE)} at your bank · same day` }
              ]}
            />
          ) : (
            <Choice
              label='Method'
              className='w-full'
              value={method}
              onChange={setMethod}
              options={[
                { id: 'ach', label: 'Bank transfer · free · 1 to 2 business days' },
                { id: 'instant', label: `Instant · ${INSTANT_FEE * 100}% fee · within 10 minutes` }
              ]}
            />
          )}
        </Labelled>
        <button
          type='button'
          onClick={() => navigate('/transfer/link')}
          className='text-[13px] font-bold text-(--rh-accent)'
        >
          + Add new account
        </button>
        {problem && (
          <div role='alert'>
            <Notice tone='bad'>
              <b className='block'>{problem.title}</b>
              {problem.message}
            </Notice>
          </div>
        )}
        <p className='text-[12px] leading-5 text-(--rh-muted)'>
          {kind === 'deposit'
            ? `Up to ${usd(DAILY_DEPOSIT)} a day by bank transfer. ${usd(INSTANT_LIMIT)} of pending deposits can be invested right away.`
            : `${usd(funds.withdrawable)} can be withdrawn now.`}
        </p>
      </div>
    </Screen>
  );
}

/* -------------------------------------------------------- papers -------------------------------------------------- */

interface Month {
  key: string;
  name: string;
  from: number;
  to: number;
}
function monthsSince(from: number, now: number): Month[] {
  const list: Month[] = [];
  for (
    let d = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1);
    d.getTime() + 31 * 86_400_000 > from && list.length < 60;
    d = new Date(d.getFullYear(), d.getMonth() - 1, 1)
  )
    list.push({
      key: `${d.getFullYear()}-${d.getMonth() + 1}`,
      name: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
      from: d.getTime(),
      to: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime()
    });
  return list.filter((m) => m.to > from);
}

export function Statements({ own, open }: { own: Brokerage; open?: string }): React.JSX.Element {
  const { navigate } = useNav();
  const months = monthsSince(own.openedAt ?? clock.now(), clock.now());
  const txns = money.use((s) => s.txns.filter((t) => t.accountId === own.cashId && t.status !== 'declined'));
  const cash = money.use((s) => s.accounts[own.cashId]?.balanceCents ?? 0);
  const month = months.find((m) => m.key === open);
  if (!month)
    return (
      <Screen title='Statements'>
        <p className='pt-2 pb-4 text-[13px] leading-5 text-(--rh-muted)'>
          Every movement of cash in your account, by month.
        </p>
        {months.map((m) => (
          <Item
            key={m.key}
            icon={<FileText size={19} />}
            title={m.name}
            sub={m.to > clock.now() ? 'So far' : 'Account statement'}
            onOpen={() => navigate(`/statements/${m.key}`)}
          />
        ))}
      </Screen>
    );
  const inside = txns.filter((t) => t.at >= month.from && t.at < month.to).sort((a, b) => a.at - b.at);
  const later = txns.reduce((sum, t) => (t.at >= month.to ? sum + t.amountCents : sum), 0);
  const end = cash - later;
  const start = end - inside.reduce((sum, t) => sum + t.amountCents, 0);
  return (
    <Screen title={month.name}>
      <div className='rounded-[4px] border border-(--rh-line) p-5 @3xl:p-8'>
        <p className='text-[13px] leading-5'>
          <b>Robinhood Securities, LLC</b>
          <br />
          {own.application.legalName}
          <br />
          {own.application.address}
          <br />
          Account {own.number}
        </p>
        <div className='my-6 space-y-3 border-y border-(--rh-line) py-4'>
          <Line label='Opening cash balance' value={usd(start)} />
          <Line strong label='Closing cash balance' value={usd(end)} />
        </div>
        <table className='w-full text-[12px] leading-5'>
          <thead>
            <tr className='text-left text-(--rh-muted)'>
              <th className='pb-2 font-normal'>Date</th>
              <th className='pb-2 font-normal'>Description</th>
              <th className='pb-2 text-right font-normal'>Amount</th>
            </tr>
          </thead>
          <tbody>
            {inside.map((t) => (
              <tr key={t.id} className='border-t border-(--rh-line) align-top'>
                <td className='py-2.5 pr-3 whitespace-nowrap'>
                  {new Date(t.at).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' })}
                </td>
                <td className='py-2.5 pr-3'>
                  {t.merchant}
                  {t.memo && <span className='block text-(--rh-muted)'>{t.memo}</span>}
                </td>
                <td className='py-2.5 text-right tabular-nums'>{signedCents(t.amountCents)}</td>
              </tr>
            ))}
            {!inside.length && (
              <tr>
                <td colSpan={3} className='border-t border-(--rh-line) py-4 text-(--rh-muted)'>
                  No activity in this month.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Screen>
  );
}

export function Taxes(): React.JSX.Element {
  const years = taxes.use((s) => s.years);
  broker.use((s) => s.gains.length + s.dividends.length);
  const [source, setSource] = useState<PaySource | null>(null);
  const [paying, setPaying] = useState<number | null>(null);
  const [error, setError] = useState('');
  const year = new Date(clock.now()).getFullYear();
  const now = yearSoFar(year);
  const rows = (t: typeof now): React.JSX.Element => (
    <div className='space-y-3 py-5'>
      <Line label='Proceeds of sales' value={usd(t.proceedsCents)} />
      <Line label='Cost basis' value={usd(t.costCents)} />
      <Line label='Short-term gain or loss' value={signedCents(t.shortCents)} />
      <Line label='Long-term gain or loss' value={signedCents(t.longCents)} />
      <Line label='Dividends' value={usd(t.dividendCents)} />
      <Line strong label='Estimated federal tax' value={usd(Math.max(0, t.estimateCents))} />
    </div>
  );
  return (
    <Screen title='Taxes'>
      <div className='pt-4'>
        <Title>{year} so far</Title>
      </div>
      {rows(now)}
      <p className='border-t border-(--rh-line) pt-4 text-[12px] leading-5 text-(--rh-muted)'>
        An estimate at 24% for shares held up to a year and 15% for longer ones and dividends. Your 1099 comes
        in the middle of February; the tax is due on April 15.
      </p>
      {Object.values(years)
        .sort((a, b) => b.year - a.year)
        .map((bill) => (
          <section key={bill.year} className='pt-10'>
            <Title
              aside={
                <span className='pb-1 text-[13px] text-(--rh-muted)'>
                  {bill.status === 'open'
                    ? `Due ${day(bill.dueAt)}`
                    : bill.status === 'paid'
                      ? `Paid ${day(bill.paidAt ?? bill.dueAt)}`
                      : bill.status === 'levied'
                        ? 'Taken from your bank'
                        : 'Nothing due'}
                </span>
              }
            >
              Form 1099, {bill.year}
            </Title>
            {rows(bill)}
            {bill.penaltyCents > 0 && (
              <Line label='Penalty and interest' value={usd(bill.penaltyCents)} className='pb-5' />
            )}
            {bill.status === 'open' && (
              <Pill onClick={() => setPaying(bill.year)}>
                Pay {usd(bill.estimateCents + bill.penaltyCents)} to the IRS
              </Pill>
            )}
          </section>
        ))}
      <Sheet open={paying !== null} onClose={() => setPaying(null)} label='Pay taxes'>
        <h2 className='pb-5 text-[20px]'>Pay your {paying} taxes</h2>
        <PayWith value={source} onChange={setSource} autoSelect showBalance />
        {error && (
          <p role='alert' className='pt-3 text-[13px] text-[#ff5000]'>
            {error}
          </p>
        )}
        <Pill
          className='mt-5 w-full'
          disabled={!source}
          onClick={() => {
            const r = payTax(paying!, source!);
            if (r.ok) {
              setPaying(null);
              toast('Payment sent to the IRS');
            } else setError(r.message);
          }}
        >
          Pay
        </Pill>
      </Sheet>
    </Screen>
  );
}

/* -------------------------------------------------------- search -------------------------------------------------- */

function useTickers(query: string): { items: TickerItem[]; loading: boolean } {
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(query), 180);
    return () => clearTimeout(timer);
  }, [query]);
  const wanted = settled.trim();
  const { data, loading } = useMirror(() => (wanted ? mirror.tickers(wanted) : null), [wanted]);
  return { items: wanted && query.trim() ? (data ?? []) : [], loading: loading || settled !== query };
}
export const remember = (symbol: string): void =>
  broker.set((s) => void (s.recent = [symbol, ...s.recent.filter((x) => x !== symbol)].slice(0, 12)));

export function Results({
  query,
  onPick,
  compact
}: {
  query: string;
  onPick: (symbol: string) => void;
  compact?: boolean;
}): React.JSX.Element {
  const { items, loading } = useTickers(query);
  const recent = broker.use((s) => s.recent);
  const quotes = useQuotes(compact || query ? [] : recent);
  if (!query.trim())
    return recent.length ? (
      <div>
        <p className='px-6 pt-4 pb-2 text-[13px] text-(--rh-muted) @3xl:px-4'>Recent</p>
        {recent.map((s) =>
          compact ? (
            <Hit key={s} symbol={s} name='' onPick={() => onPick(s)} />
          ) : (
            <StockRow
              key={s}
              symbol={s}
              sub={quotes[s] ? shortName(quotes[s]!.name) : ' '}
              quote={quotes[s]}
              onOpen={() => onPick(s)}
            />
          )
        )}
      </div>
    ) : (
      <p className='px-6 py-6 text-[13px] text-(--rh-muted) @3xl:px-4'>Search by company or symbol.</p>
    );
  return (
    <div>
      {items.length > 0 && <p className='px-6 pt-4 pb-2 text-[13px] text-(--rh-muted) @3xl:px-4'>Stocks</p>}
      {items.slice(0, compact ? 8 : 30).map((t) => (
        <Hit key={t.symbol} symbol={t.symbol} name={shortName(t.name)} onPick={() => onPick(t.symbol)} />
      ))}
      {!items.length && (
        <p className='px-6 py-6 text-[13px] text-(--rh-muted) @3xl:px-4'>
          {loading ? 'Searching…' : `We were unable to find any results for “${query}”.`}
        </p>
      )}
    </div>
  );
}
const Hit = ({
  symbol,
  name,
  onPick
}: {
  symbol: string;
  name: string;
  onPick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onMouseDown={(e) => e.preventDefault()}
    onClick={onPick}
    className='flex w-full items-center gap-5 px-6 py-3.5 text-left text-[14px] hover:bg-(--rh-soft) @3xl:px-4 @3xl:py-2.5 @3xl:text-[13px]'
  >
    <b className='w-16 shrink-0'>{symbol}</b>
    <span className='truncate'>{name}</span>
  </button>
);

export function SearchScreen(): React.JSX.Element {
  const { navigate } = useNav();
  const [query, setQuery] = useState('');
  return (
    <div>
      <div className='sticky top-0 z-10 bg-(--rh-bg) px-6 pt-4 pb-3'>
        <label className='flex h-11 items-center gap-3 rounded-full bg-(--rh-soft) px-4 text-[15px]'>
          <SearchIcon size={18} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search'
            aria-label='Search stocks'
            className='min-w-0 flex-1 bg-transparent outline-none placeholder:text-(--rh-muted)'
          />
          {query && (
            <button type='button' aria-label='Clear' onClick={() => setQuery('')}>
              <X size={17} />
            </button>
          )}
        </label>
      </div>
      <Results
        query={query}
        onPick={(s) => {
          remember(s);
          navigate(`/stocks/${s}`);
        }}
      />
      {!query && (
        <section className='pb-6'>
          <div className='px-6 @3xl:px-0'>
            <Title>Market news</Title>
          </div>
          <NewsList query='stock market' />
        </section>
      )}
    </div>
  );
}

export function ListEditor({ id }: { id: string }): React.JSX.Element {
  const { navigate, back } = useNav();
  const list = broker.use((s) => ({ list: s.lists.find((l) => l.id === id) })).list;
  const count = broker.use((s) => s.lists.length);
  const [name, setName] = useState(list?.name ?? '');
  const save = (): void => {
    const text = name.trim();
    if (!text) return;
    broker.set((s) => {
      const found = s.lists.find((l) => l.id === id);
      if (found) found.name = text;
      else s.lists.push({ id: newId('list'), name: text, symbols: [] });
    });
    back();
  };
  if (!list && id !== 'new')
    return (
      <Screen title='List'>
        <p className='pt-8 text-[13px]'>This list was deleted.</p>
      </Screen>
    );
  return (
    <Screen
      title={list ? 'Edit list' : 'New list'}
      footer={
        <Pill className='w-full' disabled={!name.trim()} onClick={save}>
          {list ? 'Save' : 'Create list'}
        </Pill>
      }
    >
      <div className='pt-5'>
        <Labelled label='List name'>
          <Input
            name='list'
            value={name}
            maxLength={40}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
        </Labelled>
      </div>
      {list?.symbols.map((symbol) => (
        <div
          key={symbol}
          className='flex items-center justify-between border-b border-(--rh-line) py-3 text-[14px]'
        >
          <button type='button' onClick={() => navigate(`/stocks/${symbol}`)}>
            {symbol}
          </button>
          <button
            type='button'
            aria-label={`Remove ${symbol}`}
            onClick={() =>
              broker.set((s) => {
                const l = s.lists.find((x) => x.id === id);
                if (l) l.symbols = l.symbols.filter((x) => x !== symbol);
              })
            }
            className='grid size-9 place-items-center'
          >
            <X size={17} />
          </button>
        </div>
      ))}
      {list && count > 1 && (
        <button
          type='button'
          className='pt-6 text-[13px] font-bold text-[#ff5000]'
          onClick={() => {
            broker.set((s) => void (s.lists = s.lists.filter((l) => l.id !== id)));
            back();
          }}
        >
          Delete list
        </button>
      )}
    </Screen>
  );
}

/* -------------------------------------------------------- support ------------------------------------------------- */

const TOPICS = [
  'Transfers and linked banks',
  'An order',
  'Account restrictions',
  'Taxes and documents',
  'Something else'
];

export function Support(): React.JSX.Element {
  const { navigate } = useNav();
  const running = support.use((s) => s.chats.some((c) => !c.endedAt));
  return (
    <Screen title='Help'>
      <h2 className='pt-6 pb-6 text-[28px] leading-9'>What do you need help with?</h2>
      {running && <Item title='Continue your chat' onOpen={() => navigate('/support/chat')} />}
      {!running &&
        TOPICS.map((topic) => (
          <Item
            key={topic}
            title={topic}
            onOpen={() => {
              openChat(topic);
              navigate('/support/chat');
            }}
          />
        ))}
    </Screen>
  );
}

export function SupportChatScreen(): React.JSX.Element {
  const { back, navigate } = useNav();
  const chat = support.use((s) => ({ chat: s.chats[s.chats.length - 1] })).chat;
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const count = chat?.messages.length ?? 0;
  useEffect(() => {
    void end.current?.scrollIntoView({ block: 'nearest' });
  }, [count, chat?.waiting]);
  if (!chat) return <Support />;
  const send = (): void => {
    if (!text.trim()) return;
    tellSupport(chat.id, text.trim());
    setText('');
  };
  return (
    <div className='flex h-full flex-col @3xl:mx-auto @3xl:max-w-[640px]'>
      <header className='flex h-14 shrink-0 items-center justify-between px-3'>
        <button type='button' aria-label='Back' onClick={back} className='grid size-10 place-items-center'>
          <ArrowLeft size={22} />
        </button>
        <b className='text-[14px]'>Robinhood Support</b>
        {chat.endedAt ? (
          <span className='w-16' />
        ) : (
          <button type='button' onClick={() => endChat(chat.id)} className='px-3 text-[13px] font-bold'>
            End chat
          </button>
        )}
      </header>
      <div className='min-h-0 flex-1 overflow-y-auto px-5 py-4'>
        <p className='pb-5 text-center text-[12px] text-(--rh-muted)'>
          {moment(chat.startedAt)} · {chat.topic}
        </p>
        {!count && (
          <p className='max-w-[80%] rounded-[18px] bg-(--rh-soft) px-4 py-3 text-[14px] leading-5'>
            You’re in the queue for a specialist. Tell us what happened so they can start right away.
          </p>
        )}
        {chat.messages.map((m) => (
          <div key={m.id} className={`mb-2.5 flex ${m.from === 'player' ? 'justify-end' : ''}`}>
            <p
              className={`max-w-[80%] rounded-[18px] px-4 py-3 text-[14px] leading-5 whitespace-pre-wrap ${m.from === 'player' ? 'bg-(--rh-fill) text-(--rh-on)' : 'bg-(--rh-soft)'}`}
            >
              {m.text}
            </p>
          </div>
        ))}
        {chat.waiting && (
          <p className='w-fit animate-pulse rounded-[18px] bg-(--rh-soft) px-4 py-3 text-[14px]'>…</p>
        )}
        {chat.problem && (
          <p role='alert' className='py-3 text-[13px] leading-5 text-(--rh-muted)'>
            {chat.problem}
          </p>
        )}
        {chat.endedAt && (
          <p className='py-4 text-center text-[13px] text-(--rh-muted)'>
            This chat has ended.{' '}
            <button
              type='button'
              className='font-bold text-(--rh-accent)'
              onClick={() => navigate('/support', { replace: true })}
            >
              Start a new one
            </button>
          </p>
        )}
        <div ref={end} />
      </div>
      {!chat.endedAt && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className='flex items-end gap-2 px-4 pt-2 pb-5'
        >
          <textarea
            rows={1}
            value={text}
            aria-label='Message'
            placeholder='Message'
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            className='field-sizing-content max-h-32 min-h-11 flex-1 resize-none rounded-[22px] border border-(--rh-edge) bg-transparent px-4 py-2.5 text-[14px] leading-[22px] outline-none'
          />
          <button
            type='submit'
            aria-label='Send'
            disabled={!text.trim()}
            className='grid size-11 place-items-center rounded-full bg-(--rh-fill) text-(--rh-on) disabled:opacity-40'
          >
            <ArrowUp size={20} />
          </button>
        </form>
      )}
    </div>
  );
}
