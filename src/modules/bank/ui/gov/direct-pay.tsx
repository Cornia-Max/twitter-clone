import { useState } from 'react';
import cn from 'clsx';
import { Check, Landmark } from 'lucide-react';
import { clock, DAY } from '@/kernel/clock';
import { openUrl } from '@/os/api';
import { currentCompany } from '@/world/company';
import { money, usd } from '@/world/money';
import { getPlayer } from '@/world/player';
import { longDate } from '../../engine/notice';
import { bank } from '../../engine/state';
import { STANDARD_DEDUCTION } from '../../engine/tax-math';
import {
  entityName,
  estimateDue,
  fileReturn,
  payTax,
  quarters,
  taxEntities,
  taxPosition,
  yearStart
} from '../../engine/taxes';
import { dayOf } from '../../engine/calendar';
import styles from '../bank.module.css';
import { useMoney } from '../kit/hooks';
import {
  AccountTiles,
  accountTitle,
  Alert,
  FlagStrip,
  Go,
  GovButton,
  GovInput,
  Nav,
  Tiles,
  useNav
} from './kit';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { TaxPosition } from '../../engine/taxes';
import type { TaxEntity, TaxPayment } from '../../engine/types';

const IRS_BLUE = '#00599c';
const formOf = (entity: TaxEntity): string => (entity === 'corporation' ? 'Form 1120' : 'Form 1040');

/** This year, and every earlier one in which something was earned, paid or filed. */
function yearsOf(entity: TaxEntity): number[] {
  const now = dayOf(clock.now()).year;
  const first = Math.min(...money.get().txns.map((t) => t.at), clock.now());
  const list = [now];
  for (let year = now - 1; year >= dayOf(first).year; year--) {
    const p = taxPosition(entity, year);
    if (p.books.incomeCents > 0 || p.filed || p.paidCents) list.push(year);
  }
  return list;
}
const useTaxes = (): void => {
  useMoney((s) => s.txns);
  bank.use((s) => ({ p: s.taxPayments, r: s.taxReturns, y: s.taxYears }));
};

function Frame({ children }: { children: ReactNode }): React.JSX.Element {
  const { navigate, path } = useNav();
  const tabs = [
    ['/', 'What I owe'],
    ['/payment', 'Make a payment'],
    ['/history', 'Payments and returns']
  ];
  return (
    <div className='h-full overflow-y-auto bg-white font-source text-[17px] leading-[1.5] text-[#1b1b1b]'>
      <header className='bg-[#002d62] text-white'>
        <FlagStrip dark />
        <div className='mx-auto flex max-w-5xl items-center gap-4 px-4 pt-3 pb-4'>
          <button
            type='button'
            aria-label='IRS home'
            onClick={() => openUrl('https://www.irs.gov/')}
            className='shrink-0'
          >
            <img src='https://www.irs.gov/themes/custom/pup_irs_barrio/logo.svg' alt='IRS' className='h-9' />
          </button>
          <span className='h-8 w-px bg-white/40' />
          <span className='text-[24px] leading-none font-semibold'>Direct Pay</span>
        </div>
        <nav className='bg-[#002346]'>
          <div className='no-scrollbar mx-auto flex max-w-5xl gap-6 overflow-x-auto px-4 text-[16px] font-bold whitespace-nowrap'>
            {tabs.map(([to, label]) => (
              <button
                key={to}
                type='button'
                aria-current={path.split('?')[0] === to ? 'page' : undefined}
                onClick={() => navigate(to)}
                className={cn(
                  'h-12 border-b-4 hover:underline',
                  path.split('?')[0] === to ? 'border-[#73b3e7]' : 'border-transparent'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </nav>
      </header>
      <main className='mx-auto max-w-5xl px-4 py-8'>{children}</main>
    </div>
  );
}
const H1 = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h1 className='pb-4 text-[30px] leading-tight font-bold text-[#002d62] @2xl:text-[36px]'>{children}</h1>
);

/** Where this year or an old one stands, in one line and one color. */
function status(p: TaxPosition): { text: string; tone: string } {
  const now = clock.now();
  const open = now >= yearStart(p.year + 1);
  if (!open) return { text: `Return can be filed from January 1, ${p.year + 1}`, tone: '#454545' };
  if (!p.filed)
    return now > p.dueAt
      ? { text: `Return is late. It was due ${longDate(p.dueAt)}`, tone: '#b50909' }
      : { text: `Return is due ${longDate(p.dueAt)}`, tone: '#8a5a00' };
  return p.owedCents > 100
    ? { text: `Filed ${longDate(p.filed.filedAt)}, not fully paid`, tone: '#b50909' }
    : { text: `Filed ${longDate(p.filed.filedAt)} and paid`, tone: '#216e1f' };
}

function YearCard({ p }: { p: TaxPosition }): React.JSX.Element {
  const { navigate } = useNav();
  const { text, tone } = status(p);
  const canFile = !p.filed && clock.now() >= yearStart(p.year + 1);
  const running = clock.now() < yearStart(p.year + 1);
  const estimate = running ? estimateDue(p.entity, p.year) : null;
  return (
    <section className='border border-[#a9aeb1] bg-white p-5'>
      <div className='flex flex-wrap items-baseline justify-between gap-x-6'>
        <h3 className='text-[22px] font-bold'>
          {p.year} {formOf(p.entity)}
        </h3>
        <p className='text-[16px] font-semibold' style={{ color: tone }}>
          {text}
        </p>
      </div>
      <dl className='grid gap-x-8 gap-y-3 py-4 @2xl:grid-cols-4'>
        {[
          ['Profit', usd(p.result.profitCents)],
          [running ? 'Tax so far' : 'Tax', usd(p.filed?.taxCents ?? p.result.totalCents)],
          ['Paid', usd(p.paidCents)],
          p.penaltyCents ? ['Penalties', usd(p.penaltyCents)] : ['Open', usd(p.owedCents)]
        ].map(([label, value]) => (
          <div key={label} className='flex justify-between @2xl:block'>
            <dt className='text-[15px] text-[#5c5c5c]'>{label}</dt>
            <dd className='text-[20px] font-semibold tabular-nums'>{value}</dd>
          </div>
        ))}
      </dl>
      {estimate && (
        <p className='border-t border-[#dfe1e2] py-3'>
          Estimated payment {estimate.quarter.number} of 4 is due <b>{longDate(estimate.quarter.dueAt)}</b>.{' '}
          {estimate.cents > 0 ? (
            <>
              At your current pace that is <b>{usd(estimate.cents)}</b>.
            </>
          ) : (
            'Nothing is due at your current pace.'
          )}
        </p>
      )}
      <div className='flex flex-wrap gap-3 pt-1'>
        {canFile && (
          <GovButton colour={IRS_BLUE} onClick={() => navigate(`/return/${p.entity}/${p.year}`)}>
            File {formOf(p.entity)}
          </GovButton>
        )}
        {(p.owedCents > 100 || (estimate?.cents ?? 0) > 0) && (
          <GovButton
            colour={IRS_BLUE}
            outline={canFile}
            onClick={() =>
              navigate(`/payment?entity=${p.entity}&year=${p.year}&kind=${running ? 'estimated' : 'balance'}`)
            }
          >
            Pay {usd(running ? (estimate?.cents ?? 0) : p.owedCents)}
          </GovButton>
        )}
        <GovButton colour={IRS_BLUE} outline onClick={() => navigate(`/return/${p.entity}/${p.year}`)}>
          See the calculation
        </GovButton>
      </div>
    </section>
  );
}

function Overview(): React.JSX.Element {
  useTaxes();
  const entities = taxEntities();
  if (!entities.length)
    return (
      <>
        <H1>What I owe</H1>
        <Alert title='No federal return is required'>
          You do not live in the United States and own no corporation that is registered there. If you form
          one, its taxes appear here.
        </Alert>
      </>
    );
  return (
    <>
      <H1>What I owe</H1>
      <div className='space-y-10'>
        {entities.map((entity) => (
          <div key={entity} className='space-y-4'>
            <h2 className='text-[24px] font-bold'>
              {entityName(entity)}
              <span className='block text-[16px] font-normal text-[#5c5c5c]'>
                {entity === 'corporation'
                  ? `Corporation, EIN ${currentCompany()?.ein ?? 'not issued yet'}`
                  : 'Individual, single'}
              </span>
            </h2>
            {yearsOf(entity).map((year) => (
              <YearCard key={year} p={taxPosition(entity, year)} />
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

const STEPS = ['Tax information', 'Bank account', 'Review and sign'];
function Payment(): React.JSX.Element {
  useTaxes();
  const { path, navigate } = useNav();
  const query = new URLSearchParams(path.split('?')[1]);
  const entities = taxEntities();
  const [entity, setEntity] = useState<TaxEntity | undefined>(
    entities.find((e) => e === query.get('entity')) ?? entities[0]
  );
  const years = entity ? yearsOf(entity) : [];
  const [year, setYear] = useState(Number(query.get('year')) || years[0]);
  const running = clock.now() < yearStart(year + 1);
  const [kind, setKind] = useState<TaxPayment['kind']>(
    query.get('kind') === 'balance' ? 'balance' : running ? 'estimated' : 'balance'
  );
  const suggested = (e: TaxEntity, y: number, k: TaxPayment['kind']): string => {
    const cents = k === 'estimated' ? (estimateDue(e, y)?.cents ?? 0) : taxPosition(e, y).owedCents;
    return cents ? (cents / 100).toFixed(2) : '';
  };
  const [amount, setAmount] = useState(() => (entity ? suggested(entity, year, kind) : ''));
  const [account, setAccount] = useState<string>();
  const [signature, setSignature] = useState('');
  const [agree, setAgree] = useState(false);
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  if (!entity)
    return (
      <>
        <H1>Make a payment</H1>
        <Alert>There is nobody here who pays federal tax.</Alert>
      </>
    );
  const cents = Math.round(Number(amount) * 100) || 0;
  const me = getPlayer();
  const initials = `${me?.firstName[0] ?? ''}${me?.lastName[0] ?? ''}`.toUpperCase();
  const choose = (e: TaxEntity, y: number, k: TaxPayment['kind']): void => {
    setEntity(e);
    setYear(y);
    setKind(k);
    setAmount(suggested(e, y, k));
  };
  const submit = (): void => {
    if (signature.trim().toUpperCase() !== initials)
      return setProblem(`Sign with your initials, ${initials}.`);
    const result = payTax({ entity, year, kind, amountCents: cents, accountId: account! });
    if (result.ok) navigate(`/confirmation/${result.payment.id}`, { replace: true });
    else setProblem(result.message);
  };
  return (
    <div className='max-w-2xl'>
      <H1>Make a payment</H1>
      <ol className='flex gap-1 pb-7'>
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? 'step' : undefined}
            className={cn(
              'flex-1 border-t-8 pt-1.5 text-[15px] leading-tight',
              i <= step ? 'border-[#00599c]' : 'border-[#c9c9c9] text-[#5c5c5c]',
              i === step && 'font-bold'
            )}
          >
            {label}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <div className='space-y-7'>
          {entities.length > 1 && (
            <Tiles
              name='Taxpayer'
              value={entity}
              onChange={(e) => choose(e, yearsOf(e)[0], 'estimated')}
              options={entities.map((e) => ({ value: e, label: entityName(e), detail: `${formOf(e)}` }))}
            />
          )}
          <Tiles
            name='Reason for payment'
            value={kind}
            onChange={(k) => choose(entity, year, k)}
            options={[
              {
                value: 'estimated',
                label: 'Estimated tax',
                detail: 'A quarterly payment for a year that is not over',
                disabled: !running
              },
              { value: 'balance', label: 'Tax return or notice', detail: 'What you still owe for a year' }
            ]}
          />
          <label className='block font-bold'>
            Tax year
            <select
              value={year}
              onChange={(e) => {
                const y = Number(e.target.value);
                choose(entity, y, clock.now() < yearStart(y + 1) ? 'estimated' : 'balance');
              }}
              className='mt-1.5 block h-10 w-40 border border-[#565c65] bg-white px-2 font-normal'
            >
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </label>
          <GovInput
            label='Payment amount'
            prefix='$'
            value={amount}
            onChange={(v) => setAmount(v.replace(/[^\d.]/g, ''))}
            inputMode='decimal'
            maxLength={12}
            error={cents > 999_999_999 ? 'Direct Pay takes up to $9,999,999.99 at a time.' : null}
          />
          <GovButton colour={IRS_BLUE} disabled={!cents || cents > 999_999_999} onClick={() => setStep(1)}>
            Continue
          </GovButton>
        </div>
      )}
      {step === 1 && (
        <div className='space-y-6'>
          <p>We take the money from this account today. Direct Pay is free and does not accept cards.</p>
          <AccountTiles value={account} onChange={setAccount} />
          <div className='flex gap-3'>
            <GovButton colour={IRS_BLUE} outline onClick={() => setStep(0)}>
              Previous
            </GovButton>
            <GovButton colour={IRS_BLUE} disabled={!account} onClick={() => setStep(2)}>
              Continue
            </GovButton>
          </div>
        </div>
      )}
      {step === 2 && (
        <div className='space-y-6'>
          {problem && <Alert tone='error'>{problem}</Alert>}
          <table className='w-full border-t border-[#a9aeb1]'>
            <tbody>
              {[
                ['Taxpayer', entityName(entity)],
                ['Apply payment to', `${formOf(entity)}${kind === 'estimated' ? ', estimated tax' : ''}`],
                ['Tax year', String(year)],
                ['Payment date', longDate(clock.now())],
                ['Bank account', account ? accountTitle(account) : ''],
                ['Payment amount', usd(cents)]
              ].map(([label, value]) => (
                <tr key={label} className='border-b border-[#a9aeb1]'>
                  <th className='py-2.5 pr-4 text-left align-top font-bold'>{label}</th>
                  <td className='py-2.5 text-right'>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className='flex gap-3'>
            <input
              type='checkbox'
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              className='mt-1 size-5 shrink-0 accent-[#00599c]'
            />
            I authorize the U.S. Treasury to take {usd(cents)} out of this account.
          </label>
          <GovInput
            label='Electronic signature'
            hint={`Your initials: ${initials}`}
            value={signature}
            onChange={(v) => (setSignature(v), setProblem(null))}
            maxLength={4}
          />
          <div className='flex gap-3'>
            <GovButton colour={IRS_BLUE} outline onClick={() => setStep(1)}>
              Previous
            </GovButton>
            <GovButton colour={IRS_BLUE} disabled={!agree || !signature} onClick={submit}>
              Submit payment
            </GovButton>
          </div>
        </div>
      )}
    </div>
  );
}

function Confirmation({ id }: { id: string }): React.JSX.Element {
  const p = bank.use((s) => s.taxPayments.find((x) => x.id === id));
  if (!p) return <Alert tone='warning'>We cannot find this payment.</Alert>;
  return (
    <div className='max-w-2xl space-y-6'>
      <Alert tone='success' title='Your payment was submitted'>
        Keep the confirmation number. We also sent it to your email.
      </Alert>
      <p className='text-[15px] text-[#5c5c5c]'>
        Confirmation number
        <span className='block text-[28px] font-bold tracking-wide text-[#1b1b1b] tabular-nums'>
          {p.confirmation}
        </span>
      </p>
      <p>
        {usd(p.amountCents)} for {entityName(p.entity)}, {formOf(p.entity)}, tax year {p.year}, on{' '}
        {longDate(p.at)}.
      </p>
      <Go to='/'>Back to what I owe</Go>
    </div>
  );
}

function History(): React.JSX.Element {
  useTaxes();
  const { taxPayments, taxReturns } = bank.get();
  return (
    <>
      <H1>Payments and returns</H1>
      <h2 className='pb-2 text-[22px] font-bold'>Payments</h2>
      {taxPayments.length ? (
        <div className='overflow-x-auto'>
          <table className='w-full min-w-[640px] text-[16px]'>
            <thead>
              <tr className='border-b-2 border-[#1b1b1b] text-left'>
                {['Date', 'Taxpayer', 'For', 'Confirmation', 'Amount'].map((h) => (
                  <th key={h} className='py-2 pr-4 last:text-right'>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {taxPayments.map((p) => (
                <tr key={p.id} className='border-b border-[#a9aeb1]'>
                  <td className='py-2 pr-4 whitespace-nowrap'>{longDate(p.at)}</td>
                  <td className='pr-4'>{entityName(p.entity)}</td>
                  <td className='pr-4'>
                    {p.year},{' '}
                    {p.amountCents < 0 ? 'refund' : p.kind === 'estimated' ? 'estimated tax' : p.kind}
                  </td>
                  <td className='pr-4 tabular-nums'>{p.confirmation}</td>
                  <td className='text-right tabular-nums'>{usd(p.amountCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No payments yet.</p>
      )}
      <h2 className='pt-9 pb-2 text-[22px] font-bold'>Returns</h2>
      {taxReturns.map((r) => (
        <p key={r.id} className='border-b border-[#a9aeb1] py-2.5'>
          <Go to={`/return/${r.entity}/${r.year}`}>
            {r.year} {formOf(r.entity)}, {entityName(r.entity)}
          </Go>
          , accepted {longDate(r.filedAt)}. Tax {usd(r.taxCents)}.
        </p>
      ))}
      {!taxReturns.length && <p>No returns filed yet.</p>}
    </>
  );
}

/** The return with every line filled in from the accounts. */
function Return({ entity, year }: { entity: TaxEntity; year: number }): React.JSX.Element {
  useTaxes();
  const { navigate } = useNav();
  const [agree, setAgree] = useState(false);
  if (!taxEntities().includes(entity) || !Number.isInteger(year))
    return <Alert tone='warning'>There is no such return.</Alert>;
  const p = taxPosition(entity, year);
  const { result } = p;
  const total = p.filed?.taxCents ?? result.totalCents;
  const balance = total + p.penaltyCents - p.paidCents;
  const canFile = !p.filed && clock.now() >= yearStart(year + 1);
  const income = p.filed?.incomeCents ?? p.books.incomeCents;
  const deductions = p.filed?.deductionsCents ?? p.books.deductionsCents;
  const lines: ([string, string, number, boolean?] | false)[] =
    entity === 'person'
      ? [
          ['1', 'Gross income from work, sales and interest', income],
          ['2', 'Business expenses: computing, software, payroll, legal and other costs', -deductions],
          ['3', 'Net profit', income - deductions, true],
          ['4', 'Half of self-employment tax', -Math.round(result.selfEmploymentCents / 2)],
          ['5', 'Standard deduction, single', -STANDARD_DEDUCTION],
          ['6', 'Taxable income', result.taxableCents, true],
          ['7', 'Income tax', result.incomeTaxCents],
          ['8', 'Self-employment tax (Schedule SE)', result.selfEmploymentCents],
          ['9', 'Total tax', total, true]
        ]
      : [
          ['1', 'Gross receipts', income],
          ['2', 'Deductions: computing, software, payroll, legal and other costs', -deductions],
          ['3', 'Taxable income before net operating loss deduction', income - deductions, true],
          ['4', 'Net operating loss deduction from earlier years', -result.lossUsedCents],
          ['5', 'Taxable income', result.taxableCents, true],
          ['6', 'Income tax at 21%', result.incomeTaxCents],
          ['7', 'Total tax', total, true]
        ];
  const n = lines.length;
  return (
    <div className='max-w-3xl'>
      <div className='border border-[#1b1b1b] bg-white p-4 @2xl:p-7'>
        <div className={cn(styles.paper, 'flex items-end gap-4 border-b-2 border-black pb-2')}>
          <p className='text-[30px] leading-none font-bold @2xl:text-[38px]'>
            {formOf(entity).replace('Form ', '')}
          </p>
          <p className='flex-1 text-[15px] leading-tight'>
            Department of the Treasury, Internal Revenue Service
            <b className='block text-[18px] leading-tight @2xl:text-[21px]'>
              {entity === 'corporation'
                ? 'U.S. Corporation Income Tax Return'
                : 'U.S. Individual Income Tax Return'}
            </b>
          </p>
          <p className='text-[30px] leading-none font-bold'>{year}</p>
        </div>
        <p className='border-b border-black py-2 text-[16px]'>
          <b>{entityName(entity)}</b>
          {entity === 'corporation' && `, EIN ${currentCompany()?.ein ?? 'applied for'}`}
        </p>
        <table className='w-full text-[16px]'>
          <tbody>
            {lines.map(
              (line) =>
                line && (
                  <tr
                    key={line[0]}
                    className={cn('border-b border-[#c9c9c9]', line[3] && 'bg-[#e8f1fa] font-bold')}
                  >
                    <td className='w-9 py-2 pl-1 align-top'>{line[0]}</td>
                    <td className='py-2 pr-3'>{line[1]}</td>
                    <td className='py-2 pr-1 text-right align-bottom tabular-nums'>{usd(line[2] || 0)}</td>
                  </tr>
                )
            )}
            <tr className='border-b border-[#c9c9c9]'>
              <td className='py-2 pl-1'>{n + 1}</td>
              <td>Payments already made for {year}</td>
              <td className='pr-1 text-right tabular-nums'>{usd(p.paidCents ? -p.paidCents : 0)}</td>
            </tr>
            {p.penaltyCents > 0 && (
              <tr className='border-b border-[#c9c9c9]'>
                <td className='py-2 pl-1'>{n + 2}</td>
                <td>Penalties</td>
                <td className='pr-1 text-right tabular-nums'>{usd(p.penaltyCents)}</td>
              </tr>
            )}
            <tr className='bg-[#e8f1fa] text-[18px] font-bold'>
              <td />
              <td className='py-2.5'>{balance >= 0 ? 'Amount you owe' : 'Refund'}</td>
              <td className='pr-1 text-right tabular-nums'>{usd(Math.abs(balance))}</td>
            </tr>
          </tbody>
        </table>
        <p className='pt-3 text-[14px] text-[#5c5c5c]'>
          Taken from every posted transaction of your accounts in {year}. Loans, investments you received,
          transfers and private shopping are not counted.
        </p>
      </div>
      <div className='space-y-5 pt-6'>
        {p.filed ? (
          <Alert tone='success' title={`Accepted ${longDate(p.filed.filedAt)}`}>
            {balance > 100
              ? `You still owe ${usd(balance)}.`
              : balance < -100
                ? 'Your refund arrives by direct deposit within 21 days of filing.'
                : 'Nothing is open.'}
          </Alert>
        ) : canFile ? (
          <>
            <label className='flex gap-3'>
              <input
                type='checkbox'
                checked={agree}
                onChange={(e) => setAgree(e.target.checked)}
                className='mt-1 size-5 shrink-0 accent-[#00599c]'
              />
              Under penalties of perjury, I declare that I have examined this return and that it is true,
              correct and complete.
            </label>
            <GovButton colour={IRS_BLUE} disabled={!agree} onClick={() => fileReturn(entity, year)}>
              Sign and file
            </GovButton>
          </>
        ) : (
          <Alert title={`${year} is not over`}>
            These are the numbers until today. You can file from January 1, {year + 1}, and have to by{' '}
            {longDate(p.dueAt)}. Until then you pay in four parts:
            <ul className='pt-2'>
              {quarters(year, entity).map((q) => (
                <li key={q.number} className='flex items-center gap-2'>
                  {q.dueAt < clock.now() ? <Check className='size-4' /> : <span className='size-4' />} Part{' '}
                  {q.number}: {longDate(q.dueAt)}
                  {q.dueAt < clock.now() ? ', past' : q.dueAt - clock.now() < 30 * DAY ? ', soon' : ''}
                </li>
              ))}
            </ul>
          </Alert>
        )}
        {balance > 100 && (p.filed ?? !canFile) && (
          <GovButton
            colour={IRS_BLUE}
            onClick={() =>
              navigate(
                `/payment?entity=${entity}&year=${year}&kind=${canFile || p.filed ? 'balance' : 'estimated'}`
              )
            }
          >
            Make a payment
          </GovButton>
        )}
      </div>
    </div>
  );
}

export default function DirectPay(props: SurfaceProps): React.JSX.Element {
  const [, first, second, third] = props.path.split('?')[0].split('/');
  return (
    <Nav.Provider value={props}>
      <div className='@container h-full [color-scheme:light]'>
        <Frame>
          {first === 'payment' ? (
            <Payment key={props.path} />
          ) : first === 'confirmation' ? (
            <Confirmation id={second} />
          ) : first === 'history' ? (
            <History />
          ) : first === 'return' ? (
            <Return
              key={props.path}
              entity={second === 'corporation' ? 'corporation' : 'person'}
              year={Number(third)}
            />
          ) : (
            <Overview />
          )}
          <p className='mt-12 flex items-center gap-2 border-t border-[#dfe1e2] pt-4 text-[14px] text-[#5c5c5c]'>
            <Landmark className='size-4 shrink-0' /> Simulation. No real taxes are filed or paid here.
          </p>
        </Frame>
      </div>
    </Nav.Provider>
  );
}
