import { useState } from 'react';
import cn from 'clsx';
import { clock, useNow } from '@/kernel/clock';
import { openApp, openUrl } from '@/os/api';
import { usd } from '@/world/money';
import { freeCash, leastPercent, planPayment, submitPlan } from '../../engine/bankruptcy/course';
import { COURTS } from '../../engine/bankruptcy/cast';
import { court, isRunning } from '../../engine/bankruptcy/state';
import { longDate } from '../../engine/notice';
import styles from '../bank.module.css';
import { statusOf } from './courts';
import { Nav, useNav } from './kit';
import type { ReactNode } from 'react';
import type { SurfaceProps } from '@/contracts/module';
import type { BankruptcyCase, DocketEntry } from '../../engine/bankruptcy/types';

const short = (at: number): string =>
  new Date(at).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: '2-digit',
    day: '2-digit',
    year: 'numeric'
  });
const link = 'text-left text-[#0000ee] underline hover:text-[#cc0000]';
const sysButton =
  'border-2 border-[#efefef] border-r-[#767676] border-b-[#767676] bg-[#efefef] px-3 py-1 text-[14px] text-black active:border-[#767676] active:border-r-[#efefef] active:border-b-[#efefef] disabled:text-[#8a8a8a]';
const field =
  'border-2 border-[#767676] border-r-[#d8d8d8] border-b-[#d8d8d8] bg-white px-1.5 py-1 text-[15px]';
const place = (host: string): (typeof COURTS)[number] | undefined => COURTS.find((c) => c.host === host);

function Bar(): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <nav className='flex min-h-10 flex-wrap items-center gap-x-8 bg-[#0000a0] px-1 text-[14px] font-bold text-white'>
      <button
        type='button'
        aria-label='CM/ECF'
        onClick={() => navigate('/')}
        className='flex h-10 items-center'
      >
        <span className='-rotate-90 text-[12px] leading-none'>CM</span>
        <span className='-ml-1 text-[31px] leading-none tracking-tighter'>ECF</span>
      </button>
      <button type='button' className='hover:text-[#ffff99]' onClick={() => navigate('/')}>
        <u>Q</u>uery
      </button>
      <button
        type='button'
        className='hover:text-[#ffff99]'
        onClick={() => openUrl('https://www.uscourts.gov/bankruptcy')}
      >
        <u>B</u>ankruptcy
      </button>
      <span className='ml-auto pr-2 text-[12px] font-normal'>Simulated court</span>
    </nav>
  );
}
const Title = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h1 className='pb-2 text-[20px] font-bold text-[#0000cc]'>{children}</h1>
);

function Query(): React.JSX.Element {
  const { host, navigate } = useNav();
  const seat = place(host);
  const cases = court.use((s) => s.cases).filter((c) => c.courtId === seat?.id);
  const [text, setText] = useState('');
  const [found, setFound] = useState<BankruptcyCase[]>();
  const run = (event: React.FormEvent): void => {
    event.preventDefault();
    const wanted = text.trim().toLowerCase();
    setFound(cases.filter((c) => c.number.includes(wanted) || c.name.toLowerCase().includes(wanted)));
  };
  return (
    <>
      <p className={cn(styles.paper, 'py-4 text-center text-[24px] leading-tight font-bold')}>
        U.S. Bankruptcy Court
        <br />
        {seat?.name}
      </p>
      <Title>Query</Title>
      <form onSubmit={run} className='max-w-2xl border-4 border-[#cccccc] bg-[#ffffe0]'>
        <p className='bg-[#cccccc] px-2 pb-1 text-[14px] font-bold'>Search Clues</p>
        <label className='flex flex-wrap items-center gap-3 p-3 text-[14px] font-bold'>
          Case number or name
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={cn(field, 'min-w-48 flex-1 font-normal')}
          />
        </label>
        <p className='flex gap-2 px-3 pb-3'>
          <button type='submit' className={sysButton} disabled={!text.trim()}>
            Run Query
          </button>
          <button type='button' className={sysButton} onClick={() => (setText(''), setFound(undefined))}>
            Clear
          </button>
        </p>
      </form>
      <div className='pt-5'>
        {(found ?? cases).map((c) => (
          <p key={c.id} className='pb-2'>
            <button type='button' className={link} onClick={() => navigate(`/${c.number}`)}>
              {c.number}
            </button>{' '}
            {c.name}, chapter {c.chapter}, filed {short(c.filedAt)}
          </p>
        ))}
        {found && !found.length && <p>No records found.</p>}
      </div>
    </>
  );
}

function CaseHead({ c }: { c: BankruptcyCase }): React.JSX.Element {
  return (
    <div className={cn(styles.paper, 'pb-4 text-center text-[17px] leading-snug')}>
      <p className='text-[21px] font-bold'>U.S. Bankruptcy Court</p>
      <p className='font-bold'>{c.court}</p>
      <p className='font-bold'>Bankruptcy Petition #: {c.number}</p>
    </div>
  );
}

function Docket({ c }: { c: BankruptcyCase }): React.JSX.Element {
  const { navigate } = useNav();
  const now = useNow(60_000);
  const owed = c.schedules.creditors.reduce((s, k) => s + k.cents, 0);
  const paid = c.schedules.creditors.reduce((s, k) => s + k.receivedCents, 0);
  const next: [string, string] | null =
    c.stage === 'filed'
      ? ['Meeting of creditors', `${longDate(c.meetingAt)}, 10:00 AM Eastern, by video`]
      : c.stage === 'liquidation'
        ? ['Report and discharge', longDate(c.nextAt)]
        : c.stage === 'plan'
          ? ['Last day to file a plan', longDate(c.nextAt)]
          : c.stage === 'voting'
            ? ['Ballots due', longDate(c.nextAt)]
            : c.stage === 'confirmed'
              ? ['Next plan payment', `${longDate(c.nextAt)}, ${usd(c.plan?.monthlyCents ?? 0)}`]
              : null;
  return (
    <>
      <CaseHead c={c} />
      <div
        className={cn(
          styles.paper,
          'grid gap-x-8 gap-y-3 border-t border-black pt-3 text-[16px] leading-snug @3xl:grid-cols-2'
        )}
      >
        <p>
          <i>Assigned to:</i> Judge {c.judge}
          <br />
          Chapter {c.chapter}
          <br />
          Voluntary
          <br />
          {c.schedules.assets.some((a) => a.cents > a.exemptCents) ? 'Asset' : 'No asset'}
        </p>
        <p className='@3xl:text-right'>
          <i>Date filed:</i> {short(c.filedAt)}
          <br />
          {c.confirmedAt && (
            <>
              <i>Plan confirmed:</i> {short(c.confirmedAt)}
              <br />
            </>
          )}
          {c.closedAt && (
            <>
              <i>{c.stage === 'dismissed' ? 'Dismissed' : 'Closed'}:</i> {short(c.closedAt)}
              <br />
            </>
          )}
          <i>Status:</i> {statusOf(c)}
        </p>
        <p>
          <b>
            <u>Debtor</u>
          </b>
          <br />
          <b>{c.name}</b>
        </p>
        <p>
          represented by
          <br />
          {c.attorney ? (
            <>
              <b>{c.attorney.name}</b>
              <br />
              {c.attorney.firm}, {c.attorney.city}
            </>
          ) : (
            <b>PRO SE</b>
          )}
        </p>
        <p>
          <b>
            <u>Trustee</u>
          </b>
          <br />
          <b>{c.trustee}</b>
        </p>
        <p>
          Claims {usd(owed)}, paid so far {usd(paid)}
          <br />
          {c.estateCents > 0 && `In the hands of the trustee: ${usd(c.estateCents)}`}
        </p>
      </div>

      {(next ?? c.objection) && (
        <div className='my-5 border-4 border-[#cccccc] bg-[#ffffe0] p-3 text-[15px]'>
          {next && (
            <p>
              <b>{next[0]}:</b> {next[1]}
            </p>
          )}
          {c.stage === 'filed' && (
            <p className='pt-2'>
              {c.visitId ? (
                <button
                  type='button'
                  className={sysButton}
                  onClick={() => openApp('outside', `/visit/${c.visitId}`)}
                >
                  {now >= c.meetingAt - 10 * 60_000 ? 'Join the meeting' : 'Open the appointment'}
                </button>
              ) : (
                'The link to the video room comes by email.'
              )}
            </p>
          )}
          {c.objection && (
            <p className='pt-2'>
              <b>Objection to discharge:</b> {c.objection}
            </p>
          )}
          {c.missedMonths > 0 && c.stage === 'confirmed' && (
            <p className='pt-2 text-[#cc0000]'>
              <b>
                {c.missedMonths} missed plan payment{c.missedMonths > 1 ? 's' : ''}.
              </b>{' '}
              Keep enough in the bank account: the court converts the case when payments stop.
            </p>
          )}
        </div>
      )}
      {c.stage === 'plan' && <PlanForm c={c} />}
      {c.votes.length > 0 && (
        <>
          <h2 className='pt-3 pb-1 text-[16px] font-bold'>Ballots</h2>
          <Table
            head={['Creditor', 'Claim', 'Vote', 'Reason']}
            rows={c.votes.map((v) => [v.name, usd(v.cents), v.accepts ? 'Accepts' : 'Rejects', v.reason])}
          />
        </>
      )}

      <h2 className='pt-6 pb-1 text-[16px] font-bold'>Docket</h2>
      <table
        className={cn(
          styles.paper,
          'w-full border-collapse text-[16px] [&_td]:border [&_td]:border-black [&_td]:p-1.5 [&_td]:align-top [&_th]:border [&_th]:border-black [&_th]:p-1.5'
        )}
      >
        <thead>
          <tr>
            <th className='w-24'>Filing Date</th>
            <th className='w-10'>#</th>
            <th className='text-left'>Docket Text</th>
          </tr>
        </thead>
        <tbody>
          {[...c.docket]
            .sort((a, b) => b.number - a.number)
            .map((d) => (
              <tr key={d.number}>
                <td>{short(d.at)}</td>
                <td className='text-center'>
                  <button
                    type='button'
                    className={link}
                    aria-label={`Open document ${d.number}`}
                    onClick={() => navigate(`/${c.number}/${d.number}`)}
                  >
                    {d.number}
                  </button>
                </td>
                <td>{d.title}</td>
              </tr>
            ))}
        </tbody>
      </table>

      <h2 className='pt-6 pb-1 text-[16px] font-bold'>Claims register</h2>
      <Table
        head={['Creditor', 'Basis', 'Rank', 'Claim', 'Received']}
        rows={c.schedules.creditors.map((k) => [k.name, k.basis, k.rank, usd(k.cents), usd(k.receivedCents)])}
      />
      {!isRunning(c) && c.stage !== 'confirmed' && <Afterwards c={c} />}
    </>
  );
}

const Table = ({ head, rows }: { head: string[]; rows: string[][] }): React.JSX.Element => (
  <div className='overflow-x-auto'>
    <table
      className={cn(
        styles.paper,
        'w-full border-collapse text-[15px] [&_td]:border [&_td]:border-[#888] [&_td]:p-1.5 [&_td]:align-top [&_th]:border [&_th]:border-[#888] [&_th]:bg-[#dddddd] [&_th]:p-1.5 [&_th]:text-left'
      )}
    >
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((cell, n) => (
              <td key={n}>{cell}</td>
            ))}
          </tr>
        ))}
        {!rows.length && (
          <tr>
            <td colSpan={head.length}>None</td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

function Afterwards({ c }: { c: BankruptcyCase }): React.JSX.Element {
  const good = c.stage === 'discharged' || c.stage === 'completed';
  return (
    <div className='mt-6 border border-black p-4 text-[15px] leading-relaxed'>
      <h2 className='pb-1 text-[16px] font-bold'>{good ? 'What happens now' : 'What this means'}</h2>
      <p>
        {good
          ? 'Creditors in this case may never again ask you for the debts that were discharged. If one does, send them the number of this case. The filing stays on your credit report for up to ten years and weighs less every year. A secured card that you pay in full every month is the fastest way back, and nothing stops you from forming a new company tomorrow.'
          : c.stage === 'dismissed'
            ? 'The debts are back as they were, with interest. You can settle with each creditor on your own, or fix what the court found and file again.'
            : c.debtor === 'company'
              ? 'The company is closed. A company gets no discharge: what was not paid ends with it, except for loans you guaranteed yourself.'
              : 'The case is closed.'}
      </p>
      <p className='flex flex-wrap gap-x-5 pt-2'>
        <button type='button' className={link} onClick={() => openApp('bank', '/plan/credit')}>
          Watch your credit score
        </button>
        <button type='button' className={link} onClick={() => openApp('bank', '/open')}>
          Accounts and cards you can get
        </button>
      </p>
    </div>
  );
}

function PlanForm({ c }: { c: BankruptcyCase }): React.JSX.Element {
  const least = leastPercent(c);
  const [percent, setPercent] = useState(String(Math.min(100, Math.max(least, 20))));
  const [months, setMonths] = useState('36');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const monthly = planPayment(c, Number(percent) || 0, Math.max(1, Number(months) || 1));
  const free = freeCash(c);
  return (
    <form
      className='my-5 border-4 border-[#cccccc] bg-[#ffffe0] text-[15px]'
      onSubmit={(event) => {
        event.preventDefault();
        setProblem(submitPlan(c.id, { percent: Number(percent), months: Number(months), text }));
      }}
    >
      <p className='bg-[#cccccc] px-2 pb-1 font-bold'>
        File a Chapter 11 Plan{c.plans ? `, amendment ${c.plans} of 2` : ''}
      </p>
      <div className='space-y-3 p-3'>
        <p>
          In a liquidation unsecured creditors would get about {least}%. A plan has to pay at least that. You
          have about {usd(free)} a month to spare.
        </p>
        <div className='flex flex-wrap gap-x-6 gap-y-2'>
          <label className='font-bold'>
            Percent paid to unsecured creditors
            <input
              value={percent}
              onChange={(e) => setPercent(e.target.value.replace(/\D/g, '').slice(0, 3))}
              inputMode='numeric'
              className={cn(field, 'ml-2 w-16 font-normal')}
            />
          </label>
          <label className='font-bold'>
            Months
            <input
              value={months}
              onChange={(e) => setMonths(e.target.value.replace(/\D/g, '').slice(0, 2))}
              inputMode='numeric'
              className={cn(field, 'ml-2 w-16 font-normal')}
            />
          </label>
        </div>
        <p>
          Payment each month: <b>{usd(monthly)}</b>
          {monthly > free && (
            <span className='text-[#cc0000]'>
              . That is more than you have to spare, the judge would not confirm it.
            </span>
          )}
        </p>
        <label className='block font-bold'>
          How will the business be able to pay this?
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            maxLength={3000}
            className={cn(field, 'mt-1 w-full font-normal')}
          />
        </label>
        {problem && (
          <p role='alert' className='font-bold text-[#cc0000]'>
            {problem}
          </p>
        )}
        <button type='submit' className={sysButton}>
          File the plan
        </button>
      </div>
    </form>
  );
}

/** One filed paper, as the clerk stamped it. */
function Document({ c, d }: { c: BankruptcyCase; d: DocketEntry }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <>
      <p className='pb-3'>
        <button type='button' className={link} onClick={() => navigate(`/${c.number}`)}>
          Back to the docket of {c.number}
        </button>
      </p>
      <div className='bg-[#808080] p-2 @3xl:p-6'>
        <article
          className={cn(
            styles.paper,
            'mx-auto min-h-[640px] max-w-[760px] bg-white px-6 py-5 text-[17px] leading-relaxed @3xl:px-16 @3xl:py-10'
          )}
        >
          <p className='pb-6 text-center text-[13px] text-[#0000cc]'>
            Case {c.number} Doc {d.number} Filed {short(d.at)}
          </p>
          <p className='text-center leading-snug font-bold'>
            UNITED STATES BANKRUPTCY COURT
            <br />
            {c.court.toUpperCase()}
          </p>
          <div className='grid grid-cols-[1fr_auto_1fr] gap-x-4 py-6 leading-snug'>
            <p>
              In re:
              <br />
              <span className='block py-3 text-center'>{c.name},</span>
              <span className='block text-right'>Debtor.</span>
            </p>
            <p aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className='block'>
                  )
                </span>
              ))}
            </p>
            <p className='self-center'>
              Chapter {c.chapter}
              <br />
              Case No. {c.number}
              <br />
              Judge {c.judge}
            </p>
          </div>
          <h1 className='pb-5 text-center font-bold uppercase'>{d.title}</h1>
          {d.text ? (
            <p className='whitespace-pre-wrap'>{d.text}</p>
          ) : /^Schedules/.test(d.title) ? (
            <div className='space-y-6 text-[15px]'>
              <Table
                head={['Property', 'Protected', 'Value']}
                rows={c.schedules.assets.map((a) => [a.name, usd(a.exemptCents), usd(a.cents)])}
              />
              <Table
                head={['Creditor', 'Basis', 'Rank', 'Claim']}
                rows={c.schedules.creditors.map((k) => [k.name, k.basis, k.rank, usd(k.cents)])}
              />
              <p>
                Average income {usd(c.schedules.incomeCents)} and expenses {usd(c.schedules.expensesCents)} a
                month.
              </p>
            </div>
          ) : (
            <p>Entered on the docket on {longDate(d.at)}. There is no further text.</p>
          )}
          <p className='pt-10 text-[15px]'>Dated: {longDate(d.at)}</p>
        </article>
      </div>
    </>
  );
}

export default function DocketSite(props: SurfaceProps): React.JSX.Element {
  useNow(30_000);
  const [number, entry] = props.path.split('?')[0].split('/').filter(Boolean);
  const c = court.use((s) => s.cases.find((x) => x.number === number && place(props.host)?.id === x.courtId));
  // What the course of a case enters ahead of time is not public before its hour.
  const seen = c && { ...c, docket: c.docket.filter((d) => d.at <= clock.now()) };
  const d = seen?.docket.find((x) => x.number === Number(entry));
  return (
    <Nav.Provider value={props}>
      <div className={cn(styles.docket, '@container h-full overflow-y-auto text-[15px]')}>
        <Bar />
        <main className='mx-auto max-w-5xl px-3 py-4'>
          {!number ? (
            <Query />
          ) : !seen ? (
            <>
              <p className='pb-3'>
                <b>No such case.</b> There is no case {number} in this court.
              </p>
              <Query />
            </>
          ) : entry && d ? (
            <Document c={seen} d={d} />
          ) : (
            <Docket c={seen} />
          )}
        </main>
      </div>
    </Nav.Provider>
  );
}
