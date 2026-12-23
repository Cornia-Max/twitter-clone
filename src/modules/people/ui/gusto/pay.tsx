import { useState } from 'react';
import cn from 'clsx';
import { CircleCheck, Download, Lock } from 'lucide-react';
import { MINUTE, useNow } from '@/kernel/clock';
import { openApp } from '@/os/api';
import { plural } from '@/ui/format';
import { useCompany, useEmployees } from '@/world/company';
import { availableCents, money } from '@/world/money';
import { sumLines } from '../../engine/pay';
import {
  bankDay,
  changeSetup,
  draftRows,
  isUnpaid,
  nextRun,
  submitRun,
  totalsOf,
  yearToDate
} from '../../engine/payroll';
import { whenText } from '../../engine/situation';
import { employeeById, payroll, staff } from '../../engine/state';
import { dayAt, dayText, parseDay } from '../../engine/worktime';
import { UpNext } from './home';
import {
  amount,
  Btn,
  Card,
  csv,
  dayOf,
  Facts,
  FIELD,
  Fold,
  full,
  Head,
  lastFirst,
  LINK,
  Note,
  Nothing,
  Page,
  Pill,
  saveText,
  spanOf,
  Title,
  To,
  useNav
} from './kit';
import { SettleNote } from './settings';
import type { PayrollRow, PayrollRun } from '../../engine/types';

const KIND: Record<PayrollRun['kind'], string> = {
  regular: 'Biweekly payroll',
  dismissal: 'Final paycheck',
  offcycle: 'Bonus'
};
export function StatusPill({ run }: { run: PayrollRun }): React.JSX.Element {
  if (isUnpaid(run)) return <Pill tone='bad'>Not paid</Pill>;
  return {
    open: <Pill tone='blue'>Open</Pill>,
    processing: <Pill tone='warn'>On its way</Pill>,
    paid: <Pill tone='good'>Paid</Pill>,
    failed: <Pill tone='bad'>Returned by the bank</Pill>,
    missed: <Pill>Skipped</Pill>
  }[run.status];
}

/** What is due, and everything that was paid. */
export function Pay(): React.JSX.Element {
  const { navigate } = useNav();
  const { runs, setup } = payroll.use();
  const next = nextRun(runs);
  const past = runs.filter((r) => r.status !== 'open').reverse();
  return (
    <Page
      title='Pay'
      action={
        <Btn look='line' onClick={() => navigate('/pay/contractors')}>
          Pay contractors
        </Btn>
      }
    >
      {setup?.suspended && (
        <div className='mb-5'>
          <SettleNote />
        </div>
      )}
      <Title>Up next</Title>
      {next ? <UpNext run={next} /> : <Nothing title='No payday is planned' />}
      <label className='mt-4 flex cursor-pointer items-start gap-3 text-[15px] leading-6'>
        <input
          type='checkbox'
          className='mt-1 size-4 accent-(--g-teal)'
          checked={!!setup?.autopilot}
          onChange={({ target }) => changeSetup({ autopilot: target.checked })}
        />
        <span>
          <b className='font-semibold'>Autopilot</b>
          <span className='block text-(--g-soft)'>
            Gusto runs payroll the day before the deadline. It still fails when the account is empty.
          </span>
        </span>
      </label>
      <Title>Pay history</Title>
      {past.length ? (
        <ul className='divide-y divide-(--g-line) border-y border-(--g-line)'>
          {past.map((run) => (
            <li key={run.id}>
              <button
                type='button'
                className='flex w-full items-center gap-3 py-3.5 text-left text-[15px] leading-6 hover:bg-[#f9fdfc]'
                onClick={() => navigate(`/payrolls/${run.id}`)}
              >
                <span className='min-w-0 flex-1'>
                  <b className='block font-semibold'>
                    {KIND[run.kind]}
                    {run.kind !== 'regular' && run.rows[0] ? `, ${run.rows[0].name}` : ''}
                  </b>
                  <span className='block text-[14px] text-(--g-soft)'>
                    Payday {dayOf(run.payday, { weekday: true, year: true })} ·{' '}
                    {plural(run.rows.length, 'person', 'people')}
                  </span>
                </span>
                <span className='text-right font-semibold'>{full(run.debitCents)}</span>
                <StatusPill run={run} />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className='text-[15px] text-(--g-soft)'>Payrolls you have run appear here.</p>
      )}
    </Page>
  );
}

const TOP = { to: '/pay', label: 'Pay' };
export function Run({ id }: { id: string }): React.JSX.Element {
  const run = payroll.use((s) => s.runs.find((r) => r.id === id));
  const [again, setAgain] = useState(false);
  if (!run)
    return (
      <Page title='Pay' up={TOP}>
        <Nothing title='This payroll no longer exists' />
      </Page>
    );
  return run.status === 'open' || again ? (
    <Wizard run={run} onDone={() => setAgain(false)} />
  ) : (
    <Receipt run={run} onRetry={() => setAgain(true)} />
  );
}

/* ------------------------------------------------------- running it ---------------------------------------------- */

const STEPS = ['Hours and earnings', 'Review and submit'];
function Wizard({ run, onDone }: { run: PayrollRun; onDone: () => void }): React.JSX.Element {
  const [step, setStep] = useState(run.status === 'open' ? 0 : 1);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState('');
  const { navigate } = useNav();
  const setup = payroll.use((s) => s.setup);
  staff.use();
  useEmployees();
  const now = useNow(MINUTE);
  const bonuses = Object.fromEntries(Object.entries(extra).map(([who, text]) => [who, amount(text)]));
  const rows = draftRows(run, bonuses);
  const totals = totalsOf(rows);
  const early = now < Date.parse(`${run.from}T00:00:00Z`);
  if (!rows.length)
    return (
      <Page title={KIND[run.kind]} up={TOP}>
        <Nothing
          title='Nobody to pay in this period'
          text={`${spanOf(run)}. Whoever starts in time is added here on the first day. If nobody does, the payday passes and nothing is taken from your bank.`}
        >
          <Btn look='line' onClick={() => openApp('linkedin', '/hiring')}>
            Open hiring
          </Btn>
        </Nothing>
      </Page>
    );
  return (
    <div className='flex h-full flex-col'>
      <div className='min-h-0 flex-1 overflow-y-auto'>
        <Page
          wide
          up={TOP}
          title={step ? 'Review and submit' : 'Hours and earnings'}
          text={
            step
              ? 'Check the numbers once more. After you submit, the money is taken from your bank.'
              : `${spanOf(run)}. Salaried people are filled in. Add bonuses where you like.`
          }
        >
          {run.status === 'open' && (
            <ol className='mb-6 grid grid-cols-2 gap-2 text-[14px] font-semibold'>
              {STEPS.map((name, i) => (
                <li
                  key={name}
                  aria-current={i === step ? 'step' : undefined}
                  className={i <= step ? '' : 'text-(--g-soft)'}
                >
                  <span
                    className={cn(
                      'mb-2 block h-1.5 rounded-full',
                      i <= step ? 'bg-(--g-coral)' : 'bg-[#e6e6e6]'
                    )}
                  />
                  {name}
                </li>
              ))}
            </ol>
          )}
          {step === 0 ? (
            <Sheet
              rows={rows}
              extra={extra}
              onExtra={(who, text) => setExtra((x) => ({ ...x, [who]: text }))}
            />
          ) : (
            <Review run={run} rows={rows} />
          )}
          {early && step === 0 && (
            <p className='mt-3 text-[14px] text-(--g-soft)'>This pay period has not started yet.</p>
          )}
        </Page>
      </div>
      <div className='flex shrink-0 flex-wrap items-center justify-end gap-3 border-t border-(--g-line) bg-white px-4 py-3 @4xl:px-8'>
        <p className='min-w-0 flex-1 basis-40 text-[14px] leading-5'>
          {problem ? (
            <span role='alert' className='font-medium text-(--g-red)'>
              {problem}
            </span>
          ) : (
            <span className='text-(--g-soft)'>
              {run.status === 'open'
                ? `Run it before ${whenText(run.deadline)}`
                : 'The money arrives two banking days after you submit.'}
            </span>
          )}
        </p>
        {step === 1 && run.status === 'open' && (
          <Btn look='line' onClick={() => setStep(0)}>
            Back
          </Btn>
        )}
        {step === 0 ? (
          <Btn onClick={() => setStep(1)}>Review summary</Btn>
        ) : (
          <Btn
            disabled={!!setup?.suspended}
            onClick={() => {
              const result = submitRun(run.id, { bonuses });
              if (!result.ok) return setProblem(result.message);
              onDone();
              navigate(`/payrolls/${run.id}`, { replace: true });
            }}
          >
            Submit payroll {full(totals.debitCents)}
          </Btn>
        )}
      </div>
    </div>
  );
}

const CELL = 'border border-[#a5a5a5] px-3 py-2.5 whitespace-nowrap';
const HEAD = cn(CELL, 'bg-(--g-box) text-left align-middle font-semibold text-(--g-soft)');
function Sheet({
  rows,
  extra,
  onExtra
}: {
  rows: PayrollRow[];
  extra: Record<string, string>;
  onExtra: (id: string, text: string) => void;
}): React.JSX.Element {
  const sum = (pick: (r: PayrollRow) => number): number => rows.reduce((total, r) => total + pick(r), 0);
  return (
    <div className='overflow-x-auto'>
      <table className='w-full border-collapse text-[15px] leading-6'>
        <thead>
          <tr>
            {['Employees', 'Total pay', 'Rate', 'Regular hrs', 'Time off hrs', 'Bonus'].map((h) => (
              <th key={h} className={HEAD}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className='text-(--g-soft)'>
          {rows.map((r) => (
            <tr key={r.employeeId} className='hover:bg-[#f9fdfc]'>
              <td className={CELL}>
                <To to={`/people/${r.employeeId}/pay`}>{lastFirst(r.name)}</To>
              </td>
              <td className={cn(CELL, 'text-right')}>{full(r.grossCents)}</td>
              <td className={cn(CELL, 'text-right')}>
                <Lock size={15} className='mr-2 inline -translate-y-0.5' />
                {full(r.salaryCents).replace('.00', '')}/yr
              </td>
              <td className={cn(CELL, 'text-right')}>{(r.hours - r.leaveHours).toFixed(2)}</td>
              <td className={cn(CELL, 'text-right')}>{r.leaveHours.toFixed(2)}</td>
              <td className={cn(CELL, 'p-1!')}>
                <input
                  value={extra[r.employeeId] ?? ''}
                  inputMode='decimal'
                  aria-label={`Bonus for ${r.name}`}
                  placeholder='$0.00'
                  className={cn(
                    FIELD,
                    'h-9 min-w-[110px] border-transparent! text-right focus:border-black!'
                  )}
                  onChange={({ target }) => onExtra(r.employeeId, target.value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className='bg-(--g-box) font-semibold'>
          <tr>
            <td className={CELL}>
              <span className='flex justify-between gap-6'>
                Total <span>{rows.length}</span>
              </span>
            </td>
            <td className={cn(CELL, 'text-right')}>{full(sum((r) => r.grossCents))}</td>
            <td className={CELL} />
            <td className={cn(CELL, 'text-right')}>{sum((r) => r.hours - r.leaveHours).toFixed(2)}</td>
            <td className={cn(CELL, 'text-right')}>{sum((r) => r.leaveHours).toFixed(2)}</td>
            <td className={cn(CELL, 'text-right')}>{full(sum((r) => r.bonusCents))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function Review({ run, rows }: { run: PayrollRun; rows: PayrollRow[] }): React.JSX.Element {
  const totals = totalsOf(rows);
  const setup = payroll.use((s) => s.setup);
  const account = money.use((s) => (setup ? s.accounts[setup.accountId] : undefined));
  const free = account ? availableCents(account) : 0;
  return (
    <div className='space-y-4'>
      {free < totals.debitCents && run.status !== 'paid' && run.status !== 'processing' && (
        <Note tone='bad'>
          There is only {full(free)} in {account?.name ?? 'your account'}. The bank would return this payroll
          and nobody would be paid.
        </Note>
      )}
      <Card className='border-(--g-edge) px-5 py-1'>
        <Facts
          rows={[
            [
              'Total payroll',
              full(
                totals.grossCents +
                  totals.employerTaxCents +
                  rows.reduce((sum, r) => sum + sumLines(r.benefits), 0)
              )
            ],
            [
              'Withdrawal amount',
              <b key='w' className='font-semibold text-(--g-text)'>
                {full(run.status === 'open' ? totals.debitCents : run.debitCents)}
              </b>
            ],
            ['Bank account', account ? `${account.name} ··${account.number.slice(-4)}` : 'Closed'],
            ['Payday', dayOf(run.payday, { weekday: true, year: true })]
          ]}
        />
      </Card>
      <Fold title='What will get taxed and debited'>
        <Facts
          rows={[
            ['Net pay', full(totals.netCents)],
            ...taxLines(rows, 'taxes').map(([l, c]): [string, string] => [`${l}, withheld`, full(c)]),
            ...taxLines(rows, 'employerTaxes').map(([l, c]): [string, string] => [`${l}, yours`, full(c)]),
            totals.benefitCents > 0 && ['Benefits', full(totals.benefitCents)]
          ]}
        />
      </Fold>
      <Fold title='What your employees worked and take home' open>
        <Table
          head={['Employees', 'Hours', 'Gross pay', 'Taxes and deductions', 'Net pay']}
          rows={rows.map((r) => [
            run.status === 'open' ? (
              lastFirst(r.name)
            ) : (
              <To key='n' to={`/payrolls/${run.id}/${r.employeeId}`}>
                {lastFirst(r.name)}
              </To>
            ),
            r.hours.toFixed(2),
            full(r.grossCents),
            full(sumLines(r.taxes) + sumLines(r.deductions)),
            full(r.netCents)
          ])}
          foot={[
            'Total',
            rows.reduce((sum, r) => sum + r.hours, 0).toFixed(2),
            full(totals.grossCents),
            full(totals.grossCents - totals.netCents),
            full(totals.netCents)
          ]}
        />
      </Fold>
      <Fold title='What your company will pay'>
        <Table
          head={['Employees', 'Gross pay', 'Company taxes', 'Company benefits', 'Subtotal']}
          rows={rows.map((r) => [
            lastFirst(r.name),
            full(r.grossCents),
            full(sumLines(r.employerTaxes)),
            full(sumLines(r.benefits)),
            full(r.grossCents + sumLines(r.employerTaxes) + sumLines(r.benefits))
          ])}
        />
      </Fold>
    </div>
  );
}
/** The same tax over all people. */
export function taxLines(rows: PayrollRow[], key: 'taxes' | 'employerTaxes'): [string, number][] {
  const out = new Map<string, number>();
  for (const row of rows)
    for (const { label, cents } of row[key]) out.set(label, (out.get(label) ?? 0) + cents);
  return [...out];
}
export function Table({
  head,
  rows,
  foot
}: {
  head: string[];
  rows: React.ReactNode[][];
  foot?: React.ReactNode[];
}): React.JSX.Element {
  return (
    <table className='w-full border-collapse text-[14px] leading-6'>
      <thead>
        <tr>
          {head.map((h, i) => (
            <th
              key={h}
              className={cn(
                'border-b border-(--g-edge) px-2 py-2 font-semibold',
                i ? 'text-right' : 'text-left'
              )}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells, n) => (
          <tr key={n}>
            {cells.map((cell, i) => (
              <td
                key={i}
                className={cn(
                  'border-b border-(--g-line) px-2 py-2 whitespace-nowrap',
                  i && 'text-right text-(--g-soft)'
                )}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
      {foot && (
        <tfoot>
          <tr>
            {foot.map((cell, i) => (
              <td key={i} className={cn('px-2 py-2 font-semibold whitespace-nowrap', i && 'text-right')}>
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

/* ------------------------------------------------------- afterwards ---------------------------------------------- */

const journal = (run: PayrollRun): string =>
  csv([
    [
      'Employee',
      'Title',
      'Hours',
      'Gross pay',
      'Employee taxes',
      'Deductions',
      'Net pay',
      'Company taxes',
      'Company benefits'
    ],
    ...run.rows.map((r) => [
      r.name,
      r.title,
      r.hours,
      ...[
        r.grossCents,
        sumLines(r.taxes),
        sumLines(r.deductions),
        r.netCents,
        sumLines(r.employerTaxes),
        sumLines(r.benefits)
      ].map((c) => (c / 100).toFixed(2))
    ])
  ]);
function Receipt({ run, onRetry }: { run: PayrollRun; onRetry: () => void }): React.JSX.Element {
  const late = isUnpaid(run) || run.status === 'failed';
  const now = useNow(MINUTE);
  const days = run.owedSince ? Math.floor((now - run.owedSince) / 86_400_000) : 0;
  return (
    <Page
      up={TOP}
      title={KIND[run.kind]}
      text={run.from === run.to ? undefined : spanOf(run)}
      action={
        <>
          <StatusPill run={run} />
          {run.rows.length > 0 && (
            <Btn look='line' onClick={() => saveText(`payroll-${run.payday}.csv`, journal(run))}>
              <Download size={18} /> CSV
            </Btn>
          )}
        </>
      }
    >
      <div className='space-y-4'>
        {late && (
          <Note tone='bad' action={<Btn onClick={onRetry}>Run it now</Btn>}>
            <b className='font-semibold'>
              {run.status === 'failed' ? 'Your bank returned the debit.' : 'This payday was missed.'}
            </b>{' '}
            {plural(run.rows.length, 'person has', 'people have')} not been paid
            {days > 0 ? ` for ${plural(days, 'day')}` : ''}.{' '}
            {run.rows.some((row) => !row.contractor)
              ? 'Wages that stay unpaid end with the labor commissioner.'
              : 'Contractors who are not paid stop working, and then go to court.'}
          </Note>
        )}
        {run.status === 'processing' && (
          <Note>
            <span className='flex items-center gap-2'>
              <CircleCheck size={22} className='shrink-0 text-(--g-teal)' /> Payroll is submitted. The money
              lands on{' '}
              {dayText(run.arrivesAt ? dayAt(run.arrivesAt) : bankDay(parseDay(run.payday)!), {
                weekday: true
              })}
              .
            </span>
          </Note>
        )}
        {run.rows.length ? (
          <Review run={run} rows={run.rows} />
        ) : (
          <Nothing
            title='Nobody worked in this period'
            text='Nothing was paid and nothing was taken from your bank.'
          />
        )}
      </div>
    </Page>
  );
}

/** One paycheck of one person. */
export function Payslip({ runId, employeeId }: { runId: string; employeeId: string }): React.JSX.Element {
  const run = payroll.use((s) => s.runs.find((r) => r.id === runId));
  const row = run?.rows.find((r) => r.employeeId === employeeId);
  const company = useCompany();
  if (!run || !row)
    return (
      <Page title='Paycheck' up={TOP}>
        <Nothing title='There is no such paycheck' />
      </Page>
    );
  const e = employeeById(employeeId);
  const ytd = yearToDate(employeeId, run.payday);
  const lines = [
    [
      'Earnings',
      [
        ...(row.bonusCents < row.grossCents
          ? [{ label: `Regular, ${row.hours} hours`, cents: row.grossCents - row.bonusCents }]
          : []),
        ...(row.bonusCents ? [{ label: 'Bonus', cents: row.bonusCents }] : [])
      ]
    ],
    ['Employee taxes withheld', row.taxes],
    ['Employee deductions', row.deductions],
    ['Paid by the company', [...row.employerTaxes, ...row.benefits]]
  ] as const;
  const plain = [
    `${company?.legalName}`,
    `Earnings statement for ${row.name}`,
    `Pay period ${spanOf(run)}`,
    `Payday ${dayOf(run.payday, { year: true })}`,
    '',
    ...lines.flatMap(([title, list]) =>
      list.length ? [title, ...list.map((l) => `  ${l.label}: ${full(l.cents)}`), ''] : []
    ),
    `Net pay: ${full(row.netCents)}`,
    `This year: ${full(ytd.grossCents)} gross, ${full(ytd.taxCents)} taxes, ${full(ytd.netCents)} net`
  ].join('\n');
  return (
    <Page
      up={{ to: `/payrolls/${run.id}`, label: dayOf(run.payday, { year: true }) }}
      title='Paycheck'
      action={
        <Btn
          look='line'
          onClick={() =>
            saveText(`paycheck-${row.name.toLowerCase().replace(/\W+/g, '-')}-${run.payday}.txt`, plain)
          }
        >
          <Download size={18} /> Download
        </Btn>
      }
    >
      <Card className='p-5 @2xl:p-8'>
        <div className='flex flex-wrap items-start justify-between gap-4 border-b border-(--g-line) pb-5'>
          <span className='flex items-center gap-3'>
            {e && <Head id={e.actorId} size={48} />}
            <span className='text-[15px] leading-6'>
              <To to={`/people/${employeeId}`} className={LINK}>
                {row.name}
              </To>
              <span className='block text-(--g-soft)'>{row.title}</span>
            </span>
          </span>
          <span className='text-[14px] leading-6 text-(--g-soft) @2xl:text-right'>
            {company?.legalName}
            <br />
            {spanOf(run)}
            <br />
            Payday {dayOf(run.payday, { year: true })}
          </span>
        </div>
        <p className='mt-5 text-[15px] text-(--g-soft)'>Net pay</p>
        <p className='text-[32px] leading-10 font-semibold'>{full(row.netCents)}</p>
        {isUnpaid(run) && <Pill tone='bad'>Not paid yet</Pill>}
        <div className='mt-5 grid gap-x-10 gap-y-6 @2xl:grid-cols-2'>
          {lines.map(
            ([title, list]) =>
              list.length > 0 && (
                <section key={title}>
                  <h2 className='border-b border-(--g-edge) pb-2 text-[15px] font-semibold'>{title}</h2>
                  {list.map((l) => (
                    <p
                      key={l.label}
                      className='flex justify-between gap-4 border-b border-(--g-line) py-2 text-[14px]'
                    >
                      <span className='text-(--g-soft)'>{l.label}</span>
                      {full(l.cents)}
                    </p>
                  ))}
                </section>
              )
          )}
          <section>
            <h2 className='border-b border-(--g-edge) pb-2 text-[15px] font-semibold'>This year</h2>
            {[
              ['Gross pay', ytd.grossCents],
              ['Taxes', ytd.taxCents],
              ['Net pay', ytd.netCents]
            ].map(([label, cents]) => (
              <p
                key={label}
                className='flex justify-between gap-4 border-b border-(--g-line) py-2 text-[14px]'
              >
                <span className='text-(--g-soft)'>{label}</span>
                {full(Number(cents))}
              </p>
            ))}
          </section>
        </div>
      </Card>
    </Page>
  );
}
