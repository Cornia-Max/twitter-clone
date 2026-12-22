import { useEffect, useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, useNow } from '@/kernel/clock';
import { currentAccount } from '@/world/accounts';
import { fullDate } from '@/ui/format';
import { usd } from '@/world/money';
import { paperOf } from '../../engine/paper/forms';
import { docketLine } from '../../engine/post';
import { countPages, feesAt } from '../../engine/pacer';
import { law } from '../../engine/state';
import { homeAddress } from '../../engine/address';
import { courtTime, usDate } from '../route';
import { CaseDocument } from '../document-viewer';
import styles from '../law.module.css';
import { CaseActions } from '../case-actions';
import { openPapers } from '../forms';
import { ECF } from './parts';
import type { SurfaceProps } from '@/contracts/module';
import type { CaseEntry, CaseParty, LegalCase } from '@/contracts/law';
import type { ReactNode } from 'react';

type Navigate = Pick<SurfaceProps, 'navigate'>;

export const caseNumber = (file: LegalCase): string =>
  `${file.docket.split(' ').pop()}${file.judge ? `-${file.judge.initials}` : ''}`;

const filed = (file: LegalCase): CaseEntry[] => file.entries.filter(({ number }) => number);

export const CaseHead = ({ file }: { file: LegalCase }): React.JSX.Element => (
  <header className='py-2 text-center text-[16px] leading-6'>
    <p>
      <b>{caseNumber(file)}</b> {file.title}
    </p>
    {file.judge && <p>{file.judge.name}, presiding</p>}
    {file.filedAt && (
      <p>
        <b>Date filed:</b> {usDate(file.filedAt)}
      </p>
    )}
    {file.outcome && (
      <p>
        <b>Date terminated:</b> {usDate(file.outcome.at)}
      </p>
    )}
    <p>
      <b>Date of last filing:</b> {usDate(filed(file).at(-1)?.at ?? file.openedAt)}
    </p>
  </header>
);

export function CaseMenu({ file, to }: { file: LegalCase; to: (page: string) => void }): React.JSX.Element {
  const links: [string, string][] = [
    ['Attorney', 'attorneys'],
    ['Case Summary', 'summary'],
    ['Deadlines/Hearings...', 'deadlines'],
    ['Docket Report ...', 'docket'],
    ['History/Documents...', 'history'],
    ['Party', 'parties']
  ];
  return (
    <>
      <p className='mt-4 pl-4 font-bold'>Query</p>
      <ul className='mt-3 space-y-1 pl-12'>
        {links.map(([name, page]) => (
          <li key={page}>
            <button className='link' onClick={() => to(page)}>
              {name}
            </button>
          </li>
        ))}
        {openPapers(file).length > 0 && (
          <li>
            <button className='link' onClick={() => to('file')}>
              File a Document ...
            </button>
          </li>
        )}
      </ul>
      <div className={cn(styles.arial, 'mt-6')}>
        <CaseActions file={file} skin={ECF} />
      </div>
    </>
  );
}

const cell = 'border border-[#999] px-2 py-1 align-top';
const headCell = `${cell} text-center font-bold`;

export function Deadlines({ file, navigate }: Navigate & { file: LegalCase }): React.JSX.Element {
  const rows = [
    ...file.deadlines
      .filter(({ kind }) => kind !== 'demand')
      .map((d) => ({
        id: d.id,
        number: file.entries.find(({ id }) => id === d.entryId)?.number,
        what: `${d.what} (${file[d.side].name})`,
        set: d.setAt,
        due: d.dueAt,
        met: d.metAt,
        ended: d.missedAt
      })),
    ...(file.hearingAt
      ? [
          {
            id: 'hearing',
            number: undefined,
            what: file.track === 'urgent' ? 'Motion Hearing' : 'Hearing',
            set: file.filedAt ?? file.openedAt,
            due: file.hearingAt,
            met: undefined,
            ended: undefined
          }
        ]
      : [])
  ].sort((a, b) => a.due - b.due);
  return (
    <div className='overflow-x-auto'>
      <h1 className='my-3 text-center text-[20px] font-bold'>Deadlines/Hearings</h1>
      <table className='mx-auto text-[15px]'>
        <thead>
          <tr>
            {['Doc. No.', 'Deadline/Hearing', 'Event Filed', 'Due/Set', 'Satisfied', 'Terminated'].map(
              (name) => (
                <th key={name} className={headCell}>
                  {name}
                </th>
              )
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td className={cell}>
                {row.number && (
                  <button className='link' onClick={() => navigate(`/doc1/${file.id}/${row.number}`)}>
                    {row.number}
                  </button>
                )}
              </td>
              <td className={cell}>{row.what}</td>
              <td className={cell}>{usDate(row.set)}</td>
              <td className={cell}>{usDate(row.due)}</td>
              <td className={cell}>{row.met ? usDate(row.met) : ''}</td>
              <td className={cell}>{row.ended ? usDate(row.ended) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className='mt-3 text-center'>There are no pending deadlines or hearings.</p>}
    </div>
  );
}

const DocketTable = ({
  file,
  entries,
  navigate
}: Navigate & { file: LegalCase; entries: CaseEntry[] }): React.JSX.Element => (
  <div className='overflow-x-auto'>
    <table className='w-full text-[15px]'>
      <thead>
        <tr>
          <th className={cn(headCell, 'w-24')}>Date Filed</th>
          <th className={cn(headCell, 'w-10')}>#</th>
          <th className={headCell}>Docket Text</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id}>
            <td className={cell}>{usDate(entry.at)}</td>
            <td className={cn(cell, 'text-center')}>
              <button className='link' onClick={() => navigate(`/doc1/${file.id}/${entry.number}`)}>
                {entry.number}
              </button>
            </td>
            <td className={cell}>{docketLine(file, entry)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const PartyBlock = ({ file, party }: { file: LegalCase; party: CaseParty }): React.JSX.Element => {
  const firm = Object.values(law.get().firms).find(({ name }) => name === party.counsel?.firm);
  const address = party.counsel
    ? [firm?.address, firm?.city]
    : party === file[file.playerIs]
      ? homeAddress()
      : [];
  return (
    <div className='grid gap-2 pb-4 @2xl:grid-cols-[1fr_110px_1fr]'>
      <b>{party.name}</b>
      <span className='@2xl:text-right'>represented by</span>
      <div className='pl-4 @2xl:pl-0'>
        <b>{party.counsel?.lawyer ?? party.name}</b>
        {[party.counsel?.firm, ...address].filter(Boolean).map((line) => (
          <p key={line}>{line}</p>
        ))}
        <p>{party.counsel ? <i>ATTORNEY TO BE NOTICED</i> : 'PRO SE'}</p>
      </div>
    </div>
  );
};

const Side = ({ children }: { children: string }): React.JSX.Element => (
  <p className='pb-1 font-bold underline'>{children}</p>
);

const NATURE: Record<LegalCase['kind'], string> = {
  civil: '190 Contract: Other',
  small_claims: '190 Contract: Other',
  class_action: '890 Other Statutory Actions',
  employment: '710 Labor: Fair Standards',
  ip: '820 Copyright',
  regulatory: '890 Other Statutory Actions',
  criminal: '890 Other Statutory Actions'
};

/** What the page cost, as every report of the system ends. */
export function Receipt({
  what,
  search,
  pages
}: {
  what: string;
  search: string;
  pages: number;
}): React.JSX.Element {
  const [at] = useState(() => clock.now());
  const { page, cap } = feesAt(at);
  useEffect(() => countPages(`${what} ${search}`, pages), [what, search, pages]);
  const rows = [
    ['PACER Login:', currentAccount('pacer')?.username ?? '', 'Client Code:', ''],
    ['Description:', what, 'Search Criteria:', search],
    ['Billable Pages:', String(pages), 'Cost:', (Math.min(cap, pages * page) / 100).toFixed(2)]
  ];
  return (
    <table className='mx-auto mt-8 bg-[#eef] text-[14px]'>
      <tbody>
        <tr>
          <th colSpan={4} className={cn(cell, 'text-center')}>
            PACER Service Center
          </th>
        </tr>
        <tr>
          <th colSpan={4} className={cn(cell, 'text-center')}>
            Transaction Receipt
          </th>
        </tr>
        <tr>
          <td colSpan={4} className={cn(cell, 'text-center')}>
            {fullDate(at)}
          </td>
        </tr>
        {rows.map((row) => (
          <tr key={row[0]}>
            {row.map((value, i) => (
              <td key={i} className={cn(cell, i % 2 === 0 && 'font-bold')}>
                {value}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DocketReport({
  file,
  run,
  navigate
}: Navigate & { file: LegalCase; run: boolean }): React.JSX.Element {
  const [newest, setNewest] = useState(false);
  if (!run)
    return (
      <form
        className={cn(styles.arial, '-mx-2 -mt-2 bg-[#fffff0] pt-1 pb-4 text-[13.3px]')}
        onSubmit={(event) => {
          event.preventDefault();
          navigate(`/case/${file.id}/docket?run=${newest ? 'newest' : 1}`);
        }}
      >
        <h1 className='px-1 text-[25px] font-bold text-[#0000cc]'>Docket Sheet</h1>
        <div className='mt-3 grid gap-3 border-[6px] border-[#ccc] bg-[#ffffcc] p-3 @2xl:grid-cols-[150px_1fr]'>
          <span>Case number</span>
          <b>{caseNumber(file)}</b>
          <label htmlFor='dkt-sort'>Sort by</label>
          <select
            id='dkt-sort'
            className={cn(styles.field, 'w-48')}
            value={newest ? 'new' : 'old'}
            onChange={({ target }) => setNewest(target.value === 'new')}
          >
            <option value='old'>Oldest date first</option>
            <option value='new'>Most recent date first</option>
          </select>
        </div>
        <div className='mt-2 px-2'>
          <button className={styles.system}>Run Report</button>
        </div>
      </form>
    );
  const entries = filed(file);
  const pages = Math.max(1, Math.ceil(entries.length / 9) + 1);
  const [, district = ''] = file.court.split(', ');
  return (
    <div className='mx-auto max-w-[900px] pb-8'>
      <div className='py-3 text-center text-[18px] leading-6 font-bold'>
        <p>U.S. District Court</p>
        <p>{district}</p>
        <p>CIVIL DOCKET FOR CASE #: {caseNumber(file)}</p>
      </div>
      <div className='grid gap-x-8 pb-4 text-[15px] @2xl:grid-cols-2'>
        <div>
          <p>{file.title}</p>
          {file.judge && <p>Assigned to: Judge {file.judge.name}</p>}
          <p>Demand: {file.demandCents ? usd(file.demandCents) : 'none stated'}</p>
          <p>Cause: {file.cause}</p>
        </div>
        <div>
          <p>Date Filed: {usDate(file.filedAt ?? file.openedAt)}</p>
          {file.outcome && <p>Date Terminated: {usDate(file.outcome.at)}</p>}
          <p>Jury Demand: None</p>
          <p>Nature of Suit: {NATURE[file.kind]}</p>
          <p>Jurisdiction: {file.kind === 'civil' ? 'Diversity' : 'Federal Question'}</p>
        </div>
      </div>
      <div className='text-[15px]'>
        <Side>Plaintiff</Side>
        <PartyBlock file={file} party={file.plaintiff} />
        <p className='pb-3'>V.</p>
        <Side>Defendant</Side>
        <PartyBlock file={file} party={file.defendant} />
      </div>
      <DocketTable file={file} entries={newest ? [...entries].reverse() : entries} navigate={navigate} />
      <Receipt what='Docket Report' search={file.docket.split(' ').pop() ?? ''} pages={pages} />
    </div>
  );
}

export const History = ({ file, navigate }: Navigate & { file: LegalCase }): React.JSX.Element => (
  <div className='mx-auto max-w-[900px] pb-8'>
    <h1 className='my-3 text-center text-[20px] font-bold'>History/Documents</h1>
    <DocketTable file={file} entries={[...filed(file)].reverse()} navigate={navigate} />
    <Receipt
      what='History/Documents'
      search={file.docket.split(' ').pop() ?? ''}
      pages={Math.ceil(filed(file).length / 9) || 1}
    />
  </div>
);

export const Parties = ({ file, attorneys }: { file: LegalCase; attorneys: boolean }): React.JSX.Element => (
  <div className='mx-auto max-w-[760px] pt-4 text-[15px]'>
    {attorneys && !file.plaintiff.counsel && !file.defendant.counsel && (
      <p className='pb-4'>No attorney has appeared in this case.</p>
    )}
    <Side>Plaintiff</Side>
    <PartyBlock file={file} party={file.plaintiff} />
    <Side>Defendant</Side>
    <PartyBlock file={file} party={file.defendant} />
  </div>
);

export function Summary({ file }: { file: LegalCase }): React.JSX.Element {
  const rows: [string, ReactNode][] = [
    ['Office', file.court],
    ['Filed', usDate(file.filedAt ?? file.openedAt)],
    ['Terminated', file.outcome ? usDate(file.outcome.at) : ''],
    ['Cause', file.cause],
    ['Demand', file.demandCents ? usd(file.demandCents) : ''],
    ['Relief sought', file.relief ?? ''],
    ['Next hearing', file.hearingAt && file.stage !== 'closed' ? courtTime(file.hearingAt) : ''],
    [
      'Disposition',
      file.judgment
        ? `Judgment for ${file[file.judgment.winner].name}, ${usd(file.judgment.amountCents + file.judgment.costsCents)}${file.judgment.byDefault ? ' (by default)' : ''}`
        : (file.outcome?.result ?? '')
    ]
  ];
  return (
    <table className='mx-auto mt-4 text-[15px]'>
      <tbody>
        {rows
          .filter(([, value]) => value)
          .map(([name, value]) => (
            <tr key={name}>
              <td className='pr-6 align-top font-bold'>{name}:</td>
              <td>{value}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
}

/** One paper: the cost first, then the pages. The parties see it at once. */
export function DocumentPage({
  file,
  number,
  free,
  navigate
}: Navigate & { file: LegalCase; number: number; free?: boolean }): React.JSX.Element {
  const [accepted, setAccepted] = useState(!!free);
  const entry = file.entries.find((e) => e.number === number);
  const layout = useMemo(() => entry && paperOf(file, entry), [file, entry]);
  const { page, cap } = feesAt(useNow(60_000));
  if (!entry || !layout)
    return (
      <p className='p-4 font-bold'>You do not have permission to view this document, or it does not exist.</p>
    );
  const pages = layout.pages.length;
  if (!accepted)
    return (
      <div className='mx-auto max-w-xl p-4 text-center'>
        <CaseHead file={file} />
        <p className='mt-3'>
          To accept charges shown below, click on the &apos;View Document&apos; button, otherwise click the
          &apos;Back&apos; button on your browser.
        </p>
        <table className='mx-auto mt-4 bg-[#eef] text-[14px]'>
          <tbody>
            {[
              ['Description:', `${entry.title}`],
              ['Case Number:', caseNumber(file)],
              ['Document:', String(number)],
              ['Billable Pages:', String(pages)],
              ['Cost:', (Math.min(cap, pages * page) / 100).toFixed(2)]
            ].map(([name, value]) => (
              <tr key={name}>
                <td className={cn(cell, 'text-left font-bold')}>{name}</td>
                <td className={cn(cell, 'text-left')}>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          className={cn(styles.system, 'mt-4')}
          onClick={() => {
            countPages(`Image${number}-0 ${caseNumber(file)}`, pages);
            setAccepted(true);
          }}
        >
          View Document
        </button>
      </div>
    );
  return (
    <CaseDocument
      file={file}
      entry={entry}
      onBack={() => navigate(`/case/${file.id}`)}
      className={free ? 'light h-full overflow-y-auto' : '-mx-2 -my-2'}
    />
  );
}
