import { useState } from 'react';
import { HandCoins, Landmark } from 'lucide-react';
import { toast } from '@/os/api';
import { useNow } from '@/kernel/clock';
import { useCompany } from '@/world/company';
import { availableCents, usd } from '@/world/money';
import { accountOf, fundingAccounts } from '../../engine/accounts';
import { amortization, monthlyPayment } from '../../engine/amortize';
import {
  acceptOffer,
  answerOfficer,
  applyForLoan,
  draw,
  payLoan,
  readBooks,
  withdrawApplication
} from '../../engine/loans';
import { longDate, midDate } from '../../engine/notice';
import { bank } from '../../engine/state';
import { useMoney } from '../kit/hooks';
import { confirmPin } from '../kit/pin';
import {
  accountOptions,
  Amount,
  Button,
  Card,
  Choice,
  Empty,
  Facts,
  Field,
  Heading,
  LinkButton,
  Note,
  parseCents,
  Row,
  Screen,
  Tabs,
  title,
  useNav,
  useProblem
} from './kit';
import type { Loan, LoanApplication } from '../../engine/types';

const percent = (bps: number): string => `${(bps / 100).toFixed(2)}%`;

/** Terms and state of a loan, shown on its account. */
const monthsLong = (months: number): string => {
  const whole = Math.floor(months);
  return whole < 1 ? 'Less than a month' : `${whole} ${whole === 1 ? 'month' : 'months'}`;
};

export function LoanCard({ loan }: { loan: Loan }): React.JSX.Element {
  const { navigate } = useNav();
  const owed = -(accountOf(loan.accountId)?.balanceCents ?? 0);
  const paid = loan.kind === 'term' ? Math.max(0, 1 - owed / loan.principalCents) : 0;
  return (
    <section className='bg-white pb-2'>
      {loan.status === 'called' && (
        <Note tone='error'>
          We demanded the whole balance by {longDate(loan.calledAt! + 10 * 86_400_000)}. {loan.callReason}
        </Note>
      )}
      {loan.status === 'late' && (
        <Note tone='error'>
          {loan.missed > 1 ? `${loan.missed} payments are` : 'One payment is'} missing. After the third, the
          loan is in default.
        </Note>
      )}
      {loan.covenantMisses > 0 && loan.status === 'current' && (
        <Note tone='warning'>
          Your cash was below the {usd(loan.minimumCashCents ?? 0)} you agreed to keep.
        </Note>
      )}
      {loan.kind === 'term' && (
        <div className='px-4 pt-4'>
          <div className='h-2 overflow-hidden rounded-full bg-[#e3e6e8]'>
            <div className='h-full bg-[#0060f0]' style={{ width: `${paid * 100}%` }} />
          </div>
          <p className='mt-1.5 text-[13px] text-[#5c5f61]'>
            {usd(Math.max(0, loan.principalCents - owed))} of {usd(loan.principalCents)} paid back
          </p>
        </div>
      )}
      <Facts
        rows={[
          ['Next payment', `${usd(loan.paymentCents)} on ${midDate(loan.nextDueAt)}`],
          ['Interest rate', percent(loan.aprBps)],
          loan.kind === 'line'
            ? ['Credit line', usd(loan.principalCents)]
            : ['Term', `${loan.months} months`],
          !!loan.minimumCashCents && ['Cash you must keep', usd(loan.minimumCashCents)],
          loan.guaranteed && ['Guarantee', 'You are personally liable'],
          !!loan.collateral && [
            'Secured by',
            accountOf(loan.collateral) ? title(accountOf(loan.collateral)!) : 'Cash account'
          ]
        ]}
      />
      <div className='px-4 pt-3'>
        <LinkButton onClick={() => navigate(`/loans/${loan.id}`)}>
          {loan.kind === 'line' ? 'Draw or pay back' : 'Payments and schedule'}
        </LinkButton>
      </div>
    </section>
  );
}

export function LoanScreen({ id }: { id: string }): React.JSX.Element {
  const loan = bank.use((s) => s.loans[id]);
  const account = useMoney((s) => (loan ? s.accounts[loan.accountId] : undefined));
  const accounts = useMoney((s) => fundingAccounts('chase', s as never));
  const [mode, setMode] = useState<'pay' | 'draw'>('pay');
  const [from, setFrom] = useState(loan?.payFromId);
  const [amount, setAmount] = useState('');
  const [problem, setProblem] = useProblem();
  const [all, setAll] = useState(false);
  if (!loan || !account)
    return (
      <Screen title='Loan'>
        <Empty title='This loan does not exist' />
      </Screen>
    );
  const owed = 0 - account.balanceCents;
  const open = ['current', 'late', 'called'].includes(loan.status);
  const cents = parseCents(amount);
  const rows =
    loan.kind === 'term' && owed > 0
      ? amortization(owed, loan.aprBps, Math.max(1, loan.months - loan.number), loan.paymentCents)
      : [];
  const submit = async (): Promise<void> => {
    if (mode === 'draw') {
      if (cents > availableCents(account))
        return setProblem(`You can draw up to ${usd(Math.max(0, availableCents(account)))}.`);
      if (!(await confirmPin(`Draw ${usd(cents)}?`))) return;
      if (draw(id, cents)) {
        toast(`${usd(cents)} is in your checking account.`);
        setAmount('');
      } else setProblem('Nothing can be drawn while a payment is missing.');
      return;
    }
    const result = payLoan(id, from ?? '', cents);
    if (!result.ok) return setProblem(result.message);
    toast(`Thank you. ${usd(0 - result.txn.amountCents)} was credited to your loan.`);
    setAmount('');
  };
  return (
    <Screen title={loan.name}>
      <p className='px-4 pt-5 text-center text-[38px] leading-tight font-light'>{usd(owed)}</p>
      <p className='pb-3 text-center text-[13px] text-[#5c5f61]'>Principal balance</p>
      {open && loan.kind === 'line' && (
        <Tabs
          value={mode}
          onChange={(m) => (setMode(m), setProblem(null))}
          options={[
            { value: 'pay', label: 'Pay back' },
            { value: 'draw', label: 'Draw money' }
          ]}
        />
      )}
      {open && (mode === 'draw' || owed > 0) && (
        <>
          <Amount
            value={amount}
            onChange={(v) => (setAmount(v), setProblem(null))}
            error={problem}
            hint={
              mode === 'draw'
                ? `${usd(Math.max(0, availableCents(account)))} available`
                : 'Extra payments lower the balance and the interest at once.'
            }
          />
          {mode === 'pay' && (
            <div className='flex justify-center gap-5 pt-2'>
              <LinkButton onClick={() => setAmount((loan.paymentCents / 100).toFixed(2))}>
                One payment
              </LinkButton>
              <LinkButton onClick={() => setAmount((owed / 100).toFixed(2))}>Pay off</LinkButton>
            </div>
          )}
          {mode === 'pay' && (
            <Choice label='Pay from' value={from} options={accountOptions(accounts)} onChange={setFrom} />
          )}
          <div className='p-4'>
            <Button disabled={!cents} onClick={() => void submit()}>
              {mode === 'draw' ? `Draw ${usd(cents)}` : `Pay ${usd(cents)}`}
            </Button>
          </div>
        </>
      )}
      {open && (
        <Choice
          label='Monthly payments are taken from'
          value={loan.payFromId}
          options={accountOptions(accounts)}
          onChange={(payFromId) => bank.set((s) => void (s.loans[id].payFromId = payFromId))}
        />
      )}
      {!open && <Note>{loan.status === 'paid' ? 'This loan is paid in full.' : 'This loan is closed.'}</Note>}
      {rows.length > 0 && (
        <>
          <Heading>Payment schedule</Heading>
          <table className='w-full text-right text-[13px] tabular-nums'>
            <thead>
              <tr className='border-b border-[#d6dade] text-[#5c5f61] [&>th]:px-2 [&>th]:py-2 [&>th]:font-normal'>
                <th className='pl-4! text-left'>No.</th>
                <th>Payment</th>
                <th>Principal</th>
                <th>Interest</th>
                <th className='pr-4!'>Balance</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, all ? undefined : 6).map((row, i) => (
                <tr key={i} className='border-b border-[#e3e6e8] [&>td]:px-2 [&>td]:py-2'>
                  <td className='pl-4! text-left'>{loan.number + i + 1}</td>
                  <td>{usd(row.payment)}</td>
                  <td>{usd(row.principal)}</td>
                  <td>{usd(row.interest)}</td>
                  <td className='pr-4!'>{usd(row.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 6 && (
            <div className='px-4 pt-3'>
              <LinkButton onClick={() => setAll(!all)}>
                {all ? 'Show less' : `Show all ${rows.length} payments`}
              </LinkButton>
            </div>
          )}
        </>
      )}
    </Screen>
  );
}

const STATUS: Record<LoanApplication['status'], string> = {
  review: 'In review',
  question: 'We need an answer',
  offer: 'Offer ready',
  declined: 'Not approved',
  funded: 'Accepted',
  withdrawn: 'Withdrawn'
};
export const applicationStatus = (a: LoanApplication): string => STATUS[a.status];

export function LoanApply(): React.JSX.Element {
  const { navigate } = useNav();
  const company = useCompany();
  const accounts = useMoney((s) =>
    fundingAccounts('chase', s as never).filter((a) => a.owner === 'business')
  );
  const waiting = bank.use((s) =>
    s.applications.find((a) => ['review', 'question', 'offer'].includes(a.status))
  );
  const [kind, setKind] = useState<'term' | 'line'>('term');
  const [amount, setAmount] = useState('');
  const [months, setMonths] = useState<'12' | '24' | '36' | '48' | '60'>('36');
  const [purpose, setPurpose] = useState('');
  const [collateral, setCollateral] = useState('none');
  const [problem, setProblem] = useProblem();
  const books = readBooks();
  const cents = parseCents(amount);
  if (waiting)
    return (
      <Screen title='Business financing'>
        <Empty title='You already have an open application'>
          <Button className='mt-5' onClick={() => navigate(`/applications/${waiting.id}`, { replace: true })}>
            See your application
          </Button>
        </Empty>
      </Screen>
    );
  const missing = !company
    ? 'We lend to registered businesses. Start a company first, then open a business checking account with us.'
    : company.status !== 'active'
      ? `${company.legalName} is not in good standing right now, so we cannot lend to it.`
      : !company.ein
        ? 'Your company needs an EIN from the IRS first.'
        : !accounts.length
          ? 'Open a business checking account first. We look at the money that moves through it.'
          : null;
  if (missing)
    return (
      <Screen title='Business financing'>
        <Empty title='Not possible yet'>
          {missing}
          <Button className='mt-5' onClick={() => navigate('/open')}>
            See accounts
          </Button>
        </Empty>
      </Screen>
    );
  const submit = (): void => {
    if (cents < 500_000) return setProblem('We lend from $5,000.');
    if (cents > 50_000_000_00) return setProblem('For more than $50,000,000 please visit a branch.');
    const application = applyForLoan({
      kind,
      amountCents: cents,
      months: kind === 'line' ? 12 : Number(months),
      purpose: purpose.trim(),
      collateral: collateral === 'none' ? '' : collateral
    });
    navigate(`/applications/${application.id}`, { replace: true });
  };
  return (
    <Screen
      title='Business financing'
      cancel='/'
      footer={
        <Button disabled={!cents || purpose.trim().length < 20} onClick={submit}>
          Submit application
        </Button>
      }
    >
      <Tabs
        value={kind}
        onChange={setKind}
        options={[
          { value: 'term', label: 'Business loan' },
          { value: 'line', label: 'Line of credit' }
        ]}
      />
      <p className='px-4 pt-4 text-[14px] text-[#414042]'>
        {kind === 'term'
          ? 'One payment now, equal monthly payments until it is paid back.'
          : 'Draw what you need, when you need it. Interest only on what you use.'}
      </p>
      <Amount
        value={amount}
        onChange={(v) => (setAmount(v), setProblem(null))}
        error={problem}
        hint='From $5,000'
      />
      {kind === 'term' && (
        <Choice
          label='Pay back over'
          value={months}
          options={(['12', '24', '36', '48', '60'] as const).map((m) => ({ value: m, label: `${m} months` }))}
          onChange={setMonths}
        />
      )}
      <Field
        label='What is the money for, and how will the business pay it back?'
        value={purpose}
        onChange={setPurpose}
        multiline
        maxLength={1200}
        hint='A loan officer reads this next to your account history. Be specific.'
      />
      <Choice
        label='Collateral'
        value={collateral}
        options={[
          { value: 'none', label: 'None' },
          ...accounts.map((a) => ({ value: a.id, label: `Cash in ${title(a)}`, detail: usd(a.balanceCents) }))
        ]}
        onChange={setCollateral}
      />
      {cents > 0 && kind === 'term' && (
        <p className='px-4 pt-4 text-[14px]'>
          About {usd(monthlyPayment(cents, 1000, Number(months)))} a month at 10%. The rate depends on your
          business.
        </p>
      )}
      <Heading>What we see</Heading>
      <Facts
        rows={[
          ['Business', company!.legalName],
          ['Time in business', monthsLong(books.monthsInBusiness)],
          ['Average monthly revenue', usd(books.revenueCents)],
          ['Average monthly costs', usd(books.costCents)],
          ['Cash', usd(books.cashCents)],
          ['Your credit score', String(books.score)]
        ]}
      />
      <p className='px-4 pt-3 text-[13px] text-[#5c5f61]'>
        Applying adds a hard inquiry to your credit report. You normally hear from us the next banking day.
      </p>
    </Screen>
  );
}

export function Application({ id }: { id: string }): React.JSX.Element {
  const { navigate } = useNav();
  const a = bank.use((s) => s.applications.find((x) => x.id === id));
  const accounts = useMoney((s) =>
    fundingAccounts('chase', s as never).filter((x) => x.owner === 'business')
  );
  const [into, setInto] = useState(accounts[0]?.id);
  const [text, setText] = useState('');
  const now = useNow(60_000);
  if (!a)
    return (
      <Screen title='Application'>
        <Empty title='This application does not exist' />
      </Screen>
    );
  const offer = a.offer;
  const expired = a.status === 'offer' && !!offer && offer.expiresAt < now;
  const accept = async (): Promise<void> => {
    if (
      !into ||
      !(await confirmPin(
        'Sign the loan agreement?',
        offer!.guarantee ? 'You also guarantee this loan with everything you own yourself.' : undefined
      ))
    )
      return;
    const loan = acceptOffer(id, into);
    if (!loan) return toast('This offer has expired.');
    toast(
      loan.kind === 'term'
        ? `${usd(loan.principalCents)} is in your account.`
        : 'Your line of credit is open.'
    );
    navigate(`/account/${loan.accountId}`, { replace: true });
  };
  return (
    <Screen title='Your application'>
      <Facts
        rows={[
          ['Status', expired ? 'Offer expired' : STATUS[a.status]],
          [
            'You asked for',
            `${usd(a.amountCents)}${a.kind === 'line' ? ', line of credit' : ` over ${a.months} months`}`
          ],
          ['Submitted', longDate(a.submittedAt)]
        ]}
      />
      {a.status === 'review' && (
        <Note>
          A loan officer is looking at your business. You normally hear from us on the next banking day.
        </Note>
      )}
      {a.thread.map((m, i) => (
        <div key={i} className='px-4 pt-4'>
          <p className='text-[13px] text-[#5c5f61]'>
            {m.from === 'bank' ? 'Chase Business Lending' : 'You'}, {midDate(m.at)}
          </p>
          <p className='mt-1 text-[15px] leading-relaxed whitespace-pre-line'>{m.text}</p>
        </div>
      ))}
      {a.status === 'question' && (
        <>
          <Field label='Your answer' value={text} onChange={setText} multiline maxLength={1200} />
          <div className='p-4'>
            <Button
              disabled={text.trim().length < 5}
              onClick={() => {
                answerOfficer(id, text.trim());
                setText('');
              }}
            >
              Send answer
            </Button>
          </div>
        </>
      )}
      {a.status === 'offer' && offer && !expired && (
        <>
          <Heading>Your offer</Heading>
          <div className='px-4'>
            <Card>
              <p className='px-4 pt-4 text-[34px] leading-tight font-light'>{usd(offer.amountCents)}</p>
              <Facts
                rows={[
                  ['Interest rate', percent(offer.aprBps)],
                  a.kind === 'term'
                    ? ['Term', `${offer.months} months`]
                    : ['Payments', 'Interest plus 1% of what you use'],
                  a.kind === 'term' && ['Monthly payment', usd(offer.paymentCents)],
                  a.kind === 'term' && [
                    'Total interest',
                    usd(offer.paymentCents * offer.months - offer.amountCents)
                  ],
                  !!offer.minimumCashCents && ['Cash you must keep', usd(offer.minimumCashCents)],
                  ['Personal guarantee', offer.guarantee ? 'Yes, you are liable yourself' : 'No'],
                  !!a.collateral && [
                    'Collateral',
                    accountOf(a.collateral) ? title(accountOf(a.collateral)!) : 'Cash account'
                  ],
                  ['Valid until', longDate(offer.expiresAt)]
                ]}
              />
            </Card>
          </div>
          <Choice
            label='Pay out to, and take payments from'
            value={into}
            options={accountOptions(accounts)}
            onChange={setInto}
          />
          <div className='space-y-3 p-4 pt-6'>
            <Button disabled={!into} onClick={() => void accept()}>
              Accept and sign
            </Button>
            <Button kind='secondary' onClick={() => withdrawApplication(id)}>
              Decline offer
            </Button>
          </div>
        </>
      )}
      {a.loanId && (
        <Row icon={<HandCoins strokeWidth={1.5} />} onClick={() => navigate(`/loans/${a.loanId}`)}>
          Go to your loan
        </Row>
      )}
      {(a.status === 'declined' || a.status === 'withdrawn' || expired) && (
        <Row icon={<Landmark strokeWidth={1.5} />} onClick={() => navigate('/loans/apply')}>
          Apply again
        </Row>
      )}
      {(a.status === 'review' || a.status === 'question') && (
        <div className='px-4 pt-6'>
          <LinkButton onClick={() => withdrawApplication(id)}>Withdraw application</LinkButton>
        </div>
      )}
    </Screen>
  );
}
