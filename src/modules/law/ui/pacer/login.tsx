import { useState } from 'react';
import { createAccount, signIn, useAccount, accountsOf } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { law } from '../../engine/state';
import { routeOf, visit } from '../route';
import { blueButton, PacerFrame, pacerField, SignInIcon } from './frame';
import type { SurfaceProps } from '@/contracts/module';

const NOTICE =
  'This is a restricted government website for official PACER use only. All activities of PACER subscribers or users of this system for any purpose, and all access attempts, may be recorded and monitored by persons authorized by the federal judiciary for improper use, protection of system security, performance of maintenance and for appropriate management by the judiciary of its systems. By subscribing to PACER, users expressly consent to system monitoring and to official access to data reviewed and created by them on the system. If evidence of unlawful activity is discovered, including unauthorized access attempts, it may be reported to law enforcement officials.';

const PCL = 'https://pcl.uscourts.gov/pcl/pages/search/findCase.jsf';

/** The federal courts somebody could want to look at: those with a case of this world. */
const useCourts = (): { host: string; name: string }[] =>
  Object.values(law.use((s) => s.courts))
    .filter(({ system, host }) => system === 'ecf' && host)
    .map(({ host = '', division }) => ({ host, name: `${division} - ECF` }));

const Label = ({ children, needed }: { children: string; needed?: boolean }): React.JSX.Element => (
  <span className='pt-[1px] text-[15px] font-bold text-[#333] @lg:w-[156px]'>
    {children} {needed && <span className='pl-1 text-[#c00]'>*</span>}
  </span>
);

export default function PacerLogin({ path, navigate }: SurfaceProps): React.JSX.Element {
  const { parts, query } = routeOf(path);
  const [page] = parts;
  if (page === 'register') return <Register navigate={navigate} next={query.get('next')} />;
  if (page === 'forgot') return <Forgot navigate={navigate} what={query.get('what') ?? 'password'} />;
  return <Login navigate={navigate} next={query.get('appurl')} />;
}

function Login({
  navigate,
  next
}: Pick<SurfaceProps, 'navigate'> & { next: string | null }): React.JSX.Element {
  const account = useAccount('pacer');
  const courts = useCourts();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [client, setClient] = useState('');
  const [court, setCourt] = useState(next ?? '');
  const [error, setError] = useState('');
  const go = (): void => visit(court || PCL);
  if (account)
    return (
      <PacerFrame title='Login'>
        <div className='mx-auto mt-8 max-w-[500px] border border-[#ddd] bg-white p-4 text-center'>
          <p className='mb-4'>
            You are logged in as <b>{account.username}</b>.
          </p>
          <button className={blueButton} onClick={go}>
            Continue
          </button>
        </div>
      </PacerFrame>
    );
  return (
    <PacerFrame title='Login'>
      <p className='px-4 pt-[14px] text-[15px] leading-[18px] @3xl:px-10'>
        Your browser must be set to accept cookies to log in to this site. If your browser is set to accept
        cookies and you are experiencing problems with the login, delete the stored cookie file in your PC.
        Close and reopen your browser before trying again.
      </p>
      <form
        className='mx-3 mt-[30px] max-w-[500px] border border-[#ddd] bg-white px-[15px] pt-[10px] pb-[10px] @2xl:mx-auto'
        onSubmit={async (event) => {
          event.preventDefault();
          const result = await signIn('pacer', username, password);
          if (result.ok) go();
          else setError('Login Error: Invalid username or password.');
        }}
      >
        <h2 className='flex items-center gap-3 text-[18px] font-bold text-[#005ea2]'>
          <SignInIcon className='size-[18px]' /> Login
        </h2>
        <p className='mt-1 text-[#c00]'>
          <b>*</b> Required Information
        </p>
        {error && (
          <p role='alert' className='mt-2 border border-[#c00] bg-[#fdf0f0] px-2 py-1 text-[#c00]'>
            {error}
          </p>
        )}
        <div className='mt-6 space-y-[13px] pl-1'>
          <label className='flex flex-col gap-1 @lg:flex-row'>
            <Label needed>Username</Label>
            <input
              autoComplete='off'
              className={`${pacerField} @lg:max-w-[304px]`}
              value={username}
              onChange={({ target }) => setUsername(target.value)}
            />
          </label>
          <label className='flex flex-col gap-1 @lg:flex-row'>
            <Label needed>Password</Label>
            <span className='w-full @lg:max-w-[304px]'>
              <input
                type='password'
                autoComplete='off'
                className={pacerField}
                value={password}
                onChange={({ target }) => setPassword(target.value)}
              />
              <span className='mt-1 block text-[12px] text-[#666]'>
                Simulated sign-in. Don&apos;t use a real password.
              </span>
            </span>
          </label>
          <label className='flex flex-col gap-1 @lg:flex-row'>
            <Label>Client Code</Label>
            <input
              className={`${pacerField} @lg:max-w-[304px]`}
              value={client}
              onChange={({ target }) => setClient(target.value)}
            />
          </label>
          <label className='flex flex-col gap-1 @lg:flex-row'>
            <Label>Court</Label>
            <select
              className={`${pacerField} @lg:max-w-[292px]`}
              value={court}
              onChange={({ target }) => setCourt(target.value)}
            >
              <option value=''>Where would you like to go?</option>
              {next && !courts.some(({ host }) => next.includes(host)) && (
                <option value={next}>{next}</option>
              )}
              {courts.map(({ host, name }) => (
                <option key={host} value={next?.includes(host) ? next : `https://${host}/cgi-bin/iquery.pl`}>
                  {name}
                </option>
              ))}
              <option value={PCL}>PACER Case Locator</option>
            </select>
          </label>
        </div>
        <div className='mt-[19px] flex justify-center gap-5'>
          <button type='submit' className={blueButton} disabled={!username || !password}>
            Login
          </button>
          <button
            type='button'
            className={blueButton}
            onClick={() => {
              setUsername('');
              setPassword('');
              setClient('');
              setError('');
            }}
          >
            Clear
          </button>
        </div>
        <p className='mt-[10px] text-center text-[13px] text-[#333]'>
          {(
            [
              ['Need an account?', `/register${next ? `?next=${encodeURIComponent(next)}` : ''}`],
              ['Forgot password?', '/forgot?what=password'],
              ['Forgot username?', '/forgot?what=username']
            ] as const
          ).map(([text, to], i) => (
            <span key={text}>
              {i > 0 && <span className='px-1.5'>|</span>}
              <button type='button' className='text-[#0000ff] underline' onClick={() => navigate(to)}>
                {text}
              </button>
            </span>
          ))}
        </p>
        <p className='mt-[10px] text-[13.5px] leading-[18px] text-[#333]'>{NOTICE}</p>
      </form>
    </PacerFrame>
  );
}

function Register({
  navigate,
  next
}: Pick<SurfaceProps, 'navigate'> & { next: string | null }): React.JSX.Element {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const email = playerEmail()?.email;
  return (
    <PacerFrame title='Register for a PACER Account'>
      <form
        className='mx-3 mt-8 max-w-[640px] border border-[#ddd] bg-white px-[15px] py-3 @2xl:mx-auto'
        onSubmit={async (event) => {
          event.preventDefault();
          if (!/^\w{8,45}$/.test(username))
            return setError('The username must have 8 to 45 letters, numbers or underscores.');
          if (accountsOf('pacer').some((a) => a.username?.toLowerCase() === username.toLowerCase()))
            return setError('This username is already in use.');
          if (password.length < 8) return setError('The password must have at least 8 characters.');
          if (password !== again) return setError('The passwords do not match.');
          await createAccount({ service: 'pacer', displayName: playerName(), username, email, password });
          visit(next ?? PCL);
        }}
      >
        <h2 className='text-[18px] font-bold text-[#005ea2]'>PACER - Case Search Only Registration</h2>
        <p className='mt-1 text-[#c00]'>
          <b>*</b> Required Information
        </p>
        <dl className='mt-4 grid gap-x-4 gap-y-2 @lg:grid-cols-[156px_1fr]'>
          <dt className='font-bold text-[#333]'>Name</dt>
          <dd>{playerName()}</dd>
          <dt className='font-bold text-[#333]'>Email</dt>
          <dd className='truncate'>{email}</dd>
        </dl>
        {(
          [
            ['Username', 'text', username, setUsername],
            ['Password', 'password', password, setPassword],
            ['Confirm Password', 'password', again, setAgain]
          ] as const
        ).map(([label, type, value, set]) => (
          <label key={label} className='mt-3 flex flex-col gap-1 @lg:flex-row @lg:gap-4'>
            <Label needed>{label}</Label>
            <input
              type={type}
              autoComplete='off'
              className={`${pacerField} @lg:max-w-[304px]`}
              value={value}
              onChange={({ target }) => set(target.value)}
            />
          </label>
        ))}
        <p className='mt-2 text-[12px] text-[#666]'>Simulated sign-in. Don&apos;t use a real password.</p>
        {error && (
          <p role='alert' className='mt-3 border border-[#c00] bg-[#fdf0f0] px-2 py-1 text-[#c00]'>
            {error}
          </p>
        )}
        <div className='mt-5 flex justify-center gap-5'>
          <button type='submit' className={blueButton} disabled={!username || !password || !again}>
            Submit
          </button>
          <button type='button' className={blueButton} onClick={() => navigate('/csologin/login.jsf')}>
            Cancel
          </button>
        </div>
      </form>
    </PacerFrame>
  );
}

function Forgot({ navigate, what }: Pick<SurfaceProps, 'navigate'> & { what: string }): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  return (
    <PacerFrame title={`Forgot ${what === 'username' ? 'Username' : 'Password'}`}>
      <form
        className='mx-3 mt-8 max-w-[500px] border border-[#ddd] bg-white px-[15px] py-3 @2xl:mx-auto'
        onSubmit={(event) => {
          event.preventDefault();
          const found = accountsOf('pacer').find(
            (a) => a.email?.toLowerCase() === email.trim().toLowerCase()
          );
          setMessage(
            found
              ? what === 'username'
                ? `Your username is ${found.username}.`
                : `Passwords cannot be shown. Register a new account; charges follow the person, not the username.`
              : 'No PACER account uses this email address.'
          );
        }}
      >
        <label className='flex flex-col gap-1 @lg:flex-row'>
          <Label needed>Email</Label>
          <input className={pacerField} value={email} onChange={({ target }) => setEmail(target.value)} />
        </label>
        {message && <p className='mt-3'>{message}</p>}
        <div className='mt-5 flex justify-center gap-5'>
          <button type='submit' className={blueButton} disabled={!email}>
            Next
          </button>
          <button type='button' className={blueButton} onClick={() => navigate('/csologin/login.jsf')}>
            Back
          </button>
        </div>
      </form>
    </PacerFrame>
  );
}
