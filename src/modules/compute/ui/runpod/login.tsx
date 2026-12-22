import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, ExternalLink, Pencil } from 'lucide-react';
import { openApp, openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Spinner } from '@/ui/spinner';
import { accountsOf, checkCode, createAccount, sendCode, signIn } from '@/world/accounts';
import { playerName } from '@/world/player';
import { enterWithGitHub, enterWithGoogle } from '../shared/account';
import { RunpodLogo, RunpodMark } from './brand';
import { Deploy } from './deploy';
import { THEME } from './kit';
import { audit } from './state';
import type { FormEvent } from 'react';

type Step = 'email' | 'password' | 'code';

/** The window over the console and the sign-up page share the form, not the look. */
const LOOK = {
  signin: {
    label: 'text-[13px] font-medium text-black',
    hint: 'text-black/60',
    input:
      'h-9 @md:h-[30px] w-full rounded-[3.5px] border border-[#e1e3e6] bg-white px-2.5 text-[13px] text-black outline-none placeholder:text-black/60 focus:border-[#5f4cfe]',
    social:
      'h-9 @md:h-[30px] rounded-[3.5px] border border-black/10 bg-[#f5f5f6] text-[13px] font-medium text-[#181818] hover:bg-[#ececef]',
    main: 'h-9 @md:h-[30px] rounded-[3.5px] bg-[#5f4cfe] text-[13px] font-medium hover:bg-[#4d38f5]',
    link: 'text-[#5f4cfe]',
    line: 'bg-black/8',
    error: 'text-red-600'
  },
  signup: {
    label: 'text-sm text-white',
    hint: 'text-[#8b8894]',
    input:
      'h-[46px] w-full rounded-[7px] border border-[#313037] bg-transparent px-3.5 text-base text-white outline-none placeholder:text-[#7b7983] focus:border-[#5f4cfe] focus:ring-1 focus:ring-[#5f4cfe]',
    social: 'h-[45px] rounded-[7px] bg-[#232227] text-base font-[450] text-white hover:bg-[#2d2c33]',
    main: 'h-[45px] rounded-[7px] bg-[#5d29f0] text-base font-[450] hover:bg-[#6d3bff]',
    link: 'text-[#9878ff]',
    line: 'bg-[#1d1c21]',
    error: 'text-red-400'
  }
};
const PRESS =
  'flex w-full items-center justify-center gap-2.5 outline-none focus-visible:ring-2 focus-visible:ring-[#5f4cfe]/60 disabled:opacity-50';

const NO_QUERY = new URLSearchParams();
const validEmail = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/** Sign in and sign up: a mail address first, then the password, and for new accounts a code by email. */
export function Login({
  signup,
  wanted,
  navigate
}: {
  signup: boolean;
  /** The page they were going to when they had to sign in. */
  wanted: string;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
}): React.JSX.Element {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toSignIn = (): void => {
    setStep('email');
    setError(null);
    setPassword('');
    setCode('');
    navigate('/login', { replace: true });
  };
  const done = (): void => {
    audit('User', signup ? 'Sign Up' : 'Sign In', email || 'console');
    navigate(/^\/(login|signup)\b/.test(wanted) ? '/' : wanted, { replace: true });
  };
  const run = async (work: () => Promise<string | null>): Promise<void> => {
    setBusy(true);
    setError(null);
    setError(await work());
    setBusy(false);
  };

  const google = (): Promise<void> =>
    run(async () => {
      if (await enterWithGoogle('runpod', 'Runpod')) done();
      return null;
    });
  const github = (): Promise<void> =>
    run(async () => {
      if (!(await enterWithGitHub('runpod')))
        return 'You are not signed in to GitHub in this browser. Sign in there first, or use another way.';
      done();
      return null;
    });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void run(async () => {
      if (step === 'email') {
        if (!validEmail(email)) return 'Email address must be a valid email address.';
        const known = accountsOf('runpod').some((a) => a.email?.toLowerCase() === email.trim().toLowerCase());
        if (signup && known) return 'That email address is taken. Please try another.';
        // The window is for both: an address it does not know goes on to the sign-up page.
        if (!signup && !known) return (navigate('/signup', { replace: true }), null);
        if (signup && password.length < 8) return 'Your password must contain 8 or more characters.';
        if (!signup) return (setStep('password'), null);
        sendCode('runpod', { label: 'Runpod', channel: 'email', digits: 6 });
        return (setStep('code'), null);
      }
      if (step === 'password') {
        const result = await signIn('runpod', email, password);
        if (!result.ok) return 'Password is incorrect. Try again, or use another method.';
        return (done(), null);
      }
      const answer = checkCode('runpod', code);
      if (answer === 'wrong') return 'Incorrect code';
      if (answer === 'expired') return 'This code has expired. Request a new one.';
      await createAccount({ service: 'runpod', displayName: playerName(), email: email.trim(), password });
      return (done(), null);
    });
  };

  const look = LOOK[signup ? 'signup' : 'signin'];
  const title =
    step === 'code'
      ? 'Verify your email'
      : step === 'password'
        ? 'Enter your password'
        : signup
          ? 'Create your account'
          : 'Continue to Runpod';
  const about =
    step === 'code'
      ? 'Enter the verification code sent to your email'
      : step === 'password'
        ? 'Enter the password associated with your account'
        : signup
          ? 'Welcome to Runpod! Create an account to get started!'
          : null;
  const resend = (): void => {
    sendCode('runpod', { label: 'Runpod', channel: 'email', digits: 6 });
    setError(null);
  };
  const social = [
    { brand: 'github', name: 'GitHub', enter: github },
    { brand: 'google', name: 'Google', enter: google }
  ];

  const form = (
    <form onSubmit={submit} className={cn('w-full', !signup && 'text-center')}>
      <span className={cn('inline-block', signup ? 'mb-3.5 text-white' : 'mb-3 text-[#5d29f0]')}>
        <RunpodMark size={signup ? 56 : 42} />
      </span>
      <h1 className={signup ? 'text-[32px] leading-[48px]' : 'text-[15px] leading-[21px] font-bold'}>
        {title}
      </h1>
      {about && (
        <p className={signup ? 'mt-3 text-base text-[#8b8894]' : 'mt-1 text-[13px] text-black/60'}>{about}</p>
      )}
      {step !== 'email' && (
        <button
          type='button'
          onClick={() => (setStep('email'), setError(null))}
          className='mt-1.5 inline-flex items-center gap-1.5 text-[13px] hover:underline'
        >
          {email} <Pencil size={12} className={look.link} aria-label='Edit' />
        </button>
      )}

      {step === 'email' && (
        <>
          <div
            className={cn(
              'mt-7 flex gap-[7px]',
              signup ? 'flex-col-reverse gap-3.5!' : 'flex-col @md:flex-row'
            )}
          >
            {social.map(({ brand, name, enter }) => (
              <button
                key={brand}
                type='button'
                className={cn(PRESS, look.social)}
                disabled={busy}
                onClick={() => void enter()}
              >
                <BrandLogo brand={brand} size={signup ? 18 : 14} mono={brand === 'github'} />
                {signup ? `Sign up with ${name}` : name}
              </button>
            ))}
          </div>
          <div className={cn('flex items-center gap-5 text-[13px]', signup ? 'my-3' : 'my-5', look.hint)}>
            <span className={cn('h-px flex-1', look.line)} /> {signup ? 'OR' : 'or'}{' '}
            <span className={cn('h-px flex-1', look.line)} />
          </div>
        </>
      )}

      <div className={cn('grid gap-5 text-left', step !== 'email' && 'mt-6')}>
        {step === 'email' && (
          <label className='block'>
            <span className={cn('mb-1.5 block', look.label)}>{signup ? 'Email' : 'Email address'}</span>
            <input
              className={look.input}
              name='email'
              inputMode='email'
              autoComplete='off'
              placeholder={signup ? 'john@example.com' : 'Enter your email address'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
        )}
        {(step === 'password' || (signup && step === 'email')) && (
          <label className='block'>
            <span className={cn('mb-1.5 block', look.label)}>Password</span>
            <input
              className={look.input}
              name='password'
              type='password'
              autoComplete='new-password'
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <span className={cn('mt-1.5 block text-xs', look.hint)}>
              Simulated sign-in. Don&apos;t use a real password.
            </span>
          </label>
        )}
        {step === 'code' && (
          <label className='block'>
            <span className={cn('mb-1.5 block', look.label)}>Verification code</span>
            <input
              className={cn(look.input, 'h-11! text-center text-lg! tracking-[0.5em] tabular-nums')}
              name='code'
              inputMode='numeric'
              autoComplete='off'
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            />
          </label>
        )}
        {error && (
          <p role='alert' className={cn('text-[13px]', look.error)}>
            {error}
          </p>
        )}
        <button
          type='submit'
          className={cn(PRESS, look.main, 'text-white')}
          disabled={busy || (signup && step === 'email' && !(email && password))}
        >
          {busy ? <Spinner size={15} /> : 'Continue'}
        </button>
        {step === 'code' && (
          <div className={cn('flex justify-between text-[13px]', look.link)}>
            <button type='button' className='hover:underline' onClick={resend}>
              Resend code
            </button>
            <button type='button' className='hover:underline' onClick={() => openApp('gmail')}>
              Open Gmail
            </button>
          </div>
        )}
        {step === 'password' && (
          <button
            type='button'
            className={cn(
              'inline-flex items-center justify-center gap-1.5 text-[13px] hover:underline',
              look.link
            )}
            onClick={() => (setStep('email'), setError(null))}
          >
            <ArrowLeft size={13} /> Use another method
          </button>
        )}
      </div>
    </form>
  );

  if (!signup)
    return (
      <div
        className={cn(
          THEME,
          'relative h-full overflow-hidden bg-(--rp-page) font-sans text-neutral-200 @container'
        )}
      >
        <div inert className='h-full overflow-hidden pt-16 blur-[3px]'>
          <Deploy query={NO_QUERY} go={navigate} />
        </div>
        <div className='absolute inset-0 grid place-items-center overflow-y-auto bg-black/50 px-8 py-8 text-black'>
          <div className='w-full max-w-[350px] rounded-[4.66px] bg-white px-[34px] py-7'>{form}</div>
        </div>
      </div>
    );
  return (
    <div className='flex h-full bg-black font-sans font-[350] text-white @container'>
      <div className='thin-scrollbar flex min-w-0 flex-1 flex-col overflow-y-auto px-6 py-10'>
        <div className='m-auto w-full max-w-[420px]'>
          {form}
          <p className='mt-5 text-center text-base'>
            Already have an account?{' '}
            <button type='button' onClick={toSignIn} className={cn('hover:underline', look.link)}>
              Sign in
            </button>
          </p>
          <p className='mt-3.5 text-center text-sm'>
            By signing up, you agree to our{' '}
            <button
              type='button'
              onClick={() => openUrl('https://www.runpod.io/legal/terms-of-service')}
              className={cn('inline-flex items-center gap-1 hover:underline', look.link)}
            >
              Terms of Service <ExternalLink size={13} aria-hidden />
            </button>
          </p>
        </div>
      </div>
      <aside className='relative hidden w-1/2 flex-col justify-end overflow-hidden bg-[#0c0716] p-20 @5xl:flex'>
        <div
          aria-hidden
          className='absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_30%,rgb(109_40_217/0.75),transparent),radial-gradient(50%_40%_at_20%_80%,rgb(76_29_149/0.7),transparent)]'
        />
        <div className='relative'>
          <RunpodLogo height={34} />
          <p className='mt-6 max-w-md text-[32px] leading-[48px] font-semibold'>
            Experiment, train, fine-tune, deploy, and scale on one platform.
          </p>
        </div>
      </aside>
    </div>
  );
}
