import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, DAY, MINUTE, useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { BarChart } from '@/ui/charts';
import { HtmlFrame } from '@/ui/html-frame';
import { describeSource, PayWith } from '@/ui/pay-with';
import { playerName } from '@/world/player';
import { arrange, editAccount, pay } from '../../engine/billing';
import { billDocument } from '../../bill';
import { subjectOf } from '../../bill/words';
import { cash, round } from '../../engine/money';
import { clockTime, day } from '../../engine/notices';
import { lineOutage, outage, todayC } from '../../engine/power';
import { billsOf, isDue, local, owedOn, tariffFor } from '../../engine/state';
import { homeEnergy } from '../../engine/usage';
import { Button, Card, Notice } from './look';
import type { PaySource } from '@/contracts/money';
import type { Account, LocalBill } from '../../engine/state';

export interface PageProps {
  account: Account;
  go: (path: string) => void;
}

const methodName = (source: PaySource): string => describeSource(source)?.title ?? 'a method that is gone';

const totalOf = (bills: LocalBill[]): { amount: number; cents: number } => ({
  amount: bills.reduce((sum, bill) => sum + (bill.local?.amount ?? 0), 0),
  cents: bills.reduce((sum, bill) => sum + bill.amountCents, 0)
});

const STATUS: Record<LocalBill['status'], [string, string]> = {
  open: ['Due', 'bg-[#e8f0fa] text-[#114a86]'],
  paid: ['Paid', 'bg-[#e6f4ea] text-[#1e6b34]'],
  overdue: ['Past due', 'bg-[#fdeaec] text-[#b00d26]'],
  collections: ['In collections', 'bg-[#fdeaec] text-[#b00d26]']
};
const Status = ({ bill }: { bill: LocalBill }): React.JSX.Element => {
  const [label, tone] = STATUS[bill.status];
  return (
    <span
      className={cn('rounded-full px-2.5 py-0.5 text-[13px] leading-5 font-semibold whitespace-nowrap', tone)}
    >
      {bill.replaced
        ? 'Replaced'
        : bill.dispute && !bill.dispute.outcome && isDue(bill)
          ? 'Under review'
          : label}
    </span>
  );
};

/** What is wrong right now, in the order that matters. */
function Alerts({ account, go }: PageProps): React.JSX.Element | null {
  useNow(MINUTE / 2);
  const down =
    account.kind === 'electricity' ? outage() : account.kind === 'internet' ? lineOutage() : undefined;
  if (account.status === 'cut')
    return (
      <Notice tone='bad'>
        Your service was disconnected on {day(account.since)} because of an unpaid balance. Pay everything
        that is past due to be reconnected.
      </Notice>
    );
  if (account.status === 'reconnecting' && account.backAt)
    return (
      <Notice>
        Payment received. Your service will be back by {day(account.backAt)}, {clockTime(account.backAt)}.
      </Notice>
    );
  if (account.status === 'closed') return <Notice>This account was closed on {day(account.since)}.</Notice>;
  if (down)
    return (
      <Notice tone='bad'>
        {down.line ? 'Internet is down in your area' : 'There is a power outage in your area'}: {down.cause}.
        Estimated restoration {day(down.expectedAt)}, {clockTime(down.expectedAt)}.{' '}
        <Button tone='link' onClick={() => go('/account/outage')}>
          Outage status
        </Button>
      </Notice>
    );
  return null;
}

function History({
  account,
  bill
}: {
  account: Account;
  bill: LocalBill | undefined;
}): React.JSX.Element | null {
  if (!bill?.usage || !bill.history.length) return null;
  const { unit } = bill.usage;
  const year = bill.history.slice(-12);
  return (
    <BarChart
      data={year.map(({ to, quantity }, i) => ({
        label: new Date(to).toLocaleDateString('en-US', { month: 'short' }),
        value: Math.round(quantity),
        color: i === year.length - 1 ? 'var(--main)' : 'color-mix(in srgb, var(--main) 40%, white)'
      }))}
      height={190}
      formatY={(value) => `${Math.round(value).toLocaleString('en-US')} ${unit}`}
      showValues={false}
      label={`${subjectOf(account.kind)} use per bill`}
    />
  );
}

export function Overview({ account, go }: PageProps): React.JSX.Element {
  const state = local.use((s) => s);
  const bills = billsOf(account.id, state);
  const due = bills.filter(isDue);
  const { amount, cents } = totalOf(due);
  const next = due.at(-1);
  const last = bills.find(({ part, replaced }) => !part && !replaced);
  const dwelling = state.dwelling;
  return (
    <div className='grid gap-5'>
      <div>
        <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Welcome, {playerName()}</h1>
        <p className='text-(--soft)'>
          Account {account.number}
          {dwelling && account.dwellingId === dwelling.id && ` | ${dwelling.address}, ${dwelling.place.city}`}
        </p>
      </div>
      <Alerts account={account} go={go} />
      <div className='grid items-start gap-5 @3xl:grid-cols-[1fr_1.25fr]'>
        <Card title={due.length ? 'Total amount due' : 'You are all paid up'}>
          <p className='font-(family-name:--head) text-[40px] leading-[52px] font-bold'>
            {cash(amount, account.currency)}
          </p>
          {account.currency !== 'USD' && amount > 0 && (
            <p className='text-(--soft)'>{usd(cents)} at the rate of the bill</p>
          )}
          {next && (
            <p className={cn('mt-1', next.status !== 'open' && 'font-semibold text-[#b00d26]')}>
              {next.status === 'open' ? 'Due' : 'Was due'} {day(next.dueAt)}
              {next.holdUntil && next.holdUntil > clock.now() && `, on hold until ${day(next.holdUntil)}`}
            </p>
          )}
          <p className='mt-1 text-[15px] text-(--soft)'>
            {account.autopay ? `AutoPay is on: ${methodName(account.autopay)}` : 'AutoPay is off'}
          </p>
          <div className='mt-5 flex flex-wrap gap-3'>
            {due.length > 0 && <Button onClick={() => go('/account/pay')}>Pay now</Button>}
            {last && (
              <Button tone='line' onClick={() => go(`/account/bills/${last.id}`)}>
                View bill
              </Button>
            )}
          </div>
          {due.some(({ status }) => status !== 'open') && account.providerId && (
            <p className='mt-4 text-[15px]'>
              Cannot pay it all at once?{' '}
              <Button tone='link' onClick={() => go('/account/arrangement')}>
                Set up a payment arrangement
              </Button>
            </p>
          )}
        </Card>
        {last?.usage ? (
          <Card
            title={`Your ${subjectOf(account.kind).toLowerCase()} use`}
            action={
              <Button tone='link' className='text-[15px]' onClick={() => go('/account/usage')}>
                Details
              </Button>
            }
          >
            <History account={account} bill={last} />
          </Card>
        ) : (
          <Card title={account.fixed?.label ?? `Your ${subjectOf(account.kind).toLowerCase()}`}>
            <dl className='grid gap-2'>
              {(last?.lines ?? []).map(({ label, amount: part }, i) => (
                <div key={i} className='flex justify-between gap-4 border-b border-(--line) pb-2'>
                  <dt>{label}</dt>
                  <dd className='font-semibold whitespace-nowrap'>{cash(part, account.currency)}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}
      </div>
      <Card
        title='Recent bills'
        action={
          <Button tone='link' className='text-[15px]' onClick={() => go('/account/bills')}>
            All bills
          </Button>
        }
      >
        <BillRows bills={bills.slice(0, 4)} go={go} />
      </Card>
    </div>
  );
}

const titleOf = (bill: LocalBill): string =>
  bill.part ? `Instalment ${bill.part.index} of ${bill.part.of}` : day(bill.issuedAt);

function BillRows({ bills, go }: { bills: LocalBill[]; go: PageProps['go'] }): React.JSX.Element {
  if (!bills.length)
    return <p className='text-(--soft)'>Your first bill comes at the end of the current period.</p>;
  return (
    <ul>
      {bills.map((bill) => (
        <li key={bill.id} className='border-t border-(--line) first:border-0'>
          <button
            type='button'
            onClick={() => go(`/account/bills/${bill.id}`)}
            className='flex w-full cursor-pointer items-center gap-3 py-3 text-left hover:bg-[#f7f8fa]'
          >
            <span className='min-w-0 flex-1'>
              <span className='block font-semibold text-(--link)'>{titleOf(bill)}</span>
              <span className='block text-[14px] text-(--soft)'>
                {bill.status === 'paid' && bill.paidAt
                  ? `Paid ${day(bill.paidAt)}`
                  : `Due ${day(bill.dueAt)}`}
              </span>
            </span>
            <Status bill={bill} />
            <span className='w-28 text-right font-semibold'>
              {cash(bill.local?.amount ?? 0, bill.currency)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Bills({ account, go }: PageProps): React.JSX.Element {
  const state = local.use((s) => s);
  return (
    <div className='grid gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Bills and payments</h1>
      <Card>
        <BillRows bills={billsOf(account.id, state)} go={go} />
      </Card>
    </div>
  );
}

export function BillPage({ account, go, billId }: PageProps & { billId: string }): React.JSX.Element {
  const bill = local.use((s) => s.bills).find(({ id }) => id === billId);
  const sheet = useMemo(() => bill && billDocument(bill), [bill]);
  const [whole, setWhole] = useState(false);
  if (!bill || !sheet)
    return (
      <Notice tone='bad'>
        We cannot find this bill.{' '}
        <Button tone='link' onClick={() => go('/account/bills')}>
          All bills
        </Button>
      </Notice>
    );
  return (
    <div className='grid gap-4'>
      <div className='flex flex-wrap items-center gap-3'>
        <h1 className='mr-auto font-(family-name:--head) text-[26px] leading-9 font-bold'>
          Bill of {day(bill.issuedAt)}
        </h1>
        <Status bill={bill} />
        {isDue(bill) && (
          <Button onClick={() => go(`/account/pay?bill=${bill.id}`)}>
            Pay {cash(bill.local?.amount ?? 0, bill.currency)}
          </Button>
        )}
        <Button tone='line' className='@3xl:hidden' onClick={() => setWhole(!whole)}>
          {whole ? 'Fit to screen' : 'Full size'}
        </Button>
      </div>
      {bill.dispute && (
        <Notice>
          You disputed this bill on {day(bill.dispute.at)}: {bill.dispute.reason}
          {bill.dispute.outcome
            ? ` Outcome: ${bill.dispute.outcome}`
            : bill.holdUntil
              ? ` Nothing is due until ${day(bill.holdUntil)}.`
              : ''}
        </Notice>
      )}
      <div
        className={cn(
          '@container/sheet border border-(--line) bg-white',
          whole ? 'overflow-x-auto' : 'overflow-hidden'
        )}
      >
        <Sheet html={sheet.html} width={sheet.width} height={sheet.height} whole={whole} account={account} />
      </div>
    </div>
  );
}

/** Paper has one size: it is scaled to the screen like a document in a viewer. */
function Sheet({
  html,
  width,
  height,
  whole,
  account
}: {
  html: string;
  width: number;
  height: number;
  whole: boolean;
  account: Account;
}): React.JSX.Element {
  const [room, setRoom] = useState(0);
  const scale = whole || !room ? 1 : Math.min(1, room / width);
  return (
    <div
      ref={(element) => {
        if (!element) return undefined;
        const watch = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
        watch.observe(element);
        return () => watch.disconnect();
      }}
      style={{ height: height * scale }}
    >
      <div
        style={{
          width,
          height,
          transform: `scale(${scale})`,
          transformOrigin: '0 0',
          marginInline: scale === 1 && !whole ? 'auto' : undefined
        }}
      >
        <HtmlFrame
          html={html}
          title={`Bill of account ${account.number}`}
          style={{ width, height }}
          className='border-0'
        />
      </div>
    </div>
  );
}

export function PayPage({
  account,
  go,
  billId,
  guest
}: PageProps & { billId?: string; guest?: boolean }): React.JSX.Element {
  const state = local.use((s) => s);
  const due = owedOn(account.id, state);
  const now = clock.now();
  // Later instalments wait for their month unless the player ticks them.
  const [chosen, setChosen] = useState<string[]>(() =>
    billId ? [billId] : due.filter(({ part, dueAt }) => !part || dueAt < now + 30 * DAY).map(({ id }) => id)
  );
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ amount: number; at: number; method: string } | null>(null);
  const picked = due.filter(({ id }) => chosen.includes(id));
  const { amount, cents } = totalOf(picked);
  if (done)
    return (
      <div className='mx-auto grid max-w-[560px] gap-5'>
        <Card title='Thank you. We received your payment.'>
          <dl className='grid grid-cols-[auto_1fr] gap-x-6 gap-y-1'>
            <dt className='text-(--soft)'>Amount</dt>
            <dd className='font-semibold'>{cash(done.amount, account.currency)}</dd>
            <dt className='text-(--soft)'>Paid with</dt>
            <dd>{done.method}</dd>
            <dt className='text-(--soft)'>Date</dt>
            <dd>
              {day(done.at)}, {clockTime(done.at)}
            </dd>
            <dt className='text-(--soft)'>Account</dt>
            <dd>{account.number}</dd>
          </dl>
          <Button className='mt-5' onClick={() => go('/account')}>
            {guest ? 'Done' : 'Back to my account'}
          </Button>
        </Card>
        <Alerts account={state.accounts[account.id]} go={go} />
      </div>
    );
  if (!due.length)
    return (
      <Card title='Nothing to pay'>
        <p>Your balance is {cash(0, account.currency)}.</p>
        <Button className='mt-5' onClick={() => go('/account')}>
          {guest ? 'Done' : 'Back to my account'}
        </Button>
      </Card>
    );
  const submit = (): void => {
    if (!source) return;
    setError('');
    let paid = 0;
    // Oldest first: what can be paid is paid.
    for (const bill of [...picked].reverse()) {
      const result = pay(bill.id, source);
      if (!result.ok) {
        setError(
          paid
            ? `${cash(paid, account.currency)} was paid. Then your bank answered: ${result.message}`
            : result.message
        );
        return;
      }
      paid += bill.local?.amount ?? 0;
    }
    setDone({ amount: round(paid, account.currency), at: clock.now(), method: methodName(source) });
  };
  return (
    <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Pay your bill</h1>
      <Card title='What would you like to pay?'>
        {due.map((bill) => (
          <label
            key={bill.id}
            className='flex cursor-pointer items-center gap-3 border-t border-(--line) py-3 first-of-type:border-0'
          >
            <input
              type='checkbox'
              className='size-5 accent-(--main)'
              checked={picked.includes(bill)}
              onChange={(event) =>
                setChosen(
                  due
                    .filter(({ id }) =>
                      id === bill.id ? event.target.checked : picked.some((one) => one.id === id)
                    )
                    .map(({ id }) => id)
                )
              }
            />
            <span className='flex-1'>
              {bill.part
                ? `Instalment ${bill.part.index} of ${bill.part.of}`
                : `Bill of ${day(bill.issuedAt)}`}
              <span
                className={cn(
                  'block text-[14px]',
                  bill.status === 'open' ? 'text-(--soft)' : 'text-[#b00d26]'
                )}
              >
                {bill.status === 'open' ? 'Due' : 'Past due since'} {day(bill.dueAt)}
              </span>
            </span>
            <span className='font-semibold'>{cash(bill.local?.amount ?? 0, bill.currency)}</span>
          </label>
        ))}
      </Card>
      <Card title='Payment method'>
        <PayWith value={source} onChange={setSource} autoSelect />
      </Card>
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button className='h-[52px] text-[18px]' disabled={!source || !picked.length} onClick={submit}>
        Pay {cash(amount, account.currency)}
      </Button>
      {account.currency !== 'USD' && (
        <p className='-mt-2 text-center text-(--soft)'>Your account is charged {usd(cents)}.</p>
      )}
    </div>
  );
}

export function UsagePage({ account }: PageProps): React.JSX.Element {
  const state = local.use((s) => s);
  const now = useNow(MINUTE);
  const last = billsOf(account.id, state).find(({ usage, part, replaced }) => usage && !part && !replaced);
  const today = Math.floor(now / DAY) * DAY;
  const days = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => {
        const from = today - (30 - i) * DAY;
        return {
          label: String(new Date(from).getUTCDate()),
          value: Math.round(homeEnergy(from, from + DAY) * 10) / 10
        };
      }),
    [today]
  );
  const tariff = tariffFor(account);
  const outsideC = todayC(now);
  const average = days.reduce((sum, { value }) => sum + value, 0) / days.length;
  return (
    <div className='grid gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>
        Your {subjectOf(account.kind).toLowerCase()} use
      </h1>
      {account.kind === 'electricity' && (
        <Card title='Last 30 days'>
          <p className='mb-3 text-(--soft)'>
            {average.toFixed(1)} kWh a day on average
            {outsideC !== undefined && `. Outside it is ${Math.round(outsideC)} °C today`}
          </p>
          <BarChart
            data={days}
            height={210}
            color='var(--main)'
            formatY={(value) => `${value} kWh`}
            showValues={false}
            label='kWh per day'
          />
        </Card>
      )}
      <Card title='By bill'>
        {last ? (
          <History account={account} bill={last} />
        ) : (
          <p className='text-(--soft)'>The first reading comes at the end of the current period.</p>
        )}
      </Card>
      {last?.usage && (
        <Card title='Meter'>
          <dl className='grid grid-cols-2 gap-4 @2xl:grid-cols-4'>
            {(
              [
                ['Meter number', account.meter ?? ''],
                [`Reading on ${day(last.from)}`, last.usage.previous.toFixed(1)],
                [`Reading on ${day(last.to)}`, last.usage.current.toFixed(1)],
                ['Rate', tariff?.rate ?? '']
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className='text-[14px] text-(--soft)'>{label}</dt>
                <dd className='font-semibold'>{value}</dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
    </div>
  );
}

export function AutopayPage({ account }: PageProps): React.JSX.Element {
  const live = local.use((s) => s.accounts)[account.id] ?? account;
  const [source, setSource] = useState<PaySource | null>(live.autopay ?? null);
  return (
    <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>AutoPay</h1>
      {live.autopay ? (
        <Card title='AutoPay is on'>
          <p>Every bill is paid on its due date with {methodName(live.autopay)}.</p>
          <Button
            tone='line'
            className='mt-5'
            onClick={() => editAccount(account.id, (draft) => void delete draft.autopay)}
          >
            Turn off AutoPay
          </Button>
        </Card>
      ) : (
        <Card title='Choose how your bills are paid'>
          <PayWith value={source} onChange={setSource} autoSelect />
          <Button
            className='mt-5 w-full'
            disabled={!source}
            onClick={() => source && editAccount(account.id, (draft) => void (draft.autopay = source))}
          >
            Turn on AutoPay
          </Button>
        </Card>
      )}
    </div>
  );
}

export function ArrangementPage({ account, go }: PageProps): React.JSX.Element {
  const state = local.use((s) => s);
  const due = owedOn(account.id, state);
  const parts = due.filter(({ part }) => part);
  const [months, setMonths] = useState(4);
  const [error, setError] = useState('');
  const { amount } = totalOf(due);
  return (
    <div className='mx-auto grid max-w-[640px] grid-cols-[minmax(0,1fr)] gap-5'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Payment arrangement</h1>
      {parts.length ? (
        <Card title='Your arrangement'>
          <BillRows bills={[...parts].sort((a, b) => a.dueAt - b.dueAt)} go={go} />
        </Card>
      ) : !due.length ? (
        <Card>
          <p>Nothing is due, so there is nothing to spread.</p>
        </Card>
      ) : (
        <Card title={`Spread ${cash(amount, account.currency)}`}>
          <label className='block'>
            <span className='flex justify-between font-semibold'>
              <span>Monthly payments</span>
              <span>{months}</span>
            </span>
            <input
              type='range'
              min={2}
              max={12}
              value={months}
              onChange={(event) => setMonths(Number(event.target.value))}
              className='mt-2 w-full accent-(--main)'
            />
          </label>
          <p className='mt-3 font-(family-name:--head) text-[26px] leading-9 font-bold'>
            {cash(round(amount / months, account.currency), account.currency)} a month
          </p>
          <p className='text-(--soft)'>
            The first payment is due within two days. New bills are due as usual.
          </p>
          {error && <Notice tone='bad'>{error}</Notice>}
          <Button
            className='mt-5 w-full'
            onClick={() => {
              const result = arrange(account.id, months);
              if (typeof result === 'string') setError(`This cannot be set up: ${result}.`);
            }}
          >
            Set up arrangement
          </Button>
        </Card>
      )}
    </div>
  );
}
