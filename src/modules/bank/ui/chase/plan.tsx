import { useMemo, useState } from 'react';
import cn from 'clsx';
import { BellRing, ChartPie, ChevronDown, ChevronUp, Gauge, Scale, TrendingDown, Wallet } from 'lucide-react';
import { openUrl } from '@/os/api';
import { BarChart, Donut, LineChart } from '@/ui/charts';
import { plural } from '@/ui/format';
import { useNow } from '@/kernel/clock';
import { inHomeTime } from '@/world/brief';
import { useCompany } from '@/world/company';
import { usd } from '@/world/money';
import { openDebts } from '../../engine/collections';
import { CATEGORY_COLOURS, CATEGORY_NAMES, monthOf, spendingIn } from '../../engine/insights';
import { distress, financialPosition } from '../../engine/insolvency';
import { longDate, midDate } from '../../engine/notice';
import { creditScore, fileOf, rateFile, scoreWord } from '../../engine/score';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { askText } from './account';
import {
  Button,
  Card,
  Chip,
  Empty,
  Facts,
  Heading,
  LinkButton,
  Note,
  parseCents,
  Row,
  Screen,
  Tabs,
  useNav
} from './kit';
import { TxnRow } from './txn-list';
import type { TxnCategory } from '@/contracts/money';

const short = (cents: number): string => usd(cents, { compact: true });

export function PlanHub(): React.JSX.Element {
  const { navigate } = useNav();
  useMoney((s) => s.txns.length);
  const now = useNow(60_000);
  const month = monthOf(now);
  const spending = spendingIn({ from: month.from, to: now + 1 });
  const position = financialPosition(now);
  const debts = bank.use((s) => s.debts) && openDebts();
  const score = creditScore(now);
  return (
    <div className='h-full overflow-y-auto bg-[#f5f7f8]'>
      <div className='mx-auto max-w-[620px] space-y-4 px-4 pb-8'>
        <h1 className='pt-4 text-[21px] font-semibold'>Plan &amp; track</h1>
        <Card>
          <Row
            icon={<ChartPie strokeWidth={1.5} />}
            detail={`${usd(spending.outCents)} out, ${usd(spending.inCents)} in during ${month.label}`}
            onClick={() => navigate('/plan/spending')}
          >
            Spending planner
          </Row>
          <Row
            icon={<Wallet strokeWidth={1.5} />}
            detail={
              Number.isFinite(position.runwayDays)
                ? `At today's pace your money lasts ${position.runwayDays > 720 ? 'more than two years' : `${Math.floor(position.runwayDays)} days`}`
                : 'More comes in than goes out'
            }
            onClick={() => navigate('/plan/cashflow')}
          >
            Cash flow
          </Row>
          <Row
            icon={<Gauge strokeWidth={1.5} />}
            detail={`${score}, ${scoreWord(score).toLowerCase()}`}
            onClick={() => navigate('/plan/credit')}
          >
            Credit Journey
          </Row>
          {debts.length > 0 && (
            <Row
              icon={<Scale strokeWidth={1.5} />}
              detail={`${debts.length} with collectors`}
              onClick={() => navigate('/plan/debts')}
            >
              Past-due debts
            </Row>
          )}
          <Row
            icon={<BellRing strokeWidth={1.5} />}
            detail='What we tell you, and when'
            onClick={() => navigate('/profile/alerts')}
          >
            Alerts
          </Row>
        </Card>
      </div>
    </div>
  );
}

function OwnerFilter({
  owner,
  onChange
}: {
  owner?: 'personal' | 'business';
  onChange: (owner?: 'personal' | 'business') => void;
}): React.JSX.Element | null {
  const both = useMoney(
    (s) =>
      new Set(
        Object.values(s.accounts)
          .filter((a) => a.institution === 'chase')
          .map((a) => a.owner)
      ).size > 1
  );
  if (!both) return null;
  return (
    <div className='flex gap-2 px-4 pt-4'>
      <Chip on={!owner} onClick={() => onChange()}>
        All
      </Chip>
      <Chip on={owner === 'personal'} onClick={() => onChange('personal')}>
        Personal
      </Chip>
      <Chip on={owner === 'business'} onClick={() => onChange('business')}>
        Business
      </Chip>
    </div>
  );
}

export function Spending(): React.JSX.Element {
  const { navigate } = useNav();
  const txns = useMoney((s) => s.txns);
  const budgets = bank.use((s) => s.budgets);
  const now = useNow(60_000);
  const [tab, setTab] = useState<'summary' | 'budget'>('summary');
  const [back, setBack] = useState(0);
  const [owner, setOwner] = useState<'personal' | 'business'>();
  const [open, setOpen] = useState<TxnCategory>();
  const months = useMemo(
    () =>
      [5, 4, 3, 2, 1, 0].map((n) => {
        const m = monthOf(now, n);
        return { n, ...m, ...spendingIn({ from: m.from, to: Math.min(m.to, now + 1) }, owner) };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new transaction changes the sums
    [txns, now, owner]
  );
  const month = months.find((m) => m.n === back) ?? months[5];
  const setBudget = async (category: TxnCategory): Promise<void> => {
    const text = await askText(
      `Monthly budget: ${CATEGORY_NAMES[category]}`,
      budgets[category] ? String(budgets[category] / 100) : '',
      'In dollars. Leave empty for none.'
    );
    if (text === undefined) return;
    const cents = parseCents(text);
    bank.set((s) => {
      if (cents) s.budgets[category] = cents;
      else delete s.budgets[category];
    });
  };
  const biggest = month.categories[0]?.cents ?? 1;
  const planned = [
    ...new Set([...Object.keys(budgets), ...month.categories.map((c) => c.category)])
  ] as TxnCategory[];
  return (
    <Screen title='Spending planner'>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'summary', label: 'Spending summary' },
          { value: 'budget', label: 'Budget' }
        ]}
      />
      <OwnerFilter owner={owner} onChange={setOwner} />
      {tab === 'summary' && (
        <div className='px-2 pt-4'>
          <BarChart
            height={190}
            label='Income and spending per month'
            series={[
              {
                name: 'Income',
                color: '#128842',
                points: months.map((m) => ({ x: m.label.slice(0, 3), y: m.inCents / 100 }))
              },
              {
                name: 'Spending',
                color: '#0060f0',
                points: months.map((m) => ({ x: m.label.slice(0, 3), y: m.outCents / 100 }))
              }
            ]}
            formatY={(y) => short(y * 100)}
            onSelect={(i) => setBack(5 - i)}
          />
        </div>
      )}
      <div className='flex items-center justify-between px-4 pt-3'>
        <button
          type='button'
          aria-label='Month before'
          disabled={back === 5}
          onClick={() => setBack(back + 1)}
          className='size-10 text-xl text-[#0060f0] disabled:text-[#ccc]'
        >
          ‹
        </button>
        <p className='text-base font-semibold'>{month.label}</p>
        <button
          type='button'
          aria-label='Month after'
          disabled={back === 0}
          onClick={() => setBack(back - 1)}
          className='size-10 text-xl text-[#0060f0] disabled:text-[#ccc]'
        >
          ›
        </button>
      </div>
      {tab === 'summary' ? (
        month.categories.length ? (
          <>
            <div className='flex items-center justify-center gap-6 py-4'>
              <Donut
                size={150}
                thickness={20}
                label='Spending by category'
                legend={false}
                data={month.categories.map((c) => ({
                  label: CATEGORY_NAMES[c.category],
                  value: c.cents / 100,
                  color: CATEGORY_COLOURS[c.category] ?? '#adb5bd'
                }))}
              >
                <span className='text-center'>
                  <span className='block text-[17px] font-light'>{short(month.outCents)}</span>
                  <span className='block text-[12px] text-[#5c5f61]'>spent</span>
                </span>
              </Donut>
              <Facts
                rows={[
                  [
                    'In',
                    <span key='i' className='text-[#128842]'>
                      {short(month.inCents)}
                    </span>
                  ],
                  ['Out', short(month.outCents)],
                  ['Left', short(month.inCents - month.outCents)]
                ]}
              />
            </div>
            {month.categories.map((c) => (
              <div key={c.category} className='border-t border-[#e3e6e8]'>
                <button
                  type='button'
                  aria-expanded={open === c.category}
                  onClick={() => setOpen(open === c.category ? undefined : c.category)}
                  className='flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[#f7fafd]'
                >
                  <span
                    className='size-3 shrink-0 rounded-full'
                    style={{ background: CATEGORY_COLOURS[c.category] ?? '#adb5bd' }}
                  />
                  <span className='flex-1 text-[15px]'>
                    {CATEGORY_NAMES[c.category]}
                    <span className='block text-[13px] text-[#5c5f61]'>
                      {Math.round((c.cents / month.outCents) * 100)}%, {c.txns.length}{' '}
                      {c.txns.length === 1 ? 'transaction' : 'transactions'}
                    </span>
                  </span>
                  <span className='text-[15px]'>{usd(c.cents)}</span>
                  {open === c.category ? (
                    <ChevronUp className='size-4 text-[#0060f0]' />
                  ) : (
                    <ChevronDown className='size-4 text-[#0060f0]' />
                  )}
                </button>
                {open === c.category &&
                  [...c.txns]
                    .sort((a, b) => b.at - a.at)
                    .slice(0, 30)
                    .map((t) => (
                      <TxnRow
                        key={t.id}
                        txn={t}
                        onOpen={() => navigate(`/account/${t.accountId}/txn/${t.id}`)}
                      />
                    ))}
              </div>
            ))}
          </>
        ) : (
          <Empty title={`No spending in ${month.label}`} />
        )
      ) : (
        <>
          {planned.map((category) => {
            const spent = month.categories.find((c) => c.category === category)?.cents ?? 0;
            const limit = budgets[category];
            const over = !!limit && spent > limit;
            return (
              <button
                key={category}
                type='button'
                onClick={() => void setBudget(category)}
                className='block w-full border-t border-[#e3e6e8] px-4 py-3 text-left hover:bg-[#f7fafd]'
              >
                <span className='flex justify-between text-[15px]'>
                  <span>{CATEGORY_NAMES[category]}</span>
                  <span className={cn(over && 'font-semibold text-[#bf2155]')}>
                    {usd(spent)} {limit ? `of ${usd(limit)}` : ''}
                  </span>
                </span>
                <span className='mt-2 block h-2 overflow-hidden rounded-full bg-[#e3e6e8]'>
                  <span
                    className={cn('block h-full', over ? 'bg-[#bf2155]' : 'bg-[#0060f0]')}
                    style={{
                      width: `${Math.min(100, (spent / (limit ?? biggest)) * 100)}%`,
                      opacity: limit ? 1 : 0.35
                    }}
                  />
                </span>
                <span className='mt-1 block text-[13px] text-[#5c5f61]'>
                  {limit
                    ? over
                      ? `${usd(spent - limit)} over budget`
                      : `${usd(limit - spent)} left`
                    : 'No budget yet. Tap to set one.'}
                </span>
              </button>
            );
          })}
          {!planned.length && (
            <Empty title='Nothing to budget yet'>Categories appear with your first payments.</Empty>
          )}
        </>
      )}
    </Screen>
  );
}

function Dial({ score }: { score: number }): React.JSX.Element {
  const at = (value: number): [number, number] => {
    const angle = Math.PI * (1 - (value - 300) / 550);
    return [120 + 100 * Math.cos(angle), 116 - 100 * Math.sin(angle)];
  };
  const arc = (from: number, to: number): string => {
    const [x1, y1] = at(from);
    const [x2, y2] = at(to);
    return `M${x1} ${y1}A100 100 0 0 1 ${x2} ${y2}`;
  };
  const [x, y] = at(score);
  return (
    <svg
      viewBox='0 0 240 140'
      className='mx-auto w-72'
      role='img'
      aria-label={`Credit score ${score} of 850`}
    >
      {(
        [
          [300, 598, '#bf2155'],
          [604, 658, '#e08a1e'],
          [664, 778, '#5aa845'],
          [784, 850, '#128842']
        ] as const
      ).map(([from, to, colour]) => (
        <path key={from} d={arc(from, to)} fill='none' stroke={colour} strokeWidth='12' />
      ))}
      <circle cx={x} cy={y} r='10' fill='#fff' stroke='#101820' strokeWidth='3' />
      <text x='120' y='96' textAnchor='middle' fontSize='46' fontWeight='300' fill='#101820'>
        {score}
      </text>
      <text x='120' y='118' textAnchor='middle' fontSize='14' fontWeight='600' fill='#101820'>
        {scoreWord(score)}
      </text>
      <text x='20' y='136' textAnchor='middle' fontSize='11' fill='#5c5f61'>
        300
      </text>
      <text x='220' y='136' textAnchor='middle' fontSize='11' fill='#5c5f61'>
        850
      </text>
    </svg>
  );
}

export function CreditJourney(): React.JSX.Element {
  const { navigate } = useNav();
  const now = useNow(60_000);
  useMoney((s) => s.accounts);
  const { scores, scoreEvents } = bank.use((s) => ({ scores: s.scores, scoreEvents: s.scoreEvents }));
  const [tab, setTab] = useState<'credit' | 'alerts'>('credit');
  const [open, setOpen] = useState<string>();
  const { score, factors } = rateFile(fileOf(now), now);
  const before = scores.findLast((s) => midDate(s.at) !== midDate(now));
  const history = [...scores.slice(-12).map((s) => ({ x: s.at, y: s.score })), { x: now, y: score }];
  return (
    <Screen title='Credit Journey'>
      <Tabs
        value={tab}
        onChange={setTab}
        options={[
          { value: 'credit', label: 'Credit' },
          { value: 'alerts', label: `Report${scoreEvents.length ? ` (${scoreEvents.length})` : ''}` }
        ]}
      />
      {tab === 'credit' ? (
        <>
          <div className='pt-6'>
            <Dial score={score} />
            <p className='pt-1 text-center text-[13px] text-[#5c5f61]'>
              {before && before.score !== score
                ? `${plural(Math.abs(score - before.score), 'point')} ${score > before.score ? 'up' : 'down'} since ${midDate(before.at)}`
                : `As of ${midDate(now)}`}
            </p>
          </div>
          <Heading>Factors that impact your score</Heading>
          <div className='grid grid-cols-2 gap-3 px-4'>
            {factors.map((f) => (
              <button
                key={f.id}
                type='button'
                aria-expanded={open === f.id}
                onClick={() => setOpen(open === f.id ? undefined : f.id)}
                className={cn(
                  'rounded-lg border border-[#d6dade] p-3 text-left hover:bg-[#f7fafd]',
                  open === f.id && 'col-span-2'
                )}
              >
                <span className='block text-[13px] text-[#5c5f61]'>{f.name}</span>
                <span className='block text-[19px] font-light'>{f.value}</span>
                <span className='mt-1 flex items-center gap-1.5 text-[13px]'>
                  <span
                    className={cn(
                      'size-2.5 rounded-full',
                      f.rating === 'Excellent'
                        ? 'bg-[#128842]'
                        : f.rating === 'Good'
                          ? 'bg-[#5aa845]'
                          : f.rating === 'Fair'
                            ? 'bg-[#e08a1e]'
                            : 'bg-[#bf2155]'
                    )}
                  />
                  {f.rating}
                </span>
                {open === f.id && (
                  <span className='mt-2 block text-[14px] text-[#414042]'>
                    {f.about} {f.impact}.
                  </span>
                )}
              </button>
            ))}
          </div>
          {history.length > 2 && (
            <>
              <Heading>Your score over time</Heading>
              <div className='px-3'>
                <LineChart
                  height={170}
                  label='Credit score over time'
                  series={[{ name: 'Score', color: '#0060f0', points: history }]}
                  yDomain={[
                    Math.max(300, Math.min(...history.map((h) => h.y)) - 30),
                    Math.min(850, Math.max(...history.map((h) => h.y)) + 30)
                  ]}
                  formatY={(y) => String(Math.round(y))}
                />
              </div>
            </>
          )}
          <p className='px-4 pt-5 text-[13px] text-[#5c5f61]'>
            The score follows the VantageScore 3.0 idea and is calculated from your accounts, payments and
            applications in this world.
          </p>
        </>
      ) : scoreEvents.length ? (
        [...scoreEvents].reverse().map((e, i) => (
          <Row
            key={i}
            icon={
              e.kind === 'inquiry' ? (
                <Gauge strokeWidth={1.5} />
              ) : (
                <TrendingDown strokeWidth={1.5} className='text-[#bf2155]' />
              )
            }
            detail={`${longDate(e.at)}. ${e.kind === 'inquiry' ? 'Stays for 2 years' : e.kind === 'bankruptcy' ? 'Stays for 10 years' : 'Stays for 7 years'}`}
          >
            {e.text}
          </Row>
        ))
      ) : (
        <Empty title='Nothing negative on your report'>
          Late payments, collections and applications for credit would be listed here.
        </Empty>
      )}
      <div className='px-4 pt-5'>
        <LinkButton onClick={() => navigate('/open')}>See cards you can apply for</LinkButton>
      </div>
    </Screen>
  );
}

const WORDS = [
  'Your money covers what is coming.',
  'Your money lasts less than two months at this pace.',
  'What is due soon is more than you have.',
  'You are insolvent: overdue bills are more than your balance.'
];

export function CashFlow(): React.JSX.Element {
  const { navigate } = useNav();
  useMoney((s) => s.txns.length);
  bank.use((s) => ({ l: s.loans, d: s.debts, t: s.taxPayments }));
  const now = useNow(60_000);
  const company = useCompany();
  const p = financialPosition(now);
  const level = distress(p);
  const months = [2, 1, 0].map((n) => {
    const m = monthOf(now, n);
    return { ...m, ...spendingIn({ from: m.from, to: Math.min(m.to, now + 1) }) };
  });
  const line = (o: (typeof p.upcoming)[number], late: boolean, i: number): React.JSX.Element => (
    <Row
      key={`${o.name}${i}`}
      value={<span className={late ? 'text-[#bf2155]' : ''}>{usd(o.cents)}</span>}
      detail={`${late ? 'Was due' : 'Due'} ${inHomeTime(o.dueAt, { month: 'short', day: 'numeric' })}`}
    >
      {o.name}
    </Row>
  );
  return (
    <Screen title='Cash flow'>
      <Note tone={level === 0 ? 'info' : level === 3 ? 'error' : 'warning'}>
        <b>{WORDS[level]}</b>
        {level > 0 &&
          ' Cut subscriptions you do not need, collect what others owe you, or talk to creditors before a bill is late.'}
      </Note>
      <Facts
        rows={[
          ['Cash you can use', usd(p.liquidCents)],
          ['Everything you owe', usd(p.owedCents)],
          ['Net outflow a month', p.burnCents ? usd(p.burnCents) : 'None'],
          [
            'Money lasts',
            Number.isFinite(p.runwayDays)
              ? p.runwayDays > 720
                ? 'More than 2 years'
                : `${Math.floor(p.runwayDays)} days`
              : 'No end in sight'
          ]
        ]}
      />
      <div className='px-2 pt-5'>
        <BarChart
          height={180}
          label='Money in and out'
          series={[
            {
              name: 'Money in',
              color: '#0f8b8d',
              points: months.map((m) => ({ x: m.label, y: m.inCents / 100 }))
            },
            {
              name: 'Money out',
              color: '#9bd3d0',
              points: months.map((m) => ({ x: m.label, y: m.outCents / 100 }))
            }
          ]}
          formatY={(y) => short(y * 100)}
        />
      </div>
      {p.overdue.length > 0 && <Heading>Overdue</Heading>}
      {p.overdue.map((o, i) => line(o, true, i))}
      <Heading>Next 30 days</Heading>
      {p.upcoming.length ? (
        p.upcoming.map((o, i) => line(o, false, i))
      ) : (
        <p className='px-4 text-[14px] text-[#5c5f61]'>Nothing is due.</p>
      )}
      <div className='space-y-3 p-4 pt-6'>
        {p.overdue.length + p.upcoming.length > 0 && (
          <Button onClick={() => navigate('/transfer/bills')}>Pay bills</Button>
        )}
        {level >= 2 && (
          <Button kind='secondary' onClick={() => openUrl('https://www.uscourts.gov/bankruptcy')}>
            Read about bankruptcy{company ? ' for a business' : ''}
          </Button>
        )}
      </div>
    </Screen>
  );
}

const STAGES = {
  collections: 'With a collection agency',
  suit: 'The collector is suing you',
  judgment: 'A court ordered you to pay',
  paid: 'Paid',
  settled: 'Settled',
  discharged: 'Discharged in bankruptcy',
  stayed: 'On hold by the bankruptcy court'
};
export function Debts(): React.JSX.Element {
  const { navigate } = useNav();
  const debts = Object.values(bank.use((s) => s.debts)).sort((a, b) => b.since - a.since);
  return (
    <Screen title='Past-due debts'>
      {debts.map((d) => (
        <div key={d.id} className='border-b border-[#e3e6e8] px-4 py-4'>
          <div className='flex justify-between text-[15px]'>
            <span>{d.collector}</span>
            <span>{usd(d.amountCents)}</span>
          </div>
          <p className='text-[13px] text-[#5c5f61]'>
            For {d.original}, {d.reference}. Since {midDate(d.since)}.
          </p>
          <p
            className={cn(
              'text-[14px]',
              ['collections', 'suit', 'judgment'].includes(d.stage) && 'text-[#bf2155]'
            )}
          >
            {STAGES[d.stage]}
          </p>
          {d.settleForCents && ['collections', 'suit'].includes(d.stage) && (
            <p className='text-[14px]'>They accept {usd(d.settleForCents)} as full payment.</p>
          )}
          {['collections', 'suit', 'judgment'].includes(d.stage) && (
            <LinkButton
              className='pt-1'
              onClick={() => navigate(`/transfer/bills/${encodeURIComponent(`debt:${d.id}`)}`)}
            >
              Pay this debt
            </LinkButton>
          )}
        </div>
      ))}
      {!debts.length && <Empty title='No past-due debts' />}
    </Screen>
  );
}
