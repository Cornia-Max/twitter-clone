import { useState } from 'react';
import cn from 'clsx';
import { ChevronDown, FileText, Search, UserRound } from 'lucide-react';
import { useNow } from '@/kernel/clock';
import { Menu } from '@/ui/menu';
import { SimMark } from '@/ui/sim-mark';
import { accountsOf, createAccount, signIn, signOut, useAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { usd } from '@/world/money';
import { playerName } from '@/world/player';
import { courtAt } from '../../engine/courts';
import { docketLine } from '../../engine/post';
import { findCases } from '../../engine/search';
import { law } from '../../engine/state';
import { CaseActions } from '../case-actions';
import { CaseDocument } from '../document-viewer';
import { ClaimForm, FilingForm, openPapers } from '../forms';
import { courtTime, routeOf, usDate, visit } from '../route';
import styles from '../law.module.css';
import type { SurfaceProps } from '@/contracts/module';
import type { LegalCase } from '@/contracts/law';
import type { Skin } from '../forms';
import type { ReactNode } from 'react';

const SKIN: Skin = {
  form: 'space-y-4',
  row: 'space-y-1',
  label: 'block font-semibold text-[#555]',
  field:
    'h-[34px] w-full max-w-xl rounded border border-[#ccc] bg-white px-3 text-[14px] text-[#555] outline-none focus:border-[#66afe9] focus:shadow-[0_0_8px_rgba(102,175,233,.6)]',
  area: 'w-full rounded border border-[#ccc] bg-white px-3 py-2 text-[14px] text-[#555] outline-none focus:border-[#66afe9]',
  button:
    'rounded border border-[#35457c] bg-[#3f5190] px-3 py-1.5 text-[14px] text-white hover:bg-[#33427a] disabled:opacity-60',
  second:
    'rounded border border-[#ccc] bg-white px-3 py-1.5 text-[14px] text-[#333] hover:bg-[#e6e6e6] disabled:opacity-60',
  error: 'rounded border border-[#ebccd1] bg-[#f2dede] px-3 py-2 text-[#a94442]',
  note: 'text-[14px] text-[#777]'
};

const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }): React.JSX.Element => (
  <button className='text-left text-[#3f5190] underline decoration-1' onClick={onClick}>
    {children}
  </button>
);

/** A neutral seal: scales in a ring, no state's own coat of arms. */
const Seal = (): React.JSX.Element => (
  <svg viewBox='0 0 36 36' aria-hidden className='size-9 shrink-0'>
    <circle cx='18' cy='18' r='17.5' fill='#25364f' />
    <circle
      cx='18'
      cy='18'
      r='14.5'
      fill='none'
      stroke='#c9d6ea'
      strokeWidth='.8'
      strokeDasharray='1.4 1.2'
    />
    <circle cx='18' cy='18' r='12' fill='#3f78b8' />
    <path
      fill='none'
      stroke='#fff'
      strokeWidth='1.3'
      strokeLinejoin='round'
      d='M18 10v15m-4 0h8M10.5 13h15M10.5 13l-2.7 6h5.4zm15 0l-2.7 6h5.4z'
    />
  </svg>
);

export default function OdysseyPortal({ path, host, navigate }: SurfaceProps): React.JSX.Element {
  const { parts } = routeOf(path);
  const [page, id, action, entryId] = parts;
  const cases = law.use((s) => s.cases);
  const account = useAccount('tyler');
  const year = new Date(useNow(3_600_000)).getFullYear();
  const name = courtAt(host);
  const known = page === 'case' ? cases[id] : undefined;
  const file = known?.host === host && known.filedAt ? known : undefined;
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
    <div className='light flex h-full flex-col overflow-y-auto bg-[#f1f1f1] font-sans text-[16px] leading-[23px] text-[#777]'>
      <header className='flex min-h-[59px] shrink-0 items-center gap-2 border border-[#e7e7e7] bg-linear-to-b from-white to-[#f8f8f8] px-[15px]'>
        <button
          className='flex min-w-0 flex-1 items-center gap-[9px] text-left'
          onClick={() => navigate('/')}
        >
          <Seal />
          <span className='truncate text-[17px] font-semibold text-[#4472a8] @3xl:text-[23px]'>
            {name} Portal Home Page
          </span>
        </button>
        <SimMark provenance='simulated' />
        {account ? (
          <Menu
            items={[
              { label: account.email, disabled: true, onSelect: () => undefined },
              { label: 'Sign Out', onSelect: () => signOut('tyler') }
            ]}
            trigger={
              <button className='flex items-center gap-1.5 text-[#3f5190] @3xl:text-[17px]'>
                <UserRound className='size-4 fill-current' />
                <ChevronDown className='size-3.5' />
              </button>
            }
          />
        ) : (
          <button
            className='flex shrink-0 items-center gap-1.5 text-[#3f5190] @3xl:text-[17px]'
            onClick={() => navigate('/signin')}
          >
            <span className='hidden @lg:inline'>Register /</span> Sign In{' '}
            <UserRound className='size-4 fill-current' />
          </button>
        )}
      </header>
      <div className='h-[30px] shrink-0 bg-[#3f5190]' />
      <main className='mx-auto w-full max-w-[1170px] flex-1 px-0 py-0 @3xl:px-4 @3xl:py-[29px] @7xl:px-0'>
        <div className='min-h-full rounded-[3px] bg-white px-4 py-6 shadow-[0_0_4px_rgba(0,0,0,.25)] @3xl:px-[50px] @3xl:py-[35px]'>
          {!page && <Home name={name} navigate={navigate} signedIn={!!account} />}
          {page === 'signin' && <SignIn onDone={() => navigate('/')} />}
          {page === 'search' && <SmartSearch host={host} navigate={navigate} />}
          {page === 'new' &&
            (account ? (
              <>
                <Title>File a New Case</Title>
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
            ) : (
              <SignIn onDone={() => navigate('/new', { replace: true })} />
            ))}
          {page === 'case' &&
            (!file ? (
              <p>No case matches this address in this court.</p>
            ) : action === 'file' ? (
              account ? (
                <>
                  <Title>{`File into case ${file.docket}`}</Title>
                  <p className='mb-4'>{file.title}</p>
                  <FilingForm file={file} skin={SKIN} onFiled={() => navigate(`/case/${file.id}`)} />
                </>
              ) : (
                <SignIn onDone={() => navigate(`/case/${file.id}/file`, { replace: true })} />
              )
            ) : (
              <CaseDetail file={file} navigate={navigate} />
            ))}
        </div>
      </main>
      <footer className='shrink-0 px-4 pb-4 text-center text-[13px]'>
        © {year} Tyler Technologies, Inc. | All rights reserved. | Simulated portal, no real court records
      </footer>
    </div>
  );
}

const Title = ({ children }: { children: string }): React.JSX.Element => (
  <h1 className='mb-3 text-[22px] leading-8 font-medium @3xl:text-[27px]'>{children}</h1>
);

function Home({
  name,
  signedIn,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { name: string; signedIn: boolean }): React.JSX.Element {
  const tiles = [
    {
      title: 'Smart Search',
      text: 'Search for court records by case number or name.',
      icon: Search,
      to: '/search'
    },
    {
      title: 'File a New Case',
      text: 'Start a civil or small claims case and pay the filing fee.',
      icon: FileText,
      to: '/new'
    }
  ];
  return (
    <>
      <Title>{`Welcome to ${name}'s Portal`}</Title>
      <div className='grid gap-4 py-3 @2xl:grid-cols-2'>
        {tiles.map(({ title, text, icon: Icon, to }) => (
          <button
            key={title}
            className='flex items-center gap-4 rounded border border-[#ddd] bg-[#fafafa] p-5 text-left hover:border-[#3f5190]'
            onClick={() => navigate(to)}
          >
            <Icon className='size-9 shrink-0 text-[#3f5190]' strokeWidth={1.8} />
            <span>
              <span className='block text-[18px] font-semibold text-[#3f5190]'>{title}</span>
              {text}
            </span>
          </button>
        ))}
      </div>
      <div className='space-y-2.5'>
        <p>
          On the Smart Search page, enter your case number (with or without hyphens), or party name (Last,
          First, Middle) in the field provided and click the Submit button. Your search results will appear on
          the next screen. Click on your case number to continue. Up to the first 200 results will display.
        </p>
        <p>Examples:</p>
        <p>o Case number:</p>
        <p>- 2026-CV-000001, 2026CV000001</p>
        <p>- 2026-SC-005243, 2026SC005243</p>
        <p>o Party name:</p>
        <p>- Smith, John</p>
        <p>- Smith, Jon* to capture both Jon, Jonathan, etc.</p>
        {!signedIn && (
          <p>
            You can search without an account. To file documents,{' '}
            <Link onClick={() => navigate('/signin')}>register or sign in</Link>.
          </p>
        )}
        <p>
          For questions about case information or court dates, please contact the clerk&apos;s office handling
          your case.
        </p>
      </div>
    </>
  );
}

function SignIn({ onDone }: { onDone: () => void }): React.JSX.Element {
  const known = accountsOf('tyler').length > 0;
  const [register, setRegister] = useState(!known);
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      className='mx-auto max-w-sm space-y-4'
      onSubmit={async (event) => {
        event.preventDefault();
        if (register) {
          if (password.length < 8) return setError('Your password must have at least 8 characters.');
          if (accountsOf('tyler').some((a) => a.email?.toLowerCase() === email.trim().toLowerCase()))
            return setError('There is already an account with this email address. Sign in instead.');
          await createAccount({ service: 'tyler', displayName: playerName(), email: email.trim(), password });
          return onDone();
        }
        const result = await signIn('tyler', email, password);
        if (result.ok) onDone();
        else setError('The email address or password is not correct.');
      }}
    >
      <Title>{register ? 'Register' : 'Sign In'}</Title>
      <label className={SKIN.label}>
        Email
        <input
          type='email'
          className={SKIN.field}
          value={email}
          onChange={({ target }) => setEmail(target.value)}
        />
      </label>
      <label className={SKIN.label}>
        Password
        <input
          type='password'
          autoComplete='off'
          className={SKIN.field}
          value={password}
          onChange={({ target }) => setPassword(target.value)}
        />
      </label>
      <p className='text-[13px]'>Simulated sign-in. Don&apos;t use a real password.</p>
      {error && (
        <p role='alert' className={SKIN.error}>
          {error}
        </p>
      )}
      <button className={cn(SKIN.button, 'w-full')} disabled={!email.trim() || !password}>
        {register ? 'Register' : 'Sign In'}
      </button>
      <p>
        <button
          type='button'
          className='text-[#3f5190] underline'
          onClick={() => {
            setRegister(!register);
            setError('');
          }}
        >
          {register ? 'I already have an account' : 'Register for an account'}
        </button>
      </p>
    </form>
  );
}

function SmartSearch({ host, navigate }: Pick<SurfaceProps, 'host' | 'navigate'>): React.JSX.Element {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<LegalCase[]>();
  return (
    <>
      <Title>Smart Search</Title>
      <form
        className='max-w-2xl'
        onSubmit={(event) => {
          event.preventDefault();
          const byNumber = /\d/.test(words) ? findCases({ number: words, host }) : [];
          setFound(byNumber.length ? byNumber : findCases({ name: words, host }));
        }}
      >
        <label className={SKIN.label} htmlFor='smart'>
          * Enter a Record Number or Name in Last, First Middle Suffix Format
        </label>
        <div className='mt-1 flex gap-2'>
          <input
            id='smart'
            className={SKIN.field}
            value={words}
            onChange={({ target }) => setWords(target.value)}
          />
          <button className={SKIN.button} disabled={!words.trim()}>
            Submit
          </button>
        </div>
      </form>
      {found && (
        <section className='mt-6'>
          <h2 className='border-b border-[#ddd] pb-1 text-[18px] font-semibold text-[#3f5190]'>
            Search Results
          </h2>
          {found.length ? (
            <div className='overflow-x-auto'>
              <table className='mt-2 w-full min-w-[560px] text-left text-[14px]'>
                <thead>
                  <tr className='border-b-2 border-[#ddd] text-[#555]'>
                    {['Case Number', 'Style / Defendant', 'File Date', 'Type', 'Status'].map((head) => (
                      <th key={head} className='px-2 py-2'>
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {found.map((file) => (
                    <tr key={file.id} className='border-b border-[#eee]'>
                      <td className='px-2 py-2'>
                        <Link onClick={() => navigate(`/case/${file.id}`)}>{file.docket}</Link>
                      </td>
                      <td className='px-2 py-2'>{file.title}</td>
                      <td className='px-2 py-2'>{usDate(file.filedAt ?? file.openedAt)}</td>
                      <td className='px-2 py-2'>{typeOf(file)}</td>
                      <td className='px-2 py-2'>{statusOf(file)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className='mt-3'>No cases match your search.</p>
          )}
        </section>
      )}
    </>
  );
}

const typeOf = (file: LegalCase): string =>
  file.kind === 'criminal'
    ? 'Criminal - Misdemeanor'
    : file.track === 'small'
      ? 'Small Claims'
      : file.kind === 'employment'
        ? 'Employment'
        : 'Civil - Contract/Other';
const statusOf = (file: LegalCase): string =>
  file.stage === 'closed' ? 'Closed' : file.judgment ? 'Judgment Entered' : 'Open';

const Section = ({ title, children }: { title: string; children: ReactNode }): React.JSX.Element => (
  <section className='mb-5 rounded border border-[#ddd]'>
    <h2 className='rounded-t border-b border-[#ddd] bg-[#f5f5f5] px-4 py-2 text-[17px] font-semibold text-[#3f5190]'>
      {title}
    </h2>
    <div className='px-4 py-3 text-[14.5px] text-[#555]'>{children}</div>
  </section>
);

function CaseDetail({
  file,
  navigate
}: Pick<SurfaceProps, 'navigate'> & { file: LegalCase }): React.JSX.Element {
  const { judgment } = file;
  return (
    <>
      <div className='mb-4 flex flex-wrap items-start justify-between gap-3'>
        <Title>{`Case Information: ${file.docket}`}</Title>
        {openPapers(file).length > 0 && (
          <button className={SKIN.button} onClick={() => navigate(`/case/${file.id}/file`)}>
            File into this Case
          </button>
        )}
      </div>
      <Section title='Case Summary'>
        <p className='text-[17px] text-[#333]'>{file.title}</p>
        <dl className='mt-2 grid gap-x-8 gap-y-1.5 @2xl:grid-cols-2'>
          {[
            ['Case Number', file.docket],
            ['Court', file.court],
            ['File Date', usDate(file.filedAt ?? file.openedAt)],
            ['Case Type', typeOf(file)],
            ['Case Status', statusOf(file)],
            ['Judicial Officer', file.judge?.name ?? 'Not assigned']
          ].map(([name, value]) => (
            <div key={name}>
              <dt className='text-[13px] text-[#888]'>{name}</dt>
              <dd className='text-[#333]'>{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      <CaseActionsBox file={file} />
      <Section title='Party'>
        <div className='grid gap-4 @2xl:grid-cols-2'>
          {(['plaintiff', 'defendant'] as const).map((side) => (
            <div key={side}>
              <p className='text-[13px] text-[#888] capitalize'>
                {file.kind === 'criminal' && side === 'plaintiff' ? 'State' : side}
              </p>
              <p className='font-semibold text-[#333]'>{file[side].name}</p>
              <p>
                {file[side].counsel
                  ? `Active Attorneys: ${file[side].counsel?.lawyer}, ${file[side].counsel?.firm}`
                  : 'Self-Represented'}
              </p>
            </div>
          ))}
        </div>
      </Section>
      {!judgment && file.outcome && (
        <Section title='Disposition Events'>
          <p>
            {usDate(file.outcome.at)}: {file.outcome.result === 'settled' ? 'Settled' : 'Dismissed'}
          </p>
        </Section>
      )}
      {judgment && (
        <Section title='Disposition Events'>
          <p>
            {usDate(judgment.at)}:{' '}
            {judgment.sentence ??
              `Judgment ${judgment.byDefault ? 'by default ' : ''}for ${file[judgment.winner].name}, ${usd(judgment.amountCents)}${judgment.costsCents > 0 ? ` and costs of ${usd(judgment.costsCents)}` : ''}`}
          </p>
          {judgment.paidCents > 0 && <p>Paid: {usd(judgment.paidCents)}</p>}
          {file.orders.map((order) => (
            <p key={order.id}>
              Order: {order.text}{' '}
              {order.doneAt
                ? `(${order.how ?? 'done'}, ${usDate(order.doneAt)})`
                : `(by ${usDate(order.by)})`}
            </p>
          ))}
        </Section>
      )}
      <Section title='Events and Hearings'>
        <ul className='divide-y divide-[#eee]'>
          {file.hearingAt && file.stage !== 'closed' && (
            <li className='py-2'>
              <b className='text-[#333]'>{courtTime(file.hearingAt)}</b> Hearing,{' '}
              {file.judge?.name ?? file.court}
            </li>
          )}
          {file.entries
            .filter(({ number }) => number)
            .reverse()
            .map((entry) => (
              <li key={entry.id} className='flex flex-wrap gap-x-4 gap-y-0.5 py-2'>
                <span className='w-24 text-[#333]'>{usDate(entry.at)}</span>
                <span className='min-w-0 flex-1 basis-64'>
                  <Link onClick={() => navigate(`/case/${file.id}/document/${entry.id}`)}>{entry.title}</Link>
                  <br />
                  {docketLine(file, entry).replace(/ \(Entered:.*$/, '')}
                </span>
              </li>
            ))}
        </ul>
      </Section>
    </>
  );
}

const CaseActionsBox = ({ file }: { file: LegalCase }): React.JSX.Element => (
  <div
    className={cn(
      styles.arial,
      'mb-5 rounded empty:hidden [&>section]:rounded [&>section]:border [&>section]:border-[#bcd] [&>section]:bg-[#f4f8fd] [&>section]:p-4'
    )}
  >
    <CaseActions file={file} skin={SKIN} />
  </div>
);
