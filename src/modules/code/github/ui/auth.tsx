import { useState } from 'react';
import cn from 'clsx';
import { signIn } from '@/world/accounts';
import {
  askReset,
  confirmLaunchCode,
  emailProblem,
  finishReset,
  passwordProblem,
  sendLaunchCode,
  SERVICE,
  signUp,
  useUnverified,
  usernameProblem,
  signUpWithGoogle,
  vouchedFor,
  withGoogle
} from '../engine/account';
import { leadBack, withReturn } from '../engine/oauth';
import { toast } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { A, usePage } from './context';
import { Icon } from './icon';
import { Button, Field, Flash } from './kit';
import type { ReactNode } from 'react';

const Print = (): React.JSX.Element => (
  <p className='text-xs text-(--c-fg2)'>Simulated sign-in. Don’t use a real password.</p>
);

const Frame = ({
  title,
  children,
  below
}: {
  title: string;
  children: ReactNode;
  below?: ReactNode;
}): React.JSX.Element => (
  <main className='mx-auto flex w-full max-w-[372px] flex-col items-center px-4 py-8'>
    <A to='/' aria-label='Homepage'>
      <Icon name='mark-github' size={48} />
    </A>
    <h1 className='my-5 text-center text-2xl'>{title}</h1>
    <div className='grid w-full gap-4'>{children}</div>
    {below && (
      <div className='mt-4 w-full rounded-md border border-(--c-line) p-4 text-center text-sm'>{below}</div>
    )}
  </main>
);

function Google({ label, onNew }: { label: string; onNew: () => void }): React.JSX.Element {
  const { navigate } = usePage();
  const go = async (): Promise<void> => {
    const result = await withGoogle();
    if (result === 'signed-in') navigate(leadBack(), { replace: true });
    else if (result === 'new') onNew();
  };
  return (
    <>
      <div className='flex items-center gap-3 text-xs text-(--c-fg2) before:h-px before:flex-1 before:bg-(--c-line) after:h-px after:flex-1 after:bg-(--c-line)'>
        or
      </div>
      <Button className='h-10! w-full' onClick={() => void go()}>
        <BrandLogo brand='google' size={16} /> {label}
      </Button>
    </>
  );
}

export function Login({ next }: { next: string }): React.JSX.Element {
  const { navigate } = usePage();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (): Promise<void> => {
    setBusy(true);
    const result = await signIn(SERVICE, login.trim(), password);
    setBusy(false);
    if (!result.ok) {
      setPassword('');
      return setError('Incorrect username or password.');
    }
    navigate(next, { replace: true });
  };
  return (
    <Frame
      title='Sign in to GitHub'
      below={
        <>
          New to GitHub?{' '}
          <A to={withReturn('/signup', next)} className='text-(--c-link) hover:underline'>
            Create an account
          </A>
        </>
      }
    >
      {error && (
        <Flash tone='danger' icon='alert'>
          {error}
        </Flash>
      )}
      <form
        className='grid gap-4'
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Field
          label='Username or email address'
          autoFocus
          autoComplete='off'
          autoCapitalize='none'
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <div className='relative'>
          <A to='/password_reset' className='absolute top-0 right-0 text-xs text-(--c-link) hover:underline'>
            Forgot password?
          </A>
          <Field
            label='Password'
            type='password'
            autoComplete='off'
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <Button
          type='submit'
          look='primary'
          busy={busy}
          disabled={!login.trim() || !password}
          className='w-full'
        >
          Sign in
        </Button>
      </form>
      <Print />
      <Google label='Continue with Google' onNew={() => navigate(withReturn('/signup', next))} />
    </Frame>
  );
}

/** 'rivera.alex.9@gmail.com' to 'rivera-alex-9' */
const nameFrom = (email = ''): string =>
  email
    .split('@')[0]
    .replace(/[^a-z\d]+/gi, '-')
    .replace(/^-|-$/g, '');

export function SignUp({ suggested }: { suggested: string }): React.JSX.Element {
  const { navigate } = usePage();
  const waiting = useUnverified();
  /** Google said who this is: no password, and the address needs no code. */
  const [google, setGoogle] = useState(vouchedFor);
  const [email, setEmail] = useState(suggested);
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState(() => nameFrom(google?.email));
  const [errors, setErrors] = useState<{
    email?: string | null;
    password?: string | null;
    username?: string | null;
  }>({});
  const [free, setFree] = useState('');
  const [busy, setBusy] = useState(false);
  if (waiting) return <Verify />;
  const checkName = async (needed?: boolean): Promise<string | null> => {
    const problem = username || needed ? await usernameProblem(username.trim()) : null;
    setErrors((old) => ({ ...old, username: problem }));
    setFree(username && !problem ? username : '');
    return problem;
  };
  const submit = async (): Promise<void> => {
    setBusy(true);
    if (google) {
      if (!(await checkName(true))) {
        await signUpWithGoogle(username.trim());
        navigate(leadBack(), { replace: true });
      }
      return setBusy(false);
    }
    const found = {
      email: emailProblem(email.trim()),
      password: passwordProblem(password),
      username: await usernameProblem(username.trim())
    };
    setErrors(found);
    if (!found.email && !found.password && !found.username)
      await signUp({ email: email.trim(), password, username: username.trim(), country: '' });
    setBusy(false);
  };
  return (
    <main className='mx-auto w-full max-w-[460px] px-4 py-8'>
      <p className='mb-6 text-right text-sm'>
        Already have an account?{' '}
        <A to={withReturn('/login', leadBack(false))} className='underline'>
          Sign in →
        </A>
      </p>
      <h1 className='mb-6 text-2xl font-semibold'>Sign up for GitHub</h1>
      <div className='grid gap-4'>
        <form
          className='grid gap-4'
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {google ? (
            <p className='text-sm'>
              You are signing up as <b>{google.email}</b>. Choose a username to finish.
            </p>
          ) : (
            <>
              <Field
                label='Email'
                required
                value={email}
                error={errors.email}
                autoComplete='off'
                autoCapitalize='none'
                placeholder='Email'
                onChange={(e) => setEmail(e.target.value)}
              />
              <Field
                label='Password'
                required
                type='password'
                value={password}
                error={errors.password}
                autoComplete='off'
                placeholder='Password'
                hint='Password should be at least 15 characters OR at least 8 characters including a number and a lowercase letter.'
                onChange={(e) => setPassword(e.target.value)}
              />
            </>
          )}
          <Field
            label='Username'
            required
            value={username}
            error={errors.username}
            autoComplete='off'
            autoCapitalize='none'
            placeholder='Username'
            hint={
              free === username && free ? (
                <span className='text-(--c-open)'>{free} is available.</span>
              ) : (
                'Username may only contain alphanumeric characters or single hyphens, and cannot begin or end with a hyphen.'
              )
            }
            onChange={(e) => setUsername(e.target.value)}
            onBlur={() => void checkName()}
          />
          <Button
            type='submit'
            busy={busy}
            className='h-10! w-full border-transparent! bg-[#1f2328]! text-white! dark:bg-white! dark:text-black!'
          >
            Create account <Icon name='chevron-right' />
          </Button>
        </form>
        {!google && (
          <>
            <Print />
            <Google
              label='Continue with Google'
              onNew={() => {
                setGoogle(vouchedFor());
                setUsername((typed) => typed || nameFrom(vouchedFor()?.email));
              }}
            />
          </>
        )}
      </div>
      <button
        type='button'
        onClick={() => navigate('/')}
        className='mt-6 cursor-pointer text-sm text-(--c-fg2) hover:underline'
      >
        Back to github.com
      </button>
    </main>
  );
}

/** Eight digits that were sent by email. */
function Verify(): React.JSX.Element {
  const { navigate } = usePage();
  const account = useUnverified();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const submit = (value: string): void => {
    const problem = confirmLaunchCode(value);
    if (problem) {
      setError(problem);
      setCode('');
    } else navigate(leadBack(), { replace: true });
  };
  return (
    <Frame title='Confirm your email address'>
      <p className='text-center text-sm text-(--c-fg2)'>
        We have sent a code to <b className='font-semibold text-(--c-fg)'>{account?.email}</b>
      </p>
      {error && (
        <Flash tone='danger' icon='alert'>
          {error}
        </Flash>
      )}
      <Field
        label='Enter code'
        inputMode='numeric'
        autoFocus
        autoComplete='one-time-code'
        maxLength={8}
        value={code}
        className={cn('h-12! text-center text-2xl! tracking-[0.3em]')}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '');
          setCode(digits);
          if (digits.length === 8) submit(digits);
        }}
      />
      <Button look='primary' disabled={code.length < 8} onClick={() => submit(code)}>
        Continue
      </Button>
      <p className='text-center text-sm text-(--c-fg2)'>
        Didn’t get your email?{' '}
        <button
          type='button'
          className='cursor-pointer text-(--c-link) hover:underline'
          onClick={() => {
            sendLaunchCode();
            setError('');
            toast('A new code is on its way');
          }}
        >
          Resend the code
        </button>
      </p>
    </Frame>
  );
}

export function ResetPassword(): React.JSX.Element {
  const { navigate } = usePage();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (): Promise<void> => {
    if (!sent) {
      askReset(email);
      return setSent(true);
    }
    const problem = await finishReset(email, code.trim(), password);
    if (problem) return setError(problem);
    navigate(leadBack(), { replace: true });
  };
  return (
    <Frame title='Reset your password'>
      {error && (
        <Flash tone='danger' icon='alert'>
          {error}
        </Flash>
      )}
      <form
        className='grid gap-4'
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {sent ? (
          <>
            <p className='text-sm'>If {email} belongs to an account, a code is on its way to it.</p>
            <Field label='Code' inputMode='numeric' value={code} onChange={(e) => setCode(e.target.value)} />
            <Field
              label='New password'
              type='password'
              autoComplete='off'
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Print />
          </>
        ) : (
          <Field
            label='Enter your user account’s verified email address and we will send you a code.'
            value={email}
            autoFocus
            autoCapitalize='none'
            placeholder='Enter your email address'
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
        <Button
          type='submit'
          look='primary'
          disabled={sent ? !code.trim() || !password : !email.includes('@')}
        >
          {sent ? 'Change password' : 'Send password reset email'}
        </Button>
      </form>
    </Frame>
  );
}
