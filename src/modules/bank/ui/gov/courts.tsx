import { useCallback, useEffect, useState } from 'react';
import cn from 'clsx';
import { Check, ExternalLink } from 'lucide-react';
import { HOUR, useNow } from '@/kernel/clock';
import { openApp, openUrl } from '@/os/api';
import { LivePage } from '@/ui/live-page';
import { PayWith } from '@/ui/pay-with';
import { resolveSource, usd } from '@/world/money';
import { playerName } from '@/world/player';
import { attorneysFor, COURTS, courtFor } from '../../engine/bankruptcy/cast';
import { schedulesOf, separateCompany } from '../../engine/bankruptcy/estate';
import {
  changePetition,
  countOf,
  filePetition,
  filingCosts,
  mayAskForWaiver,
  obstacles,
  startCounseling
} from '../../engine/bankruptcy/petition';
import { COUNSELING_FEE, FILING_FEE, meansTest } from '../../engine/bankruptcy/rules';
import { court, isRunning } from '../../engine/bankruptcy/state';
import styles from '../bank.module.css';
import { useMoney } from '../kit/hooks';
import { Alert, FlagStrip, Go, GovButton, Nav, Tiles, useNav } from './kit';
import type { ReactNode } from 'react';
import type { PageMessage } from '@/contracts/mirror';
import type { SurfaceProps } from '@/contracts/module';
import type { PaySource } from '@/contracts/money';
import type { BankruptcyCase, Chapter, Debtor, Petition, Schedules } from '../../engine/bankruptcy/types';

export const statusOf = (c: BankruptcyCase): string =>
  c.stage === 'liquidation' && c.docket.some((d) => d.title.startsWith("Trustee's"))
    ? 'Open, waiting for the discharge'
    : STAGE[c.stage];
export const caseUrl = (c: BankruptcyCase): string =>
  `https://${COURTS.find((x) => x.id === c.courtId)!.host}/${c.number}`;
const STAGE: Record<BankruptcyCase['stage'], string> = {
  filed: 'Open, meeting of creditors is scheduled',
  liquidation: 'Open, the trustee looks into the estate',
  plan: 'Open, waiting for a plan',
  voting: 'Open, creditors are voting',
  confirmed: 'Plan confirmed, payments are running',
  discharged: 'Discharged',
  completed: 'Plan completed',
  dismissed: 'Dismissed',
  closed: 'Closed'
};
const BASICS = '/court-programs/bankruptcy/bankruptcy-basics';

function Frame({ children, wide }: { children: ReactNode; wide?: boolean }): React.JSX.Element {
  const { navigate } = useNav();
  const [seal, setSeal] = useState(true);
  return (
    <div className={cn(styles.courts, 'h-full overflow-y-auto text-[17px] leading-[1.55]')}>
      <FlagStrip />
      <header className='flex items-center justify-between border-b border-[#a9aeb1] px-4 py-3.5 shadow-sm @3xl:px-7'>
        <button type='button' aria-label='United States Courts' onClick={() => navigate('/')}>
          {seal ? (
            <img
              src='https://www.uscourts.gov/sites/default/files/styles/site_logo/public/images/2024-11/uscourts_logo_0.png.webp?itok=z9b9aU7N'
              alt=''
              onError={() => setSeal(false)}
              className='h-14 w-auto @3xl:h-20'
            />
          ) : (
            <span className='block py-2 text-left font-serif text-[22px] leading-tight text-[#0b2a4a]'>
              United States Courts
            </span>
          )}
        </button>
        <nav className='flex gap-5 text-[16px] text-[#005ea2]'>
          <Go to='/federal-court-finder/search' className='hidden no-underline! @xl:block'>
            Find a Federal Court
          </Go>
          <button
            type='button'
            className='hover:underline'
            onClick={() => openUrl('https://pacer.uscourts.gov/')}
          >
            Case records
          </button>
        </nav>
      </header>
      <main className={cn('mx-auto px-4 pt-6 pb-14 @3xl:px-7', wide ? 'max-w-6xl' : 'max-w-4xl')}>
        {children}
      </main>
    </div>
  );
}
const Crumbs = ({ here }: { here: string }): React.JSX.Element => (
  <p className='flex gap-5 pb-3 text-[16px]'>
    <Go to='/'>Home</Go>
    {here !== 'Bankruptcy' && <Go to='/bankruptcy'>Bankruptcy</Go>}
    <span className='text-[#5c5c5c]'>{here}</span>
  </p>
);

function Landing(): React.JSX.Element {
  const { navigate } = useNav();
  const cases = court.use((s) => s.cases);
  const petition = court.use((s) => s.petition);
  return (
    <Frame wide>
      <Crumbs here='Bankruptcy' />
      <h1 className='text-[38px] leading-tight @3xl:text-[44px]'>Bankruptcy</h1>
      <p className='my-6 border-y-2 border-[#936f38] bg-[#f3f5fb] px-5 py-6 text-[20px] leading-relaxed text-[#4a4e57] @3xl:px-8 @3xl:text-[22px]'>
        Bankruptcy helps people who can no longer pay their debts get a fresh start by liquidating assets to
        pay their debts or by creating a repayment plan. It also protects businesses in trouble.
      </p>
      {cases.length > 0 && (
        <section className='pb-8'>
          <h2 className='pb-3 text-[28px]'>Your cases</h2>
          {cases.map((c) => (
            <button
              key={c.id}
              type='button'
              onClick={() => openUrl(caseUrl(c))}
              className='mb-2 flex w-full items-center gap-4 border border-[#a9aeb1] border-l-8 border-l-[#005ea2] bg-white p-4 text-left hover:bg-[#eff6fb]'
            >
              <span className='flex-1'>
                <span className='block font-bold text-[#005ea2]'>
                  {c.number}, {c.name}
                </span>
                <span className='block text-[16px]'>
                  Chapter {c.chapter}, {c.court}. {statusOf(c)}
                </span>
              </span>
              <ExternalLink className='size-5 text-[#005ea2]' />
            </button>
          ))}
        </section>
      )}
      <h2 className='pb-4 text-[28px]'>Which chapter fits?</h2>
      <div className='grid gap-5 @3xl:grid-cols-2'>
        {[
          {
            title: 'Chapter 7: liquidation',
            points: [
              'A trustee sells what the law does not protect and pays creditors from it.',
              'For people it usually ends after about four months with a discharge: most debts are gone.',
              'A company stops working, its staff is let go and it is closed.',
              'It stays on your credit report for ten years.'
            ],
            fee: FILING_FEE[7]
          },
          {
            title: 'Chapter 11: reorganization',
            points: [
              'You keep running the business and offer creditors a plan.',
              'Creditors vote. Two thirds of the amount and more than half of the creditors have to accept.',
              'The judge confirms a plan only if it pays at least what a sale would bring and you can afford it.',
              'If no plan works, the case is converted to chapter 7.'
            ],
            fee: FILING_FEE[11]
          }
        ].map(({ title, points, fee }) => (
          <section key={title} className='border border-[#c9c9c9] border-t-4 border-t-[#112f4e] bg-white p-5'>
            <h3 className='text-[22px] font-semibold'>{title}</h3>
            <ul className='list-disc space-y-1.5 py-3 pl-5'>
              {points.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className='font-bold'>Court fees {usd(fee)}</p>
          </section>
        ))}
      </div>
      <div className='space-y-4 pt-7'>
        <p>
          Once a petition is filed an <b>automatic stay</b> stops lawsuits, collection calls, garnishments and
          foreclosures. Student debt, some taxes and money obtained by fraud usually survive a discharge.
        </p>
        <div className='flex flex-wrap items-center gap-5'>
          <GovButton onClick={() => navigate('/bankruptcy/petition')}>
            {petition ? 'Continue your petition' : 'Start a petition'}
          </GovButton>
          <Go to={BASICS}>Read Bankruptcy Basics</Go>
          <Go to='/court-programs/bankruptcy/filing-without-attorney'>Filing without an attorney</Go>
        </div>
      </div>
    </Frame>
  );
}

const table =
  'w-full text-[16px] [&_td]:border-b [&_td]:border-[#c9c9c9] [&_td]:py-2 [&_td]:align-top [&_th]:border-b-2 [&_th]:border-[#1b1b1b] [&_th]:pb-1.5 [&_th]:text-left';
export function ScheduleTables({ s }: { s: Schedules }): React.JSX.Element {
  const assets = s.assets.reduce((sum, a) => sum + a.cents, 0);
  const debts = s.creditors.reduce((sum, c) => sum + c.cents, 0);
  return (
    <div className='space-y-8'>
      <div>
        <h3 className='pb-2 text-[20px] font-semibold'>Schedule A/B and C: property</h3>
        <table className={table}>
          <thead>
            <tr>
              <th>What you own</th>
              <th className='text-right!'>Protected</th>
              <th className='text-right!'>Value</th>
            </tr>
          </thead>
          <tbody>
            {s.assets.map((a) => (
              <tr key={a.id}>
                <td className='pr-3'>{a.name}</td>
                <td className='text-right tabular-nums'>{usd(a.exemptCents)}</td>
                <td className='pl-3 text-right tabular-nums'>{usd(a.cents)}</td>
              </tr>
            ))}
            <tr className='font-bold'>
              <td>Total</td>
              <td className='text-right tabular-nums'>
                {usd(s.assets.reduce((sum, a) => sum + a.exemptCents, 0))}
              </td>
              <td className='text-right tabular-nums'>{usd(assets)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div>
        <h3 className='pb-2 text-[20px] font-semibold'>Schedule D and E/F: creditors</h3>
        <table className={table}>
          <thead>
            <tr>
              <th>Creditor</th>
              <th>Rank</th>
              <th className='text-right!'>Claim</th>
            </tr>
          </thead>
          <tbody>
            {s.creditors.map((c) => (
              <tr key={c.id}>
                <td className='pr-3'>
                  {c.name}
                  <span className='block text-[14px] text-[#5c5c5c]'>{c.basis}</span>
                </td>
                <td className='pr-3 capitalize'>{c.rank}</td>
                <td className='text-right tabular-nums'>{usd(c.cents)}</td>
              </tr>
            ))}
            {!s.creditors.length && (
              <tr>
                <td colSpan={3}>Nobody has a claim right now.</td>
              </tr>
            )}
            <tr className='font-bold'>
              <td colSpan={2}>Total</td>
              <td className='text-right tabular-nums'>{usd(debts)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        <b>Schedule I and J.</b> Average income {usd(s.incomeCents)} a month, average expenses{' '}
        {usd(s.expensesCents)} a month.
      </p>
    </div>
  );
}

const STEPS = ['Debtor', 'Counseling', 'Attorney', 'Schedules', 'Statement', 'Review and file'] as const;
const EMPTY: Petition = { debtor: 'person', chapter: 7, reason: '' };

function PetitionForm(): React.JSX.Element {
  const { navigate } = useNav();
  const stored = court.use((s) => s.petition);
  const petition = stored ?? EMPTY;
  const company = separateCompany();
  const [step, setStep] = useState<(typeof STEPS)[number]>('Debtor');
  const [schedules, setSchedules] = useState<Schedules>();
  const [blocks, setBlocks] = useState<string[]>();
  const [source, setSource] = useState<PaySource | null>(null);
  const [sworn, setSworn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow(30_000);
  const books = useMoney((s) => s.txns.length);
  const steps = STEPS.filter((s) => s !== 'Counseling' || petition.debtor === 'person');
  const { debtor } = petition;
  useEffect(() => {
    let live = true;
    void schedulesOf(debtor).then((s) => live && setSchedules(s));
    return () => {
      live = false;
    };
  }, [debtor, books]);
  useEffect(() => {
    let live = true;
    void obstacles(petition).then((list) => live && setBlocks(list));
    return () => {
      live = false;
    };
  }, [petition, books]);
  const go = (by: number): void => {
    setProblem(null);
    setStep(steps[steps.indexOf(step) + by]);
  };
  const seat = courtFor(debtor);
  const poor = !!schedules && mayAskForWaiver(petition, schedules);
  const waived = poor && !!petition.waiveFee;
  const costs = filingCosts({ ...petition, waiveFee: waived });
  const test = schedules && debtor === 'person' ? meansTest(schedules) : null;
  const counseling = petition.counseling;
  const onCredit = !waived && !!source && resolveSource(source).account?.kind === 'credit';
  const file = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const result = await filePetition(source);
    setBusy(false);
    if (typeof result === 'string') return setProblem(result);
    openUrl(caseUrl(result));
    navigate('/bankruptcy', { replace: true });
  };
  return (
    <Frame>
      <Crumbs here='Voluntary petition' />
      <h1 className='text-[34px] leading-tight'>Voluntary petition</h1>
      <p className='pt-1 pb-6 text-[#454545]'>
        U.S. Bankruptcy Court, {seat.name}, {seat.city}. Official Form {debtor === 'company' ? '201' : '101'}
      </p>
      <ol className='flex flex-wrap gap-x-1 gap-y-3 pb-8'>
        {steps.map((s, i) => {
          const at = steps.indexOf(step);
          return (
            <li key={s} className='min-w-24 flex-1'>
              <button
                type='button'
                aria-current={s === step ? 'step' : undefined}
                onClick={() => (setProblem(null), setStep(s))}
                className={cn(
                  'w-full border-t-8 pt-1.5 text-left text-[15px] leading-tight',
                  i <= at ? 'border-[#005ea2]' : 'border-[#c9c9c9] text-[#5c5c5c]',
                  i === at && 'font-bold'
                )}
              >
                {i + 1}. {s}
              </button>
            </li>
          );
        })}
      </ol>
      {step === 'Debtor' && (
        <div className='space-y-8'>
          <div className='space-y-3'>
            <h2 className='text-[24px]'>Who is filing?</h2>
            <Tiles<Debtor>
              name='Debtor'
              value={debtor}
              onChange={(d) => changePetition({ debtor: d })}
              options={[
                {
                  value: 'person',
                  label: playerName(),
                  detail: 'You, with everything you own and owe in your own name'
                },
                {
                  value: 'company',
                  label: company?.legalName ?? 'A company',
                  detail: company
                    ? 'The company, with its own accounts and debts. Loans you guaranteed come back to you.'
                    : 'You have no registered company that could file on its own.',
                  disabled: !company
                }
              ]}
            />
          </div>
          <div className='space-y-3'>
            <h2 className='text-[24px]'>Under which chapter?</h2>
            <Tiles<Chapter>
              name='Chapter'
              value={petition.chapter}
              onChange={(chapter) => changePetition({ chapter })}
              options={[
                {
                  value: 7,
                  label: 'Chapter 7, liquidation',
                  detail:
                    debtor === 'company'
                      ? `The company closes. Court fees ${usd(FILING_FEE[7])}`
                      : `Sell what is not protected, then most debts are gone. Court fees ${usd(FILING_FEE[7])}`
                },
                {
                  value: 11,
                  label: 'Chapter 11, reorganization',
                  detail: `Keep going and pay creditors under a plan. Court fees ${usd(FILING_FEE[11])}`
                }
              ]}
            />
          </div>
        </div>
      )}
      {step === 'Counseling' && (
        <div className='space-y-5'>
          <h2 className='text-[24px]'>Credit counseling</h2>
          <p>
            People have to get a briefing from an approved agency in the 180 days before they file. It takes
            about an hour, online, and looks at your budget and at ways around bankruptcy.
          </p>
          {counseling?.certificate ? (
            <Alert tone='success' title='Briefing completed'>
              Certificate {counseling.certificate}
            </Alert>
          ) : counseling ? (
            <Alert title='The briefing is running'>
              {now < counseling.startedAt + HOUR
                ? `It ends in about ${Math.max(1, Math.round((counseling.startedAt + HOUR - now) / 60_000))} minutes.`
                : 'It is being closed.'}{' '}
              The certificate comes by email and is added here.
            </Alert>
          ) : (
            <>
              <PayWith value={source} onChange={setSource} autoSelect label='Pay the agency with' />
              <GovButton disabled={!source} onClick={() => setProblem(startCounseling(source!))}>
                Start the briefing for {usd(COUNSELING_FEE)}
              </GovButton>
            </>
          )}
        </div>
      )}
      {step === 'Attorney' && (
        <div className='space-y-4'>
          <h2 className='text-[24px]'>Who represents you?</h2>
          <p>
            {debtor === 'company'
              ? 'A company may not appear in federal court without a lawyer.'
              : 'You may file on your own. A lawyer knows the exemptions and sits next to you at the meeting of creditors.'}
          </p>
          <Tiles
            name='Attorney'
            value={petition.attorneyId ?? (debtor === 'person' ? 'none' : undefined)}
            onChange={(id) => changePetition({ attorneyId: id === 'none' ? undefined : id })}
            options={[
              ...(debtor === 'person'
                ? [{ value: 'none', label: 'No attorney', detail: 'Filing pro se' }]
                : []),
              ...attorneysFor(seat).map((a) => ({
                value: a.id,
                label: `${a.name}, ${a.firm}`,
                detail: (
                  <>
                    {a.about}
                    <b className='block pt-1'>
                      {usd(a.feeCents[petition.chapter])} {petition.chapter === 7 ? 'flat fee' : 'retainer'}
                    </b>
                  </>
                )
              }))
            ]}
          />
        </div>
      )}
      {step === 'Schedules' && (
        <div className='space-y-5'>
          <h2 className='text-[24px]'>Schedules</h2>
          <p>
            Taken from your accounts, holdings, loans, unpaid bills and claims. You sign them under penalty of
            perjury.
          </p>
          {schedules ? <ScheduleTables s={schedules} /> : <p role='status'>Reading your accounts.</p>}
          {test && petition.chapter === 7 && (
            <Alert
              tone={test.passed ? 'success' : 'error'}
              title={test.passed ? 'Means test passed' : 'Means test not passed'}
            >
              {test.passed
                ? 'Chapter 7 is open to you.'
                : `Your income leaves ${usd(test.leftCents)} a month for creditors, so the court would presume abuse. Chapter 11 is still open to you.`}
            </Alert>
          )}
        </div>
      )}
      {step === 'Statement' && (
        <div className='space-y-3'>
          <h2 className='text-[24px]'>What led to this?</h2>
          <p>
            Tell the court in your own words what happened. It becomes a public record: creditors, employees
            and reporters can read it, and the trustee will ask about it.
          </p>
          <textarea
            value={petition.reason}
            onChange={(e) => changePetition({ reason: e.target.value })}
            rows={9}
            maxLength={3000}
            aria-label='What led to this'
            className='w-full border border-[#565c65] bg-white p-3 text-[17px] outline-none focus:outline-4 focus:outline-[#2491ff]'
          />
          <p className='text-[15px] text-[#5c5c5c]'>{petition.reason.length} of 3,000 characters</p>
        </div>
      )}
      {step === 'Review and file' && (
        <div className='space-y-6'>
          <h2 className='text-[24px]'>Review and file</h2>
          {blocks && blocks.length > 0 && (
            <Alert tone='warning' title='Before you can file'>
              <ul className='list-disc pl-5'>
                {blocks.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </Alert>
          )}
          <table className={table}>
            <tbody>
              <tr>
                <td className='pr-4 font-bold'>Debtor</td>
                <td className='text-right'>{debtor === 'company' ? company?.legalName : playerName()}</td>
              </tr>
              <tr>
                <td className='pr-4 font-bold'>Chapter</td>
                <td className='text-right'>{petition.chapter}</td>
              </tr>
              {schedules && (
                <>
                  <tr>
                    <td className='font-bold'>Property</td>
                    <td className='text-right'>{usd(schedules.assets.reduce((s, a) => s + a.cents, 0))}</td>
                  </tr>
                  <tr>
                    <td className='font-bold'>Debts</td>
                    <td className='text-right'>
                      {usd(schedules.creditors.reduce((s, c) => s + c.cents, 0))},{' '}
                      {countOf(schedules.creditors)}
                    </td>
                  </tr>
                </>
              )}
              {costs.map((c) => (
                <tr key={c.label}>
                  <td className='pr-4 font-bold'>{c.label}</td>
                  <td className='text-right tabular-nums'>{usd(c.cents)}</td>
                </tr>
              ))}
              <tr className='text-[18px] font-bold'>
                <td>To pay now</td>
                <td className='text-right tabular-nums'>{usd(costs.reduce((s, c) => s + c.cents, 0))}</td>
              </tr>
            </tbody>
          </table>
          {blocks?.length === 0 && (
            <>
              {poor && (
                <label className='flex gap-3'>
                  <input
                    type='checkbox'
                    checked={waived}
                    onChange={(e) => changePetition({ waiveFee: e.target.checked })}
                    className='mt-1 size-5 shrink-0 accent-[#005ea2]'
                  />
                  <span>
                    I cannot pay the fee, not even in installments, and ask the court to waive it. Official
                    Form 103B
                  </span>
                </label>
              )}
              {!waived && <PayWith value={source} onChange={setSource} autoSelect label='Pay with' />}
              {onCredit && (
                <Alert tone='error'>
                  The court does not take the credit card of a debtor. Pay from a bank account or with a debit
                  card.
                </Alert>
              )}
              <label className='flex gap-3'>
                <input
                  type='checkbox'
                  checked={sworn}
                  onChange={(e) => setSworn(e.target.checked)}
                  className='mt-1 size-5 shrink-0 accent-[#005ea2]'
                />
                <span>
                  I declare under penalty of perjury that the petition and schedules are true. I understand
                  that filing is public and cannot simply be taken back.
                </span>
              </label>
              <GovButton
                disabled={!sworn || (!waived && (!source || onCredit)) || busy}
                colour='#b50909'
                onClick={() => void file()}
              >
                {busy ? 'Filing' : 'File the petition'}
              </GovButton>
            </>
          )}
        </div>
      )}
      {problem && (
        <div className='pt-6'>
          <Alert tone='error'>{problem}</Alert>
        </div>
      )}
      <div className='mt-9 flex gap-3 border-t border-[#c9c9c9] pt-5'>
        {step !== 'Debtor' && (
          <GovButton outline onClick={() => go(-1)}>
            Back
          </GovButton>
        )}
        {step !== 'Review and file' && (
          <GovButton
            onClick={() => {
              if (!stored) changePetition({});
              go(1);
            }}
          >
            Save and continue
          </GovButton>
        )}
      </div>
      {stored && (
        <p className='flex items-center gap-2 pt-4 text-[15px] text-[#216e1f]'>
          <Check className='size-4' /> Your draft is saved.{' '}
          <button
            type='button'
            className='text-[#005ea2] underline'
            onClick={() => (
              court.set(
                (s) =>
                  void (s.petition = stored.counseling ? { ...EMPTY, counseling: stored.counseling } : null)
              ),
              setStep('Debtor')
            )}
          >
            Clear it
          </button>
        </p>
      )}
      <p className='pt-2 text-[15px] text-[#5c5c5c]'>
        Simulation of a court filing. Want to try something else first?{' '}
        <button
          type='button'
          className='text-[#005ea2] underline'
          onClick={() => openApp('bank', '/plan/debts')}
        >
          See your debts in Chase
        </button>
      </p>
    </Frame>
  );
}

/** Everything else on uscourts.gov is the real site. Its bankruptcy page is the one that works here. */
function RealSite({ surface: { path, navigate, host } }: { surface: SurfaceProps }): React.JSX.Element {
  const onMessage = useCallback(
    (message: PageMessage) => {
      if (message.type !== 'mirror:navigate') return;
      const to = new URL(message.url);
      if (!/^(www\.)?uscourts\.gov$/.test(to.host) || message.newTab)
        return openUrl(to.href, { newTab: message.newTab });
      navigate(to.pathname + to.search + to.hash);
    },
    [navigate]
  );
  return (
    <div className='flex h-full flex-col'>
      {cases() && (
        <button
          type='button'
          onClick={() => navigate('/bankruptcy')}
          className='shrink-0 bg-[#112f4e] px-4 py-2 text-left font-source text-[15px] text-white hover:underline'
        >
          You have an open bankruptcy case. Go to your cases
        </button>
      )}
      <LivePage
        key={path}
        url={`https://${host || 'www.uscourts.gov'}${path}`}
        theme='light'
        onMessage={onMessage}
        className='min-h-0 w-full flex-1 bg-white'
      />
    </div>
  );
}
const cases = (): boolean => court.get().cases.some(isRunning);

export default function Courts(props: SurfaceProps): React.JSX.Element {
  const path = props.path.split('?')[0].replace(/\/$/, '');
  return (
    <Nav.Provider value={props}>
      <div className='@container h-full'>
        {/^(\/court-programs|\/services-forms)?\/bankruptcy$/.test(path) ? (
          <Landing />
        ) : path === '/bankruptcy/petition' ? (
          <PetitionForm />
        ) : (
          <RealSite surface={props} />
        )}
      </div>
    </Nav.Provider>
  );
}
