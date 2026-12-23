import { useState } from 'react';
import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { usd } from '@/world/money';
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

const BUTTON =
  'border-b-2 border-[#002d18] bg-[#0f7a52] px-[10px] pt-[7px] pb-[8px] text-left text-[19px] leading-[25px] text-white hover:bg-[#0a5c3e] focus:bg-[#ffdd00] focus:text-black disabled:opacity-50';
const SKIN: Skin = {
  form: 'space-y-6',
  row: 'space-y-1.5',
  label: 'block text-[19px] font-bold',
  field:
    'h-10 w-full max-w-xl border-2 border-[#0b0c0c] bg-white px-1.5 text-[19px] focus:outline-3 focus:outline-[#ffdd00]',
  area: 'w-full border-2 border-[#0b0c0c] bg-white px-1.5 py-1 text-[19px] focus:outline-3 focus:outline-[#ffdd00]',
  button: BUTTON,
  second:
    'border-b-2 border-[#929191] bg-[#f3f2f1] px-[10px] pt-[7px] pb-[8px] text-[19px] leading-[25px] text-[#0b0c0c] hover:bg-[#dbdad9] disabled:opacity-50',
  error: 'border-l-[5px] border-[#ca3535] pl-4 text-[19px] font-bold text-[#ca3535]',
  note: 'text-[16px] text-[#484949]'
};

const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }): React.JSX.Element => (
  <button
    className='text-left text-[#1a65a6] underline underline-offset-[3px] hover:decoration-[3px]'
    onClick={onClick}
  >
    {children}
  </button>
);

const ukDay = (at: number): string => new Date(at).toLocaleDateString('en-GB', { dateStyle: 'long' });

const Wordmark = (): React.JSX.Element => (
  <svg viewBox='0 0 162 30' role='img' aria-label='GOV.UK' className='h-[30px] w-[162px]' fill='#fff'>
    <circle cx='16' cy='3.4' r='1.6' />
    <path d='M15.2 5h1.6v2.4h2v1.6h-2V12h-1.6V9h-2V7.4h2zM1 24.6L3 30h26l2-5.4c-4.7-1.2-9.7-1.8-15-1.8s-10.3.6-15 1.8z' />
    <path d='M2.2 14.8l3.3 6.5c2.7-.5 5.7-.8 8.8-.9l-1.5-6.8-2.7 3-2.1-4.6-2.2 4.3zM29.8 14.8l-3.3 6.5c-2.7-.5-5.7-.8-8.8-.9l1.5-6.8 2.7 3 2.1-4.6 2.2 4.3z' />
    {[
      [2, 12.5],
      [6.5, 9.3],
      [11, 8],
      [21, 8],
      [25.5, 9.3],
      [30, 12.5]
    ].map(([cx, cy]) => (
      <circle key={cx} cx={cx} cy={cy} r='1.5' />
    ))}
    <text
      x='41'
      y='28'
      fontFamily='Inter, Arial, sans-serif'
      fontWeight='700'
      fontSize='30'
      letterSpacing='-.6'
    >
      GOV
    </text>
    <circle cx='113' cy='18' r='3.7' fill='#00ffe0' />
    <text
      x='119'
      y='28'
      fontFamily='Inter, Arial, sans-serif'
      fontWeight='700'
      fontSize='30'
      letterSpacing='-.6'
    >
      UK
    </text>
  </svg>
);

const H1 = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h1 className='mb-6 text-[27px] leading-[1.15] font-bold @3xl:text-[36px]'>{children}</h1>
);

/** Court and tribunal hearings: find a case, read what the parties may read, reply to a claim, make one. */
export default function CourtHearings({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const { parts } = routeOf(path);
  const [page, id, action, entryId] = parts;
  const known = law.use((s) => s.cases)[id ?? ''];
  const file = page === 'case' && known?.host === host && known.filedAt ? known : undefined;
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
      className={cn(
        styles.govuk,
        'light flex h-full flex-col overflow-y-auto bg-white text-[16px] leading-[1.32] text-[#0b0c0c] @3xl:text-[19px]'
      )}
    >
      <header className='shrink-0'>
        <div className='bg-[#1d70b8]'>
          <div className='mx-auto flex h-[61px] max-w-[960px] items-center px-4 @5xl:px-0'>
            <button onClick={() => navigate('/')}>
              <Wordmark />
            </button>
          </div>
        </div>
        <div className='border-b border-[#8eb8dc] bg-[#f4f8fb]'>
          <div className='mx-auto flex min-h-[59px] max-w-[960px] items-center justify-between gap-3 px-4 @5xl:px-0'>
            <button className='text-left font-bold' onClick={() => navigate('/')}>
              Court and tribunal hearings
            </button>
            <SimMark provenance='simulated' />
          </div>
        </div>
      </header>
      <main className='mx-auto w-full max-w-[960px] flex-1 px-4 pb-14 @5xl:px-0'>
        <p className='mb-10 flex items-center gap-2.5 border-b border-[#8eb8dc] py-2 text-[14px] @3xl:text-[16px]'>
          <span className='bg-[#d2e2f1] px-2 py-0.5 text-[#0c2d4a]'>beta</span> This is a new service.
        </p>
        <div className='max-w-[640px]'>
          {!page && <Start navigate={navigate} />}
          {page === 'search' && <Find host={host} navigate={navigate} />}
          {page === 'claim' && (
            <>
              <H1>Make a claim</H1>
              <ClaimForm
                skin={SKIN}
                onFiled={(made, sued) =>
                  sued && made.host === host
                    ? navigate(`/case/${made.id}`)
                    : visit(
                        sued && made.host
                          ? `https://${made.host}/case/${made.id}`
                          : 'https://mail.google.com/mail/u/0/#sent'
                      )
                }
              />
            </>
          )}
          {page === 'case' &&
            (!file ? (
              <>
                <H1>Case not found</H1>
                <p>Check the claim number on the letter from the court.</p>
              </>
            ) : action === 'file' ? (
              <>
                <H1>Send a document to the court</H1>
                <p className='mb-6'>
                  {file.title}, claim number {file.docket}
                </p>
                <FilingForm file={file} skin={SKIN} onFiled={() => navigate(`/case/${file.id}`)} />
              </>
            ) : (
              <CaseView file={file} navigate={navigate} />
            ))}
        </div>
      </main>
      <footer className='shrink-0 border-t-[10px] border-[#1d70b8] bg-[#f4f8fb]'>
        <div className='mx-auto max-w-[960px] px-4 py-8 text-[16px] @5xl:px-0'>
          Simulated service. It holds only cases of this fictional world.
        </div>
      </footer>
    </div>
  );
}

const Start = ({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element => (
  <>
    <H1>Court and tribunal hearings</H1>
    <p className='mb-4'>You can use this service to get information about:</p>
    <ul className='mb-6 list-disc space-y-1 pl-5'>
      <li>Hearings in Civil and Family Courts in England and Wales</li>
      <li>Hearings in the Royal Courts of Justice and the Rolls Building</li>
      <li>Hearings in Employment Tribunals</li>
    </ul>
    <p className='mb-6'>
      If you have a claim number you can read the documents of your case and reply to a claim.
    </p>
    <button
      className={cn(BUTTON, 'mb-10 flex items-center gap-3 text-[24px] font-bold')}
      onClick={() => navigate('/search')}
    >
      Continue
      <svg viewBox='0 0 33 40' aria-hidden className='h-[19px] w-[17px]' fill='currentColor'>
        <path d='M0 0h13l20 20-20 20H0l20-20z' />
      </svg>
    </button>
    <h2 className='mb-3 text-[24px] font-bold'>Before you start</h2>
    <p>
      If somebody owes you money you can{' '}
      <Link onClick={() => navigate('/claim')}>make a court claim for money</Link>.
    </p>
  </>
);

function Find({ host, navigate }: Pick<SurfaceProps, 'host' | 'navigate'>): React.JSX.Element {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<LegalCase[]>();
  return (
    <>
      <H1>Find a court or tribunal hearing</H1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const byNumber = /\d/.test(words) ? findCases({ number: words, host }) : [];
          setFound(byNumber.length ? byNumber : findCases({ name: words, host }));
        }}
      >
        <label className='mb-1 block font-bold' htmlFor='uk-find'>
          Claim number or name of a party
        </label>
        <p className='mb-2 text-[#484949]'>For example, 123MC456 or Smith</p>
        <input
          id='uk-find'
          className={cn(SKIN.field, 'mb-6')}
          value={words}
          onChange={({ target }) => setWords(target.value)}
        />
        <button className={BUTTON} disabled={!words.trim()}>
          Search
        </button>
      </form>
      {found && (
        <section className='mt-10'>
          <h2 className='mb-3 text-[24px] font-bold'>
            {found.length} {found.length === 1 ? 'result' : 'results'}
          </h2>
          <ul>
            {found.map((file) => (
              <li key={file.id} className='border-t border-[#b1b4b6] py-3'>
                <Link onClick={() => navigate(`/case/${file.id}`)}>{file.title}</Link>
                <p className='text-[#484949]'>
                  {file.docket}, {file.court}
                </p>
              </li>
            ))}
          </ul>
          {!found.length && <p>There are no matching results. Check the spelling or the number.</p>}
        </section>
      )}
    </>
  );
}

function CaseView({
  file,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { file: LegalCase }): React.JSX.Element {
  const { judgment } = file;
  const criminal = file.kind === 'criminal';
  const rows = [
    [criminal ? 'Case number' : 'Claim number', file.docket],
    ['Court', file.court],
    [criminal ? 'Prosecution' : 'Claimant', file.plaintiff.name],
    ['Defendant', file.defendant.name],
    criminal
      ? ['Offence', file.cause]
      : ['Amount claimed', file.demandCents ? usd(file.demandCents) : 'No amount'],
    [criminal ? 'Charged' : 'Issued', ukDay(file.filedAt ?? file.openedAt)],
    ['Judge', file.judge?.name ?? 'Not yet assigned'],
    ...(file.hearingAt && file.stage !== 'closed' ? [['Hearing', courtTime(file.hearingAt)]] : []),
    ...(judgment
      ? [
          [
            'Judgment',
            judgment.sentence ??
              `For ${file[judgment.winner].name}, ${usd(judgment.amountCents + judgment.costsCents)}${judgment.byDefault ? ', in default of a response' : ''}`
          ],
          ...(judgment.sentence && !judgment.amountCents ? [] : [['Paid', usd(judgment.paidCents)]])
        ]
      : []),
    ['Status', file.stage === 'closed' ? 'Closed' : judgment ? 'Judgment given' : 'Open']
  ];
  return (
    <>
      <H1>{file.title}</H1>
      <dl className='mb-8'>
        {rows.map(([name, value]) => (
          <div key={name} className='grid border-b border-[#b1b4b6] py-2.5 @lg:grid-cols-[200px_1fr]'>
            <dt className='font-bold'>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className='mb-8 empty:hidden'>
        <CaseActions file={file} skin={SKIN} />
      </div>
      {openPapers(file).length > 0 && (
        <button className={cn(BUTTON, 'mb-10')} onClick={() => navigate(`/case/${file.id}/file`)}>
          Send a document to the court
        </button>
      )}
      <h2 className='mb-3 text-[24px] font-bold'>Documents</h2>
      <ul>
        {file.entries
          .filter(({ number }) => number)
          .reverse()
          .map((entry) => (
            <li key={entry.id} className='border-t border-[#b1b4b6] py-3'>
              <Link onClick={() => navigate(`/case/${file.id}/document/${entry.id}`)}>{entry.title}</Link>
              <p className='text-[#484949]'>
                {ukDay(entry.at)}, {entry.by === 'court' ? file.court : file[entry.by].name}
              </p>
            </li>
          ))}
      </ul>
    </>
  );
}
