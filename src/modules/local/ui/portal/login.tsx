import { useState } from 'react';
import { Check, Eye, EyeOff, User } from 'lucide-react';
import { openUrl } from '@/os/api';
import {
  accountsOf,
  checkCode,
  createAccount,
  sendCode,
  setPassword as savePassword,
  signIn,
  switchAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { accountsAt, hall } from '../../engine/state';
import { insurer } from '../../engine/insurance';
import { Button, Notice } from './look';
import type { InputHTMLAttributes } from 'react';
import type { Provider } from '../../engine/providers';

const NOTE = "Simulated sign-in. Don't use a real password.";
export const serviceOf = (provider: Provider): string => `local-${provider.id}`;
const plainDigits = (text: string): string => text.replace(/\D/g, '');
const accountWith = (provider: Provider, number: string): boolean =>
  accountsAt(provider.id).some((account) => plainDigits(account.number) === plainDigits(number));

export function Field({
  label,
  hint,
  underlined,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  underlined?: boolean;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const secret = props.type === 'password';
  if (underlined)
    return (
      <label className='block'>
        <span className='relative block'>
          <input
            {...props}
            type={secret && shown ? 'text' : props.type}
            placeholder={label}
            aria-label={label}
            className='h-[42px] w-full border-b-2 border-[#5a5a5a] bg-transparent px-5 pr-16 text-[18px] font-semibold outline-none placeholder:text-[#5a5a5a] focus:border-(--main)'
          />
          {secret && (
            <button
              type='button'
              onClick={() => setShown(!shown)}
              className='absolute right-0 bottom-1.5 cursor-pointer text-[14px] font-bold text-(--link) underline'
            >
              {shown ? 'HIDE' : 'SHOW'}
            </button>
          )}
        </span>
        {hint && <span className='mt-1 block text-[13px] leading-5 text-(--soft)'>{hint}</span>}
      </label>
    );
  return (
    <label className='block'>
      <span className='block text-[17px] leading-7 font-bold'>{label}</span>
      <input
        placeholder={label}
        {...props}
        className='h-10 w-full rounded-(--btn-r) border border-[#1b1c1d] bg-white px-4 text-[17px] outline-none placeholder:text-[#757575] focus:outline-2 focus:outline-(--main)'
      />
      {hint && <span className='mt-1 block text-[13px] leading-5 text-(--soft)'>{hint}</span>}
    </label>
  );
}

function useLogin(
  provider: Provider,
  go: (path: string) => void
): {
  id: string;
  setId: (id: string) => void;
  password: string;
  setPassword: (password: string) => void;
  error: string;
  submit: (event: React.FormEvent) => void;
} {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  return {
    id,
    setId,
    password,
    setPassword,
    error,
    submit: (event) => {
      event.preventDefault();
      void signIn(serviceOf(provider), id, password).then((result) => {
        if (result.ok) go('/account');
        else
          setError(
            result.error === 'unknown'
              ? 'We do not know this login. Register first with the account number on your bill.'
              : 'The password is not correct.'
          );
      });
    }
  };
}

interface Props {
  provider: Provider;
  go: (path: string) => void;
}

function ConedLogin({ provider, go }: Props): React.JSX.Element {
  const { id, setId, password, setPassword, error, submit } = useLogin(provider, go);
  const [remember, setRemember] = useState(false);
  return (
    <>
      <div className='h-[45px] bg-(--band)' />
      <form onSubmit={submit} className='mx-auto max-w-[768px] px-6 pt-[68px] pb-[50px] @3xl:px-0'>
        <h1 className='text-center font-(family-name:--head) text-[33px] leading-10 font-extrabold'>
          Log In
        </h1>
        <div className='mt-[50px] grid gap-y-10 @3xl:grid-cols-[384px_1fr] @3xl:gap-x-[120px]'>
          <div className='grid gap-[48px]'>
            <Field
              underlined
              label='Email Address'
              type='email'
              autoComplete='off'
              value={id}
              onChange={(e) => setId(e.target.value)}
            />
            <div className='relative'>
              <Field
                underlined
                label='Password'
                type='password'
                autoComplete='off'
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className='absolute top-[66px] right-0 w-[150px] text-right text-[13px] leading-[18px] text-(--soft)'>
                {NOTE}
              </p>
              <button
                type='button'
                role='checkbox'
                aria-checked={remember}
                onClick={() => setRemember(!remember)}
                className='mt-5 flex cursor-pointer items-center gap-2.5 font-semibold text-[#5a5a5a]'
              >
                <span className='grid size-[54px] place-items-center border-2 border-[#5a5a5a] text-black'>
                  {remember && <Check />}
                </span>
                Remember me
              </button>
            </div>
          </div>
          <div className='grid content-start gap-1 pt-5 text-[16px] font-extrabold'>
            {(
              [
                ['REGISTER', '/register'],
                ['RESET MY PASSWORD', '/reset'],
                ['PAY WITHOUT LOGGING IN', '/guest']
              ] as const
            ).map(([label, to]) => (
              <Button key={to} tone='link' onClick={() => go(to)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
        {error && (
          <div className='mt-6'>
            <Notice tone='bad'>{error}</Notice>
          </div>
        )}
        <div className='grid justify-items-center'>
          <Button
            type='submit'
            disabled={!id || !password}
            className='mt-11 h-[60px] w-full max-w-[440px] font-(family-name:--head) text-[18px] font-extrabold'
          >
            Log In
          </Button>
        </div>
      </form>
    </>
  );
}

const MANAGE = [
  'Pay your bill using your checking or savings account.',
  'Check your account balance and payment history.',
  'Set up autopay.',
  'See your energy use and report an outage.',
  'Extend your due date with a payment arrangement.'
];

/** Positions measured on the real page at 1280 px. */
function PgeLogin({ provider, go }: Props): React.JSX.Element {
  const { id, setId, password, setPassword, error, submit } = useLogin(provider, go);
  const [remember, setRemember] = useState(false);
  const [shown, setShown] = useState(false);
  const box =
    'h-10 w-full rounded-[4px] border border-[#4f4f4f] bg-white px-4 text-[18px] outline-none placeholder:text-[#757575] focus:outline-2 focus:outline-(--main)';
  const link = 'text-[16px]';
  return (
    <div className='mx-auto grid max-w-[1046px] justify-between gap-x-10 gap-y-8 pt-4 pb-[70px] @max-[1086px]:px-5 @4xl:pr-6 @4xl:grid-cols-[323px_487px]'>
      <form onSubmit={submit} className='text-[16px] leading-[26px]'>
        <p className='text-(--soft) @4xl:-mr-14'>
          NOTE: If you logged in after June 9, 2025, the “Username” is your email.
        </p>
        <label className='block'>
          <span className='block pb-1 text-[18px] leading-7 font-bold'>Username</span>
          <input
            placeholder='Username'
            autoComplete='off'
            value={id}
            onChange={(event) => setId(event.target.value)}
            className={box}
          />
        </label>
        <label className='mt-5 block'>
          <span className='flex items-baseline justify-between'>
            <span className='text-[18px] leading-7 font-bold'>Password</span>
            <span className='text-[11.5px] text-(--soft)'>{NOTE}</span>
          </span>
          <span className='relative block'>
            <input
              placeholder='Password'
              type={shown ? 'text' : 'password'}
              autoComplete='off'
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={box}
            />
            <button
              type='button'
              aria-label={shown ? 'Hide password' : 'Show password'}
              onClick={() => setShown(!shown)}
              className='absolute top-0 right-0 grid h-10 w-11 cursor-pointer place-items-center text-(--soft)'
            >
              {shown ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </span>
        </label>
        <label className='mt-3 flex cursor-pointer items-center gap-2'>
          <input
            type='checkbox'
            className='size-4'
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
          />
          Remember this username
        </label>
        <p className='mt-[18px] text-(--soft)'>
          Forgot your{' '}
          <Button tone='link' className={link} onClick={() => go('/reset')}>
            Username
          </Button>{' '}
          <b className='text-[14px] text-(--ink)'>or</b>{' '}
          <Button tone='link' className={link} onClick={() => go('/reset')}>
            Password
          </Button>
          ?
          <br />
          Trouble with sign-in?{' '}
          <Button
            tone='link'
            className={link}
            onClick={() => openUrl('https://www.pge.com/en/contact-us.html')}
          >
            Visit the Help Center.
          </Button>
        </p>
        {error && (
          <div className='mt-3'>
            <Notice tone='bad'>{error}</Notice>
          </div>
        )}
        <Button type='submit' className='mt-6 h-[46px] w-full border-2 border-[#fbab18] text-[18px]'>
          Sign In <User size={14} className='-ml-1' />
        </Button>
        <Button tone='line' className='mt-4 h-[46px] w-full text-[18px]' onClick={() => go('/code')}>
          Sign in another way
        </Button>
        <hr className='mt-4 mb-4 border-[#e6e7e8]' />
        <Button tone='line' className='h-[46px] w-full text-[18px]' onClick={() => go('/guest')}>
          Guest Bill Pay
        </Button>
        <p className='mt-6 text-(--soft)'>
          Don’t have an account?{' '}
          <Button tone='link' className={link} onClick={() => go('/register')}>
            Register
          </Button>
        </p>
      </form>
      <aside className='mt-1.5 self-start rounded-[4px] p-8 text-[18px] leading-7 shadow-[2px_4px_10px_#c9c9c9]'>
        <h2 className='font-(family-name:--head) text-[22px] leading-8'>Manage your account</h2>
        <p className='mt-5'>Sign in to manage your account. You can:</p>
        <ol className='mt-5 grid gap-5'>
          {MANAGE.map((line, i) => (
            <li key={line}>
              <span className='mr-1.5 font-(family-name:--head) text-[22px] tracking-tight'>{i + 1}.</span>
              {line}
            </li>
          ))}
        </ol>
        <hr className='mt-[22px] mb-[22px] border-[#bfbfbf]' />
        <button
          type='button'
          onClick={() => openUrl('https://www.pge.com/en/account.html')}
          className='cursor-pointer font-bold text-(--link) hover:underline'
        >
          Want to know more?
        </button>
      </aside>
    </div>
  );
}

function CardLogin({ provider, go }: Props): React.JSX.Element {
  const { id, setId, password, setPassword, error, submit } = useLogin(provider, go);
  return (
    <form
      onSubmit={submit}
      className='mx-auto my-12 grid w-[min(420px,calc(100%-2rem))] gap-4 rounded-(--card-r) border border-(--line) bg-white p-6 shadow-sm'
    >
      <h1 className='font-(family-name:--head) text-[26px] leading-8 font-bold'>
        Sign in to {provider.short}
      </h1>
      <Field label='Email' autoComplete='off' value={id} onChange={(e) => setId(e.target.value)} />
      <Field
        label='Password'
        type='password'
        autoComplete='off'
        hint={NOTE}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <Button tone='link' className='justify-self-start text-[15px]' onClick={() => go('/reset')}>
        Forgot your password?
      </Button>
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button type='submit' disabled={!id || !password}>
        Sign in
      </Button>
      <Button tone='line' onClick={() => go('/register')}>
        Register
      </Button>
      {accountsAt(provider.id).length > 0 && (
        <Button tone='link' className='justify-self-center text-[15px]' onClick={() => go('/guest')}>
          Pay without signing in
        </Button>
      )}
    </form>
  );
}

export const Login = (props: Props): React.JSX.Element =>
  props.provider.style === 'coned' ? (
    <ConedLogin {...props} />
  ) : props.provider.style === 'pge' ? (
    <PgeLogin {...props} />
  ) : (
    <CardLogin {...props} />
  );

/** Online access needs the number printed on the bill, unless there is nothing yet: then it is a new customer. */
export function Register({ provider, go }: Props): React.JSX.Element {
  const known = accountsAt(provider.id).length > 0;
  const open = !known && (provider.id === insurer()?.id || provider.id === hall()?.id);
  const [number, setNumber] = useState('');
  const [email, setEmail] = useState(playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!open && !accountWith(provider, number))
      return setError(
        known
          ? 'This account number does not match our records. It is printed on every bill.'
          : `There is no account of yours at ${provider.short}. We supply homes in another area.`
      );
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Please enter an email address.');
    if (password.length < 6) return setError('The password needs at least 6 characters.');
    void createAccount({
      service: serviceOf(provider),
      displayName: playerName(),
      email: email.trim(),
      password
    }).then(() => go('/account'));
  };
  return (
    <form onSubmit={submit} className='mx-auto grid max-w-[460px] gap-5 px-5 py-12'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>
        {open ? 'Create your login' : 'Register for online access'}
      </h1>
      {!open && (
        <Field
          label='Account number'
          inputMode='numeric'
          hint='Printed on your bill'
          value={number}
          onChange={(e) => setNumber(e.target.value)}
        />
      )}
      <Field label='Email' type='email' value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field
        label='Password'
        type='password'
        autoComplete='off'
        hint={NOTE}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button type='submit' disabled={(!open && !number) || !email || !password}>
        Register
      </Button>
      <Button tone='link' onClick={() => go('')}>
        I have a login already
      </Button>
    </form>
  );
}

/** One look at an account by its number, without a login. */
export function Guest({
  provider,
  onFound
}: {
  provider: Provider;
  onFound: (number: string) => void;
}): React.JSX.Element {
  const [number, setNumber] = useState('');
  const [error, setError] = useState('');
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (accountWith(provider, number)) onFound(plainDigits(number));
        else setError('We found no account with this number. It is printed on every bill.');
      }}
      className='mx-auto grid max-w-[460px] gap-5 px-5 py-12'
    >
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>
        {provider.style === 'pge' ? 'Guest Bill Pay' : 'Pay without signing in'}
      </h1>
      <Field
        label='Account number'
        inputMode='numeric'
        value={number}
        onChange={(e) => setNumber(e.target.value)}
      />
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button type='submit' disabled={!number}>
        Continue
      </Button>
    </form>
  );
}

/** The account number proves who it is: it shows the username and takes a new password. */
export function Reset({ provider, go }: Props): React.JSX.Element {
  const [number, setNumber] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const logins = accountsOf(serviceOf(provider));
  const proven = accountWith(provider, number);
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    if (!proven)
      return setError('This account number does not match our records. It is printed on every bill.');
    if (!logins[0]) return setError('There is no login for this account yet. Please register.');
    if (password.length < 6) return setError('The password needs at least 6 characters.');
    void savePassword(logins[0].id, password).then(() => {
      switchAccount(logins[0].id);
      go('/account');
    });
  };
  return (
    <form onSubmit={submit} className='mx-auto grid max-w-[460px] gap-5 px-5 py-12'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Reset your password</h1>
      <Field
        label='Account number'
        inputMode='numeric'
        hint='Printed on your bill'
        value={number}
        onChange={(e) => setNumber(e.target.value)}
      />
      {proven && logins[0] && (
        <Notice>
          Your username is <b>{logins[0].email}</b>.
        </Notice>
      )}
      <Field
        label='New password'
        type='password'
        autoComplete='off'
        hint={NOTE}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button type='submit' disabled={!number || !password}>
        Save and sign in
      </Button>
      <Button tone='link' onClick={() => go('')}>
        Back
      </Button>
    </form>
  );
}

/** "Sign in another way": a code by text message. */
export function CodeLogin({ provider, go }: Props): React.JSX.Element {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const service = serviceOf(provider);
  const login = accountsOf(service).find((one) => one.email?.toLowerCase() === email.trim().toLowerCase());
  const submit = (event: React.FormEvent): void => {
    event.preventDefault();
    setError('');
    if (!login)
      return setError('We do not know this login. Register first with the account number on your bill.');
    if (!sent) {
      sendCode(service, { label: provider.short });
      return setSent(true);
    }
    const result = checkCode(service, code);
    if (result === 'ok') {
      switchAccount(login.id);
      go('/account');
    } else
      setError(
        result === 'wrong'
          ? 'This code is not correct.'
          : 'This code has expired. Go back and ask for a new one.'
      );
  };
  return (
    <form onSubmit={submit} className='mx-auto grid max-w-[460px] gap-5 px-5 py-12'>
      <h1 className='font-(family-name:--head) text-[28px] leading-9 font-bold'>Sign in with a code</h1>
      <Field
        label='Username'
        type='email'
        value={email}
        disabled={sent}
        onChange={(e) => setEmail(e.target.value)}
      />
      {sent && (
        <Field
          label='Code'
          inputMode='numeric'
          hint='We sent it to your phone as a text message'
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      )}
      {error && <Notice tone='bad'>{error}</Notice>}
      <Button type='submit' disabled={!email || (sent && code.length < 6)}>
        {sent ? 'Sign In' : 'Send code'}
      </Button>
      <Button tone='link' onClick={() => (sent ? setSent(false) : go(''))}>
        Back
      </Button>
    </form>
  );
}
