import { useState } from 'react';
import cn from 'clsx';
import { SimMark } from '@/ui/sim-mark';
import { signOut, useAccount } from '@/world/accounts';
import { courtAt } from '../../engine/courts';
import { countPages } from '../../engine/pacer';
import { findCases } from '../../engine/search';
import { law } from '../../engine/state';
import { ClaimForm, FilingForm } from '../forms';
import PacerLogin from '../pacer/login';
import { routeOf, visit } from '../route';
import styles from '../law.module.css';
import { CaseHead, CaseMenu, Deadlines, DocketReport, DocumentPage, History, Parties, Summary } from './case';
import { Bar, ECF } from './parts';
import type { LegalCase } from '@/contracts/law';
import type { SurfaceProps } from '@/contracts/module';

export default function Ecf(props: SurfaceProps): React.JSX.Element {
  const { path, host, navigate } = props;
  const { parts, query } = routeOf(path);
  const [page, id, extra] = parts;
  const account = useAccount('pacer');
  const cases = law.use((s) => s.cases);
  const file = page === 'case' || page === 'doc1' ? cases[id] : undefined;
  const here = file?.host === host && file.filedAt ? file : undefined;

  if (!page) return <Welcome navigate={navigate} name={courtAt(host)} />;
  // One free look for the parties, straight from the notice they got by mail.
  if (page === 'doc1' && here && !account)
    return <DocumentPage file={here} number={Number(extra)} free navigate={navigate} />;
  if (!account)
    return (
      <PacerLogin
        {...props}
        path={`/csologin/login.jsf?appurl=${encodeURIComponent(`https://${host}${path}`)}`}
      />
    );

  return (
    <div
      className={cn(
        styles.times,
        styles.plain,
        'light flex h-full flex-col overflow-y-auto bg-white text-[16px] text-black'
      )}
    >
      <Bar navigate={navigate} />
      <main className='flex-1 px-2 py-2'>
        {(page === 'case' || page === 'doc1') &&
          (here ? (
            page === 'doc1' ? (
              <DocumentPage file={here} number={Number(extra)} navigate={navigate} />
            ) : (
              <CasePage file={here} view={extra} run={query.has('run')} navigate={navigate} />
            )
          ) : (
            <p className='p-4'>
              <b>No such case.</b> This case does not exist in this court, or it is sealed.
            </p>
          ))}
        {page === 'cgi-bin' && <Query host={host} navigate={navigate} />}
        {page === 'reports' && <Reports host={host} navigate={navigate} />}
        {page === 'utilities' && <Utilities />}
        {page === 'help' && <Help />}
        {page === 'civil' && <Civil host={host} navigate={navigate} />}
        {page === 'open' && (
          <div className={styles.arial}>
            <h1 className='mb-2 text-[20px] font-bold text-[#0000cc]'>Open a Civil Case</h1>
            <ClaimForm
              skin={ECF}
              onFiled={(made, sued) =>
                sued && made.host === host
                  ? navigate(`/case/${made.id}`)
                  : visit(
                      made.host && sued
                        ? `https://${made.host}/case/${made.id}`
                        : 'https://mail.google.com/mail/u/0/#sent'
                    )
              }
            />
          </div>
        )}
      </main>
    </div>
  );
}

function CasePage({
  file,
  view,
  run,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { file: LegalCase; view?: string; run: boolean }): React.JSX.Element {
  const to = (page: string): void => navigate(`/case/${file.id}${page && `/${page}`}`);
  if (view === 'docket') return <DocketReport file={file} run={run} navigate={navigate} />;
  return (
    <>
      <CaseHead file={file} />
      {!view && <CaseMenu file={file} to={to} />}
      {view === 'deadlines' && <Deadlines file={file} navigate={navigate} />}
      {view === 'history' && <History file={file} navigate={navigate} />}
      {(view === 'parties' || view === 'attorneys') && (
        <Parties file={file} attorneys={view === 'attorneys'} />
      )}
      {view === 'summary' && <Summary file={file} />}
      {view === 'file' && (
        <div className={cn(styles.arial, 'mt-4')}>
          <h2 className='mb-2 text-[18px] font-bold text-[#0000cc]'>File a document</h2>
          <FilingForm file={file} skin={ECF} onFiled={() => navigate(`/case/${file.id}/docket?run=1`)} />
        </div>
      )}
    </>
  );
}

function Welcome({ name, navigate }: Pick<SurfaceProps, 'navigate'> & { name: string }): React.JSX.Element {
  return (
    <div
      className={cn(
        styles.times,
        styles.plain,
        'light h-full overflow-y-auto bg-white p-6 text-center text-black'
      )}
    >
      <h1 className='text-[24px] font-bold'>Welcome to the U.S. District Court for the {name}</h1>
      <p className='mt-1'>
        <SimMark provenance='simulated' verbose />
      </p>
      <p className='mt-6 text-[18px]'>
        <button className='link' onClick={() => navigate('/cgi-bin/iquery.pl')}>
          {name} - Document Filing System
        </button>
      </p>
      <p className='mx-auto mt-8 max-w-xl text-left text-[15px]'>
        CM/ECF is the case management and electronic filing system of the federal courts. A PACER account is
        needed to look up cases and to file. Decisions of this court are free of charge.
      </p>
      <p className='mt-6 text-[15px]'>
        <button className='link' onClick={() => visit('https://pacer.uscourts.gov/')}>
          PACER information
        </button>
      </p>
    </div>
  );
}

const box = 'grid items-center gap-x-3 gap-y-2 text-[13.3px] @2xl:grid-cols-[150px_220px_1fr]';

function Query({ host, navigate }: Pick<SurfaceProps, 'navigate'> & { host: string }): React.JSX.Element {
  const [number, setNumber] = useState('');
  const [last, setLast] = useState('');
  const [first, setFirst] = useState('');
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState(true);
  const [found, setFound] = useState<LegalCase[]>();
  if (found)
    return (
      <div className='p-4'>
        {found.length ? (
          <>
            <h1 className='mb-3 text-center text-[20px] font-bold'>Select A Case</h1>
            <p className='mb-3 text-center'>
              There {found.length === 1 ? 'was 1 matching case' : `were ${found.length} matching cases`}.
            </p>
            <table className='mx-auto'>
              <tbody>
                {found.map((file) => (
                  <tr key={file.id}>
                    <td className='pr-4 align-top'>
                      <button className='link' onClick={() => navigate(`/case/${file.id}`)}>
                        {file.docket.split(' ').pop()}
                      </button>
                    </td>
                    <td>{file.title}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : (
          <p className='text-center'>
            <b>No matching cases.</b> The search found nothing in this court.
          </p>
        )}
        <p className='mt-6 text-center'>
          <button className={styles.system} onClick={() => setFound(undefined)}>
            Back
          </button>
        </p>
      </div>
    );
  return (
    <form
      className={cn(styles.arial, '-mx-2 -mt-2 bg-[#fffff0] pt-1 pb-4')}
      onSubmit={(event) => {
        event.preventDefault();
        const list = findCases({ number, name: `${last} ${first}`, host }).filter(({ stage }) =>
          stage === 'closed' ? closed : open
        );
        countPages(`Search ${host} ${number}${last}${first}`, 1);
        if (list.length === 1 && number) navigate(`/case/${list[0].id}`);
        else setFound(list);
      }}
    >
      <h1 className='px-1 text-[25px] font-bold text-[#0000cc]'>Query</h1>
      <p className='mt-4 bg-[#ccc] px-2 py-0.5 text-[14px] font-bold'>Search Clues</p>
      <div className={cn(box, 'border-x-[7px] border-b-[5px] border-[#ccc] bg-[#ffffcc] px-1 py-2')}>
        <label htmlFor='q-number'>Case Number</label>
        <input
          id='q-number'
          className={styles.field}
          value={number}
          onChange={({ target }) => setNumber(target.value)}
        />
        <span className='text-[12px]'>(Example: 3:26-cv-01686)</span>
        <label htmlFor='q-last'>Last / Business Name</label>
        <input
          id='q-last'
          className={styles.field}
          value={last}
          onChange={({ target }) => setLast(target.value)}
        />
        <span>(Examples: Desoto, Des*t)</span>
        <label htmlFor='q-first'>First Name</label>
        <input
          id='q-first'
          className={cn(styles.field, 'w-32')}
          value={first}
          onChange={({ target }) => setFirst(target.value)}
        />
        <span className='flex gap-3'>
          <label className='flex items-center gap-1'>
            <input type='checkbox' checked={open} onChange={({ target }) => setOpen(target.checked)} /> Open
            cases
          </label>
          <label className='flex items-center gap-1'>
            <input type='checkbox' checked={closed} onChange={({ target }) => setClosed(target.checked)} />{' '}
            Closed cases
          </label>
        </span>
      </div>
      <div className='mt-2 flex gap-3 px-2'>
        <button className={styles.system} disabled={!number.trim() && !last.trim() && !first.trim()}>
          Run Query
        </button>
        <button
          type='button'
          className={styles.system}
          onClick={() => {
            setNumber('');
            setLast('');
            setFirst('');
          }}
        >
          Clear
        </button>
      </div>
    </form>
  );
}

/** Cases of this court the player is in: what a filer sees behind "Civil" and "Docket Sheet". */
const useMine = (host: string): LegalCase[] =>
  Object.values(law.use((s) => s.cases)).filter((file) => file.host === host && file.filedAt);

function CaseLinks({
  host,
  page,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { host: string; page: string }): React.JSX.Element {
  const mine = useMine(host);
  return mine.length ? (
    <ul className='mt-1 space-y-1 pl-6'>
      {mine.map((file) => (
        <li key={file.id}>
          <button className='link' onClick={() => navigate(`/case/${file.id}/${page}`)}>
            {file.docket.split(' ').pop()}
          </button>{' '}
          {file.title}
        </li>
      ))}
    </ul>
  ) : (
    <p className='mt-1 pl-6'>You are not a party to a case in this court.</p>
  );
}

const Reports = ({
  host,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { host: string }): React.JSX.Element => (
  <>
    <h1 className='font-bold'>Reports</h1>
    <h2 className='mt-6 pl-3 font-bold'>Docket Sheet</h2>
    <CaseLinks host={host} page='docket' navigate={navigate} />
    <h2 className='mt-4 pl-3 font-bold'>Calendar Events</h2>
    <CaseLinks host={host} page='deadlines' navigate={navigate} />
    <h2 className='mt-4 pl-3 font-bold'>Docket Activity</h2>
    <CaseLinks host={host} page='history' navigate={navigate} />
  </>
);

const Civil = ({ host, navigate }: Pick<SurfaceProps, 'navigate'> & { host: string }): React.JSX.Element => (
  <>
    <h1 className='font-bold'>Civil Events</h1>
    <h2 className='mt-6 pl-3 font-bold'>Initial Pleadings and Service</h2>
    <p className='pl-6'>
      <button className='link' onClick={() => navigate('/open')}>
        Open a Civil Case
      </button>
    </p>
    <h2 className='mt-4 pl-3 font-bold'>File a document in a pending case</h2>
    <CaseLinks host={host} page='file' navigate={navigate} />
  </>
);

const Utilities = (): React.JSX.Element => (
  <>
    <h1 className='font-bold'>Utilities</h1>
    <h2 className='mt-6 pl-3 font-bold'>Your Account</h2>
    <ul className='space-y-0.5 pl-6'>
      <li>
        <button className='link' onClick={() => visit('https://pacer.uscourts.gov/my-account-billing')}>
          Review Billing History
        </button>
      </li>
      <li>
        <button className='link' onClick={() => signOut('pacer')}>
          Change Your PACER Login
        </button>
      </li>
      <li>
        <button
          className='link'
          onClick={() => visit('https://pacer.uscourts.gov/file-case/court-cmecf-lookup')}
        >
          Links to Other Courts
        </button>
      </li>
      <li>
        <button className='link' onClick={() => visit('https://pcl.uscourts.gov/')}>
          PACER Case Locator (National Index)
        </button>
      </li>
    </ul>
  </>
);

const Help = (): React.JSX.Element => (
  <>
    <h1 className='font-bold'>Help</h1>
    <ul className='mt-4 list-disc space-y-2 pl-8'>
      <li>Query finds cases by number or by the name of a party. An asterisk stands for any letters.</li>
      <li>Docket Report lists everything that was filed. Click a document number to read the document.</li>
      <li>Deadlines/Hearings shows what is due and when the court meets.</li>
      <li>To file, choose Civil, then the case. Everything you file is public.</li>
    </ul>
  </>
);
