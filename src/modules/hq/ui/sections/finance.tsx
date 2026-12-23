import { useState } from 'react';
import cn from 'clsx';
import { clock, DAY } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { receivingAccount } from '@/world/agreements';
import { money, usd } from '@/world/money';
import { useSeats } from '@/world/seats';
import { BarChart } from '@/ui/charts';
import { fullDate, shortDate } from '@/ui/format';
import { Markdown } from '@/ui/markdown';
import { PayWith } from '@/ui/pay-with';
import { accountsOf, cashOf, periodOf, profitOf, startOfMonth, comparable } from '../../engine/books';
import { monthName } from '../../engine/life';
import { dividendPreview, payIn, payOut, setBudget } from '../../engine/money';
import { payYourself } from '../../engine/seat';
import { nameOf, ownersPart, parentFor } from '../../engine/state';
import { Group } from './group';
import { CashChart, Numbers } from './home';
import {
  Badge,
  Block,
  Button,
  Choice,
  Empty,
  Field,
  LINE,
  MARKS,
  Modal,
  Page,
  QUIET,
  Row,
  useConsole
} from '../kit';
import type { MonthClose } from '@/contracts/hq';
import type { PaySource } from '@/contracts/money';

const big = (cents: number): string => usd(cents || 0, { compact: true });
const parse = (text: string): number => Math.round(Number(text.replace(/[^\d.]/g, '')) * 100) || 0;

function Statement({ month, before }: { month: MonthClose; before?: MonthClose }): React.JSX.Element {
  const rows: [string, number, number | undefined, boolean?][] = [
    ['Revenue', month.revenueCents, before?.revenueCents],
    ['Cost of serving customers', -month.variableCents, before && -before.variableCents],
    ['Payroll', -month.payrollCents, before && -before.payrollCents],
    ['Everything else', -month.otherCents, before && -before.otherCents],
    ['Result', profitOf(month), before && profitOf(before), true],
    ['One-off items', month.oneOffCents, before?.oneOffCents],
    [
      month.to > clock.now() - 60_000 ? 'Cash now' : 'Cash at the end',
      month.cashCents,
      before?.cashCents,
      true
    ]
  ];
  return (
    <table className='w-full text-[13px] tabular-nums'>
      <thead>
        <tr className={cn('border-b text-[12px]', LINE, QUIET)}>
          <th className='py-1.5 pr-2 pl-3.5 text-left font-medium'>US dollars</th>
          <th className='px-2 py-1.5 text-right font-medium last:pr-3.5'>This month</th>
          {before && <th className='py-1.5 pr-3.5 pl-2 text-right font-medium'>Before</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, now, then, strong]) => (
          <tr
            key={label}
            className={cn('border-b last:border-b-0', LINE, strong ? 'font-semibold' : 'font-normal')}
          >
            <th scope='row' className='py-1.5 pr-2 pl-3.5 text-left [font-weight:inherit]'>
              {label}
            </th>
            <td
              className={cn(
                'px-2 py-1.5 text-right last:pr-3.5',
                now < 0 && strong && 'text-[#b3261e] dark:text-[#ff9b93]'
              )}
            >
              {big(now)}
            </td>
            {before && <td className={cn('py-1.5 pr-3.5 pl-2 text-right', QUIET)}>{big(then ?? 0)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PayIn({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const [amount, setAmount] = useState('');
  const [source, setSource] = useState<PaySource | null>(null);
  const [error, setError] = useState('');
  const parent = parentFor(firm);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Put money into ${firm.name}`}
      footer={
        <Button
          look='main'
          disabled={(!source && !parent) || parse(amount) < 100}
          onClick={() => {
            const result = payIn(firm.id, source, parse(amount));
            if (result.ok) onClose();
            else setError(result.message);
          }}
        >
          Pay in {parse(amount) ? usd(parse(amount)) : ''}
        </Button>
      }
    >
      <Field
        label='Amount in US dollars'
        inputMode='decimal'
        value={amount}
        autoFocus
        error={error}
        onChange={(e) => {
          setAmount(e.target.value);
          setError('');
        }}
        hint={
          ownersPart(firm) < 1
            ? `${parent ? `The part of ${parent.name}` : 'Your part of the company'} stays the same; the others get this for free.`
            : undefined
        }
      />
      {parent ? (
        <p>It comes from the books of {parent.name}.</p>
      ) : (
        <PayWith
          label='From'
          value={source}
          onChange={setSource}
          variant='select'
          autoSelect
          allowNew={false}
          showBalance
        />
      )}
    </Modal>
  );
}

function PayOut({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const [amount, setAmount] = useState('');
  const [error, setError] = useState('');
  const accounts = Object.values(money.use((s) => s.accounts)).filter(
    ({ kind, status }) => (kind === 'checking' || kind === 'savings') && status === 'active'
  );
  const [to, setTo] = useState(receivingAccount({})?.id ?? '');
  const cents = parse(amount);
  const { mine, others, monthsLeft } = dividendPreview(firm, cents);
  const parent = parentFor(firm);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Take money out of ${firm.name}`}
      footer={
        <Button
          look='main'
          disabled={cents < 100 || (!to && !parent)}
          onClick={() => {
            const result = payOut(
              firm.id,
              cents,
              accounts.find(({ id }) => id === to)
            );
            if (result.ok) onClose();
            else setError(result.message);
          }}
        >
          Pay the dividend
        </Button>
      }
    >
      <Field
        label='Dividend in US dollars, for all shareholders'
        inputMode='decimal'
        value={amount}
        autoFocus
        error={error}
        onChange={(e) => {
          setAmount(e.target.value);
          setError('');
        }}
        hint={`The company has ${usd(cashOf(firm) ?? 0)}.`}
      />
      {parent ? (
        <p>
          It goes into the books of {parent.name}, which owns {firm.name}.
        </p>
      ) : accounts.length ? (
        <Choice
          label='To'
          value={to}
          onChange={setTo}
          options={accounts.map((a) => ({ value: a.id, label: `${a.name}, ${usd(a.balanceCents)}` }))}
        />
      ) : (
        <p>You need a bank account first.</p>
      )}
      {cents >= 100 && (
        <dl className={cn('space-y-1 rounded-[5px] border p-3', LINE)}>
          <div className='flex justify-between'>
            <dt>{parent ? `${parent.name} gets` : 'You get'}</dt>
            <dd className='font-semibold tabular-nums'>{usd(mine)}</dd>
          </div>
          {others > 0 && (
            <div className='flex justify-between'>
              <dt>The other shareholders get</dt>
              <dd className='tabular-nums'>{usd(others)}</dd>
            </div>
          )}
          {Number.isFinite(monthsLeft) && (
            <div
              className={cn('flex justify-between', monthsLeft < 3 && 'text-[#b3261e] dark:text-[#ff9b93]')}
            >
              <dt>Left in the company</dt>
              <dd>{monthsLeft < 0 ? 'More than there is' : `${monthsLeft.toFixed(1)} months of costs`}</dd>
            </div>
          )}
        </dl>
      )}
    </Modal>
  );
}

/** The money belongs to the company. It can be done, and it is seen. */
function PayYourself({ onClose }: { onClose: () => void }): React.JSX.Element {
  const { firm } = useConsole();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const cents = parse(amount);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Pay yourself from ${firm.name}`}
      footer={
        <Button
          look='danger'
          disabled={cents < 100 || !reason.trim()}
          onClick={() => {
            const result = payYourself(firm.id, cents, reason);
            if (result.ok) onClose();
            else setError(result.message);
          }}
        >
          Transfer {cents ? usd(cents) : ''}
        </Button>
      }
    >
      <p className={QUIET}>
        This is not your money. Finance sees the transfer and asks, and the board hears of it. Without a good
        reason it can cost you the job, or end in court.
      </p>
      <Field
        label='Amount in US dollars'
        inputMode='decimal'
        value={amount}
        autoFocus
        error={error}
        onChange={(e) => {
          setAmount(e.target.value);
          setError('');
        }}
        hint={`The company has ${usd(cashOf(firm) ?? 0, { compact: true })}.`}
      />
      <Field label='What for' value={reason} onChange={(e) => setReason(e.target.value)} />
    </Modal>
  );
}

function Budgets(): React.JSX.Element {
  const { firm } = useConsole();
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  return (
    <Block title='Budgets, a month' flush>
      {firm.budgets.map((b) => (
        <Row key={b.name} className='py-1.5'>
          <span className='min-w-0 flex-1 truncate'>{b.name}</span>
          <span className='tabular-nums'>{usd(b.cents)}</span>
          <Button look='ghost' onClick={() => (setName(b.name), setAmount(String(b.cents / 100)))}>
            Change
          </Button>
        </Row>
      ))}
      <form
        className='space-y-2.5 p-3.5'
        onSubmit={(event) => {
          event.preventDefault();
          setBudget(firm.id, name.trim(), parse(amount));
          setName('');
          setAmount('');
        }}
      >
        <div className='grid grid-cols-2 gap-2'>
          <Field label='For' placeholder='Marketing' value={name} onChange={(e) => setName(e.target.value)} />
          <Field
            label='US dollars'
            inputMode='decimal'
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <Button type='submit' disabled={!name.trim() || !amount.trim()}>
          Set budget
        </Button>
        <p className={cn('text-[12px]', QUIET)}>
          On top of what the company spends today. Whoever gets it tells you what they will do with it.
        </p>
      </form>
    </Block>
  );
}

export function Finance(): React.JSX.Element {
  const { firm, go, rest } = useConsole();
  const seat = useSeats().find(({ companyId, status }) => companyId === firm.id && status === 'active');
  const [modal, setModal] = useState<'in' | 'out' | null>(null);
  const now = clock.now();
  const closed = firm.months;
  const month = closed.find((m) => String(m.to) === rest[0]);
  if (month) {
    const last = closed[closed.indexOf(month) - 1];
    const before = last && comparable(last, month) ? last : undefined;
    return (
      <Page
        parent={{ label: 'Finance', path: '/finance' }}
        title={month.report?.title ?? monthName(month)}
        sub={
          month.report
            ? `${monthName(month)}. ${nameOf(month.report.by)}, ${fullDate(month.report.at)}`
            : `${shortDate(month.from)} to ${shortDate(month.to)}`
        }
      >
        <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_380px]'>
          <Block>
            {month.report ? (
              <Markdown className='max-w-[68ch] text-[14px] leading-[1.55]' text={month.report.body} />
            ) : (
              <Empty>The report for this month has not been written yet.</Empty>
            )}
          </Block>
          <Block title='Statement' flush>
            <Statement month={month} before={before} />
          </Block>
        </div>
      </Page>
    );
  }
  const start = Math.max(startOfMonth(now), firm.business?.at ?? 0);
  const running = now - start > DAY / 4 ? periodOf(firm, start, now) : null;
  const bank = accountsOf(firm);
  return (
    <Page
      title='Finance'
      sub={
        firm.kind === 'own'
          ? 'Straight from your business accounts.'
          : 'The books, as the finance team keeps them.'
      }
      actions={
        firm.kind === 'held' ? (
          <>
            {!seat && <Button onClick={() => setModal('in')}>Put money in</Button>}
            <Button onClick={() => setModal('out')}>{seat ? 'Pay yourself' : 'Take money out'}</Button>
          </>
        ) : (
          <Button onClick={() => openApp('bank')}>Open the bank</Button>
        )
      }
    >
      <Numbers />
      {firm.kind === 'own' && !bank.length && (
        <Block className='mb-4'>
          <Empty>{firm.name} has no business account yet, so there are no books. Open one at a bank.</Empty>
        </Block>
      )}
      <div className='grid items-start gap-4 @4xl/console:grid-cols-[minmax(0,1fr)_340px]'>
        <div className='min-w-0 space-y-4'>
          <Group />
          <Block title='Cash'>
            <CashChart days={180} />
          </Block>
          {closed.length > 1 && (
            <Block title='Revenue and costs by month' className={MARKS}>
              <BarChart
                label='Revenue and costs by month'
                height={200}
                xType='category'
                series={[
                  {
                    name: 'Revenue',
                    color: 'var(--mark)',
                    points: closed
                      .slice(-12)
                      .map((m) => ({ x: monthName(m).split(' ')[0].slice(0, 3), y: m.revenueCents / 100 }))
                  },
                  {
                    name: 'Costs',
                    color: '#9aa1ab',
                    points: closed.slice(-12).map((m) => ({
                      x: monthName(m).split(' ')[0].slice(0, 3),
                      y: (m.revenueCents - profitOf(m)) / 100
                    }))
                  }
                ]}
                formatY={(y) => usd(y * 100, { compact: true })}
              />
            </Block>
          )}
          <Block title='Monthly reports' flush>
            {[...closed].reverse().map((m) => (
              <Row key={m.to} onClick={() => go(`/finance/${m.to}`)}>
                <span className='w-28 shrink-0 font-medium'>{monthName(m)}</span>
                <span className={cn('min-w-0 flex-1 truncate', QUIET)}>
                  {m.report?.title ?? 'Report not written yet'}
                </span>
                <span className={cn('tabular-nums', profitOf(m) < 0 && 'text-[#b3261e] dark:text-[#ff9b93]')}>
                  {big(profitOf(m))}
                </span>
              </Row>
            ))}
            {!closed.length && (
              <Empty>
                The first month closes on{' '}
                {shortDate(new Date(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 1).getTime())}.
                The report arrives then.
              </Empty>
            )}
          </Block>
          {firm.kind === 'held' && (
            <Block title='One-off payments' flush>
              {firm.ledger
                .slice(-20)
                .reverse()
                .map((e) => (
                  <Row key={e.id} className='py-1.5'>
                    <span className={cn('w-16 shrink-0', QUIET)}>{shortDate(e.at)}</span>
                    <span className='min-w-0 flex-1 truncate'>{e.what}</span>
                    <span className='tabular-nums'>{usd(e.cents, { sign: true })}</span>
                  </Row>
                ))}
              {!firm.ledger.length && <Empty>Nothing out of the ordinary was paid yet.</Empty>}
            </Block>
          )}
        </div>
        <div className='min-w-0 space-y-4'>
          {running && (
            <Block title={`${monthName({ from: start, to: now }).split(' ')[0]} so far`} flush>
              <Statement month={running} />
            </Block>
          )}
          {firm.kind === 'held' && <Budgets />}
          {firm.effects.length > 0 && (
            <Block title='What moves the numbers' flush>
              {firm.effects
                .slice(-10)
                .reverse()
                .map((e) => (
                  <Row key={e.id} className='items-start py-1.5'>
                    <span className='min-w-0 flex-1'>
                      {e.why}
                      <span className={cn('block text-[12px]', QUIET)}>{shortDate(e.at)}</span>
                    </span>
                    <Badge
                      tone={
                        (e.on === 'costs' || e.on === 'spend' || e.on === 'payroll' ? -e.by : e.by) > 0
                          ? 'good'
                          : 'bad'
                      }
                    >
                      {e.on === 'spend' || e.on === 'payroll'
                        ? `costs ${usd(e.by, { compact: true, sign: true })}`
                        : e.on === 'people'
                          ? `staff ${e.by > 0 ? '+' : ''}${Math.round(e.by)}`
                          : `${e.on} ${e.by > 0 ? '+' : ''}${(e.by * 100).toFixed(Math.abs(e.by) < 0.1 ? 1 : 0)}${e.on === 'reputation' || e.on === 'mood' ? '' : '%'}`}
                    </Badge>
                  </Row>
                ))}
            </Block>
          )}
        </div>
      </div>
      {modal === 'in' && <PayIn onClose={() => setModal(null)} />}
      {modal === 'out' &&
        (seat ? <PayYourself onClose={() => setModal(null)} /> : <PayOut onClose={() => setModal(null)} />)}
    </Page>
  );
}
