import { useState } from 'react';
import { useNow } from '@/kernel/clock';
import { useAccount } from '@/world/accounts';
import { usd } from '@/world/money';
import { countPages, feesAt, NEW_FEES } from '../../engine/pacer';
import { findCases } from '../../engine/search';
import { law } from '../../engine/state';
import { routeOf, usDate, visit } from '../route';
import PacerLogin from './login';
import { blueButton, PacerFrame, pacerField } from './frame';
import type { SurfaceProps } from '@/contracts/module';
import type { LegalCase } from '@/contracts/law';
import type { ReactNode } from 'react';

const SEARCH = '/pcl/pages/search/findCase.jsf';

const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }): React.JSX.Element => (
  <button className='text-left text-[#005ea2] underline' onClick={onClick}>
    {children}
  </button>
);
const Heading = ({ children }: { children: string }): React.JSX.Element => (
  <h2 className='pt-3 text-[20px] font-bold text-[#005ea2]'>{children}</h2>
);

export default function Locator(props: SurfaceProps): React.JSX.Element {
  const { parts } = routeOf(props.path);
  const account = useAccount('pacer');
  if (!parts.length) return <About navigate={props.navigate} />;
  if (!account)
    return (
      <PacerLogin
        {...props}
        path={`/csologin/login.jsf?appurl=${encodeURIComponent(`https://pcl.uscourts.gov${SEARCH}`)}`}
      />
    );
  return <Finder />;
}

function About({ navigate }: Pick<SurfaceProps, 'navigate'>): React.JSX.Element {
  const { page, cap, waived } = feesAt(useNow(60_000));
  const later = feesAt(NEW_FEES);
  return (
    <PacerFrame title='PACER Case Locator' badge='text-[#8b1d22]'>
      <div className='mx-auto flex max-w-[1187px] flex-col gap-8 px-4 pt-5 @7xl:px-0 leading-[18px] @3xl:flex-row-reverse @3xl:justify-between'>
        <aside className='@3xl:w-[394px]'>
          <div className='text-right'>
            <button className={blueButton} onClick={() => navigate(SEARCH)}>
              Log in to PACER Case Locator
            </button>
          </div>
          <div className='mt-4 space-y-4 border border-[#ddd] bg-white p-4 pt-2 text-[13.5px]'>
            <h2 className='text-[20px] leading-6 font-bold text-[#005ea2]'>
              Need help with the PACER Case Locator?
            </h2>
            <p>
              <Link onClick={() => visit('https://pacer.uscourts.gov/help/faqs')}>
                Frequently Asked Questions
              </Link>{' '}
              about finding a case in PACER
            </p>
            <p>
              Go to the{' '}
              <Link onClick={() => visit('https://pacer.uscourts.gov/')}>PACER informational website</Link>{' '}
              for additional information about PACER and CM/ECF
            </p>
          </div>
        </aside>
        <div className='space-y-3 @3xl:w-[692px]'>
          <p>
            The PACER Case Locator (PCL) is a national index for district, bankruptcy, and appellate courts.
            The PCL serves as a search tool for PACER. You may conduct nationwide searches to determine
            whether or not a party is involved in federal litigation. Each night, subsets of data are
            collected from the courts and transferred to the PCL.
          </p>
          <Heading>PACER Pricing</Heading>
          <p>
            It costs {usd(page)} per page to access case information; with the cost for a single document
            capped at {usd(cap)}. These fees are waived when users spend {usd(waived)} or less for the
            quarter.{' '}
            <Link onClick={() => visit('https://pacer.uscourts.gov/pricing')}>
              Learn how these fees work and tips for limiting fees.
            </Link>
          </p>
          {later.page > page && (
            <p>
              Beginning {usDate(NEW_FEES)}, the per-page fee will be {usd(later.page)}, the cap for a single
              document will be {usd(later.cap)}, and the quarterly fee waiver threshold will be{' '}
              {usd(later.waived)}.
            </p>
          )}
          <Heading>Register to use PACER</Heading>
          <p>
            You must first register for a free PACER account before searching for federal court records
            online.{' '}
            <Link onClick={() => visit('https://pacer.login.uscourts.gov/register')}>
              Register for an account.
            </Link>
          </p>
          <Heading>Search by Specific Court</Heading>
          <p>
            For real-time case filings, search by the court where the case is filed. Use the{' '}
            <Link onClick={() => visit('https://pacer.uscourts.gov/file-case/court-cmecf-lookup')}>
              Court CM/ECF Lookup
            </Link>{' '}
            to find the court&apos;s specific link or{' '}
            <Link onClick={() => visit('https://pacer.login.uscourts.gov/csologin/login.jsf')}>
              log into PACER
            </Link>{' '}
            and select the court name.
          </p>
        </div>
      </div>
    </PacerFrame>
  );
}

function Finder(): React.JSX.Element {
  law.use((s) => s.cases);
  const [number, setNumber] = useState('');
  const [name, setName] = useState('');
  const [found, setFound] = useState<LegalCase[] | null>(null);
  const [asked, setAsked] = useState('');
  const run = (): void => {
    const list = findCases({ number, name, system: 'ecf' });
    countPages(`PCL search ${number}${name}`, 1);
    setFound(list);
    setAsked([number && `Case Number: ${number}`, name && `Party Name: ${name}`].filter(Boolean).join('; '));
  };
  return (
    <PacerFrame title='PACER Case Locator' badge='text-[#8b1d22]'>
      <div className='mx-auto max-w-[1186px] px-4 pt-5'>
        <form
          className='border border-[#ddd] bg-white p-4'
          onSubmit={(event) => {
            event.preventDefault();
            run();
          }}
        >
          <h2 className='mb-4 text-[20px] font-bold text-[#005ea2]'>Search for Cases or Parties</h2>
          <div className='grid gap-4 @2xl:grid-cols-2'>
            <label className='block font-bold text-[#333]'>
              Case Number
              <input
                className={pacerField}
                value={number}
                onChange={({ target }) => setNumber(target.value)}
              />
            </label>
            <label className='block font-bold text-[#333]'>
              Last Name or Entity Name
              <input className={pacerField} value={name} onChange={({ target }) => setName(target.value)} />
            </label>
          </div>
          <div className='mt-4 flex gap-4'>
            <button className={blueButton} disabled={!number.trim() && !name.trim()}>
              Search
            </button>
            <button
              type='button'
              className={blueButton}
              onClick={() => {
                setNumber('');
                setName('');
                setFound(null);
              }}
            >
              Clear
            </button>
          </div>
        </form>
        {found && (
          <section className='mt-6'>
            <p className='mb-2'>
              Search Criteria: {asked}. <b>Result Count: {found.length}</b>
            </p>
            {found.length > 0 ? (
              <div className='overflow-x-auto'>
                <table className='w-full min-w-[640px] border-collapse bg-white text-left text-[14px]'>
                  <thead className='bg-[#005ea2] text-white'>
                    <tr>
                      {['Case Title', 'Court', 'Case Number', 'Date Filed', 'Date Closed'].map((head) => (
                        <th key={head} className='border border-[#ddd] px-2 py-1.5'>
                          {head}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {found.map((file) => (
                      <tr key={file.id}>
                        <td className='border border-[#ddd] px-2 py-1.5'>
                          <Link onClick={() => visit(`https://${file.host}/case/${file.id}`)}>
                            {file.title}
                          </Link>
                        </td>
                        <td className='border border-[#ddd] px-2 py-1.5'>{file.court}</td>
                        <td className='border border-[#ddd] px-2 py-1.5'>{file.docket.split(' ').pop()}</td>
                        <td className='border border-[#ddd] px-2 py-1.5'>
                          {usDate(file.filedAt ?? file.openedAt)}
                        </td>
                        <td className='border border-[#ddd] px-2 py-1.5'>
                          {file.outcome ? usDate(file.outcome.at) : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>No records found. The national index holds the cases of this simulated world.</p>
            )}
          </section>
        )}
      </div>
    </PacerFrame>
  );
}
