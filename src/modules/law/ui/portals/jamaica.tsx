import { useState } from 'react';
import cn from 'clsx';
import { BookOpen, CircleQuestionMark, Layers, SquarePen } from 'lucide-react';
import { SimMark } from '@/ui/sim-mark';
import { useNow } from '@/kernel/clock';
import { usd } from '@/world/money';
import { isPublic } from '../../engine/docket';
import { findCases } from '../../engine/search';
import { law } from '../../engine/state';
import { CaseActions } from '../case-actions';
import { CaseDocument } from '../document-viewer';
import { ClaimForm, FilingForm, openPapers } from '../forms';
import { courtTime, routeOf, visit } from '../route';
import styles from '../law.module.css';
import type { SurfaceProps } from '@/contracts/module';
import type { LegalCase } from '@/contracts/law';
import type { Skin } from '../forms';
import type { ReactNode } from 'react';

const BLUE = '#1558a8';
const SKIN: Skin = {
  form: 'space-y-3 text-[13px]',
  row: 'space-y-0.5',
  label: 'block font-bold',
  field: 'h-7 w-full max-w-md border border-[#7a9cc6] bg-white px-1.5 text-[13px]',
  area: 'w-full border border-[#7a9cc6] bg-white px-1.5 py-1 text-[13px]',
  button:
    'rounded border border-[#0f3f78] bg-[#1558a8] px-3 py-1 text-[13px] text-white hover:bg-[#0f4587] disabled:opacity-50',
  second:
    'rounded border border-[#7a9cc6] bg-[#e4edf8] px-3 py-1 text-[13px] text-[#1558a8] disabled:opacity-50',
  error: 'font-bold text-[#a00]',
  note: 'text-[12.5px] text-[#444]'
};

const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }): React.JSX.Element => (
  <button className='text-left underline hover:text-[#1558a8]' onClick={onClick}>
    {children}
  </button>
);

const SIDE: [string, string][] = [
  ['About The Court', '/about'],
  ['Court List', '/court-list'],
  ['Judgments', '/judgments'],
  ['Case Search', '/search'],
  ['Court Forms', '/court-forms']
];

const SERVICES = [
  { name: 'Court Lists', to: '/court-list', icon: BookOpen },
  { name: 'Case Search', to: '/search', icon: Layers },
  { name: 'File a Claim', to: '/court-forms', icon: SquarePen },
  { name: 'F A Q', to: '/about', icon: CircleQuestionMark }
];

const caribDay = (at: number): string => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'long' });

export default function SupremeCourtJamaica({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const { parts } = routeOf(path);
  const [page, id, action, entryId] = parts;
  const parish = host === 'parishcourt.gov.jm';
  const cases = law.use((s) => s.cases);
  const mine = Object.values(cases).filter((c) => c.host === host && c.filedAt && isPublic(c));
  const file = page === 'case' ? mine.find((c) => c.id === id) : undefined;
  const entry = file?.entries.find((e) => e.id === entryId);
  if (file && action === 'document' && entry)
    return (
      <CaseDocument
        file={file}
        entry={entry}
        onBack={() => navigate(`/case/${file.id}`)}
        className='light h-full overflow-y-auto'
      />
    );
  return (
    <div
      className={cn(styles.arial, styles.kingston, 'light h-full overflow-y-auto text-[13px] text-[#222]')}
    >
      <div className='mx-auto min-h-full max-w-[916px] rounded-t-2xl border border-[#1558a8] bg-white p-2'>
        <header>
          <div className='rounded-t-lg bg-[#1558a8] px-2 pt-2 text-white'>
            <div className='h-1.5 rounded-full bg-white' />
            <nav className='flex flex-wrap justify-end divide-x divide-white/40 px-1 py-2 text-[12px] uppercase [&>button]:px-4 [&>button]:uppercase'>
              {[
                ['Home', '/'],
                ['Contact Us', '/about'],
                ['Judgments', '/judgments']
              ].map(([name, to]) => (
                <button key={name} className='hover:underline' onClick={() => navigate(to)}>
                  {name}
                </button>
              ))}
              <button className='hover:underline' onClick={() => visit('https://www.gov.jm/')}>
                gov.jm
              </button>
            </nav>
          </div>
          {parish ? (
            <button
              className='block w-full rounded-b-lg border-x border-b border-[#1558a8] bg-[#e4edf8] px-4 py-6 text-left text-[#0e47a1]'
              onClick={() => navigate('/')}
            >
              <span className='block text-[22px] font-bold'>Parish Courts of Jamaica</span>
              <span className='text-[13px]'>Corporate Area, Criminal Division, Half Way Tree</span>
            </button>
          ) : (
            <button
              aria-label='The Supreme Court of Jamaica'
              className={cn(styles.banner, 'block aspect-[898/182] w-full rounded-b-lg')}
              onClick={() => navigate('/')}
            />
          )}
        </header>
        <div className='flex flex-col gap-4 pt-4 @2xl:flex-row'>
          <nav className='shrink-0 rounded-md border border-[#1558a8] p-0.5 pt-2 @2xl:w-[168px]'>
            {SIDE.map(([name, to]) => (
              <button
                key={name}
                className='mb-1 block w-full rounded bg-[#1558a8] px-1.5 py-2 text-left text-[13px] text-white hover:bg-[#0f4587]'
                onClick={() => navigate(to)}
              >
                {name}
              </button>
            ))}
            <p className='p-1 text-center'>
              <SimMark provenance='simulated' verbose />
            </p>
          </nav>
          <main className='min-w-0 flex-1 pb-8'>
            {!page && <Home navigate={navigate} cases={mine} />}
            {page === 'about' && (
              <Page title='About The Court'>
                {parish && (
                  <p>
                    A Parish Judge decides here without a jury, on criminal matters that are not for the
                    Supreme Court and on civil claims of up to one million Jamaican dollars. Whoever is
                    convicted can appeal to the Court of Appeal, by word of mouth at once or in writing within
                    fourteen days.
                  </p>
                )}
                <p>
                  The Supreme Court hears serious civil and criminal matters of the whole island. Claims of up
                  to one million Jamaican dollars belong to the Parish Courts. The registry of the Civil
                  Division is at King Street, Kingston.
                </p>
                <p>
                  Documents can be filed here under Court Forms, at the registry, or by mail to the registry.
                </p>
              </Page>
            )}
            {page === 'court-list' && <CourtList host={host} cases={mine} navigate={navigate} />}
            {page === 'judgments' && (
              <Page title='Judgments'>
                {mine
                  .filter(({ judgment }) => judgment)
                  .map((c) => (
                    <p key={c.id}>
                      <Link onClick={() => navigate(`/case/${c.id}`)}>
                        {c.title}, {c.docket}
                      </Link>{' '}
                      delivered {caribDay(c.judgment?.at ?? 0)}
                    </p>
                  ))}
                {!mine.some(({ judgment }) => judgment) && <p>No judgments have been published yet.</p>}
              </Page>
            )}
            {page === 'search' && <Find host={host} navigate={navigate} />}
            {page === 'court-forms' && (
              <Page title='Court Forms: Claim Form (Form 1)'>
                <ClaimForm
                  skin={SKIN}
                  onFiled={(made, sued) =>
                    sued && made.host === host
                      ? navigate(`/case/${made.id}`)
                      : visit('https://mail.google.com/mail/u/0/#inbox')
                  }
                />
              </Page>
            )}
            {page === 'case' &&
              (!file ? (
                <Page title='Not found'>
                  <p>No claim with this address exists in this court.</p>
                </Page>
              ) : action === 'file' ? (
                <Page title={`File a document: ${file.docket}`}>
                  <FilingForm file={file} skin={SKIN} onFiled={() => navigate(`/case/${file.id}`)} />
                </Page>
              ) : (
                <CaseView file={file} navigate={navigate} />
              ))}
          </main>
        </div>
      </div>
    </div>
  );
}

const Page = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className='space-y-3 leading-[19px]'>
    <h1 className='border-b-4 pb-1 text-[19px] font-bold' style={{ borderColor: BLUE, color: BLUE }}>
      {title}
    </h1>
    {children}
  </section>
);

const Home = ({
  cases,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { cases: LegalCase[] }): React.JSX.Element => (
  <div className='space-y-4'>
    <div className='grid grid-cols-2 gap-2 border-b border-[#bbb] pb-3 @xl:grid-cols-4'>
      {SERVICES.map(({ name, to, icon: Icon }) => (
        <button
          key={name}
          className='border border-b-2 border-[#dde] border-b-[#1558a8] p-2 text-center text-[#0e47a1] hover:bg-[#f2f6fb]'
          onClick={() => navigate(to)}
        >
          <Icon className='mx-auto mb-1.5 size-9' strokeWidth={1.2} />
          <span className='text-[14px] underline'>{name}</span>
        </button>
      ))}
    </div>
    <div className='rounded-md border border-[#1558a8] bg-[#e4edf8] p-2'>
      <h2 className='mb-2 text-[11px] font-bold'>Latest Updates:</h2>
      {cases.slice(0, 5).map((c) => (
        <p key={c.id} className='mb-1.5'>
          <Link onClick={() => navigate(`/case/${c.id}`)}>
            {c.title}, {c.docket}
          </Link>
        </p>
      ))}
      <p>
        <Link onClick={() => navigate('/court-list')}>Court List</Link>
      </p>
    </div>
    <p>
      The purpose of this website is to provide information about the Supreme and Parish Courts and access to
      the procedures and daily activities at the Supreme Court.
    </p>
  </div>
);

function CourtList({
  cases,
  host,
  navigate
}: Pick<SurfaceProps, 'navigate' | 'host'> & { cases: LegalCase[] }): React.JSX.Element {
  const division = host === 'parishcourt.gov.jm' ? 'Criminal' : 'Civil';
  const now = useNow(60_000);
  const listed = cases.filter((c) => c.stage !== 'closed' && c.hearingAt && c.hearingAt > now);
  return (
    <Page title={`Court List (${division} Division)`}>
      {listed.map((c) => (
        <p key={c.id}>
          <b>{courtTime(c.hearingAt ?? 0)}</b>, {c.judge?.name}:{' '}
          <Link onClick={() => navigate(`/case/${c.id}`)}>
            {c.docket} {c.title}
          </Link>
        </p>
      ))}
      {!listed.length && <p>No {division.toLowerCase()} matters are listed for the coming weeks.</p>}
    </Page>
  );
}

function Find({ host, navigate }: Pick<SurfaceProps, 'host' | 'navigate'>): React.JSX.Element {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<LegalCase[]>();
  return (
    <Page title='Case Search'>
      <form
        className='flex gap-2'
        onSubmit={(event) => {
          event.preventDefault();
          const byNumber = /\d/.test(words) ? findCases({ number: words, host }) : [];
          setFound(byNumber.length ? byNumber : findCases({ name: words, host }));
        }}
      >
        <input
          aria-label='Claim number or name'
          placeholder='Claim number or name'
          className={SKIN.field}
          value={words}
          onChange={({ target }) => setWords(target.value)}
        />
        <button className={SKIN.button} disabled={!words.trim()}>
          Search
        </button>
      </form>
      {found?.map((c) => (
        <p key={c.id}>
          <Link onClick={() => navigate(`/case/${c.id}`)}>
            {c.docket} {c.title}
          </Link>
        </p>
      ))}
      {found && !found.length && <p>No claims found.</p>}
    </Page>
  );
}

function CaseView({
  file,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { file: LegalCase }): React.JSX.Element {
  const criminal = file.kind === 'criminal';
  const rows = [
    [criminal ? 'Case No.' : 'Claim No.', file.docket],
    ['Court', file.court],
    [criminal ? 'Prosecution' : 'Claimant', file.plaintiff.name],
    [criminal ? 'Accused' : 'Defendant', file.defendant.name],
    ['Charge', criminal ? file.cause : ''],
    ['Filed', caribDay(file.filedAt ?? file.openedAt)],
    ['Judge', file.judge?.name ?? ''],
    ['Hearing', file.hearingAt && file.stage !== 'closed' ? courtTime(file.hearingAt) : ''],
    [
      'Judgment',
      file.judgment
        ? (file.judgment.sentence ??
          `For ${file[file.judgment.winner].name}, ${usd(file.judgment.amountCents + file.judgment.costsCents)}`)
        : ''
    ]
  ];
  return (
    <Page title={file.title}>
      <table className='w-full'>
        <tbody>
          {rows
            .filter(([, value]) => value)
            .map(([name, value]) => (
              <tr key={name} className='border-b border-[#d5dfec]'>
                <th className='w-32 py-1.5 text-left align-top'>{name}</th>
                <td>{value}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <CaseActions file={file} skin={SKIN} />
      {openPapers(file).length > 0 && (
        <button className={SKIN.button} onClick={() => navigate(`/case/${file.id}/file`)}>
          File a document
        </button>
      )}
      <h2 className='pt-2 text-[15px] font-bold'>Documents</h2>
      <ul className='space-y-1.5'>
        {file.entries
          .filter(({ number }) => number)
          .reverse()
          .map((entry) => (
            <li key={entry.id}>
              {caribDay(entry.at)}:{' '}
              <Link onClick={() => navigate(`/case/${file.id}/document/${entry.id}`)}>{entry.title}</Link>
            </li>
          ))}
      </ul>
    </Page>
  );
}
