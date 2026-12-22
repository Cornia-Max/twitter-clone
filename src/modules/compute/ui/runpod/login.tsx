import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Pencil } from 'lucide-react';
import { openApp } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { Spinner } from '@/ui/spinner';
import { accountsOf, checkCode, createAccount, sendCode, signIn } from '@/world/accounts';
import { playerName } from '@/world/player';
import { enterWithGitHub, enterWithGoogle } from '../shared/account';
import { RunpodLogo, RunpodMark } from './brand';
import { audit } from './state';
import type { FormEvent, ReactNode } from 'react';

type Step = 'email' | 'password' | 'code';

const INPUT =
  'h-9 w-full rounded-md border border-neutral-300 bg-white px-3 text-sm text-neutral-900 outline-none placeholder:text-neutral-400 focus:border-[#6c47ff] focus:ring-2 focus:ring-[#6c47ff]/25';
const MAIN =
  'flex h-9 w-full items-center justify-center gap-2 rounded-md bg-[#5d29f0] text-sm font-medium text-white shadow-sm outline-none hover:bg-[#4f1fdb] focus-visible:ring-2 focus-visible:ring-[#6c47ff]/50 disabled:opacity-60';
const SOCIAL =
  'flex h-9 flex-1 items-center justify-center gap-2 rounded-md border border-neutral-300 bg-white text-[13px] font-medium text-neutral-700 outline-none hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-[#6c47ff]/40 disabled:opacity-60';

const validEmail = (email: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

function Labelled({ label, children }: { label: string; children: ReactNode }): React.JSX.Element {
  return (
    <label className='block text-left'>
      <span className='mb-1.5 block text-[13px] font-medium text-neutral-800'>{label}</span>
      {children}
    </label>
  );
}

/** Sign in and sign up: a mail address first, then the password, and for new accounts a code by email. */
export function Login({
  signup,
  navigate
}: {
  signup: boolean;
  navigate: (to: string, opts?: { replace?: boolean }) => void;
}): React.JSX.Element {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const swap = (): void => {
    setStep('email');
    setError(null);
    setPassword('');
    setCode('');
    navigate(signup ? '/login' : '/signup', { replace: true });
  };
  const done = (): void => {
    audit('User', signup ? 'Sign Up' : 'Sign In', email || 'console');
    navigate('/', { replace: true });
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
        if (!signup && !known) return "Couldn't find your account.";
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

  const title =
    step === 'code'
      ? 'Verify your email'
      : step === 'password'
        ? 'Enter your password'
        : signup
          ? 'Create your account'
          : 'Sign in to Runpod';
  const about =
    step === 'code'
      ? 'Enter the verification code sent to your email'
      : step === 'password'
        ? 'Enter the password associated with your account'
        : signup
          ? 'Welcome! Please fill in the details to get started.'
          : 'Welcome back! Please sign in to continue';

  return (
    <div className='flex h-full bg-[#f2f5fa] font-sans text-neutral-900 @container'>
      <div className='thin-scrollbar flex min-w-0 flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-8'>
        <div className='w-full max-w-[400px] shrink-0 overflow-hidden rounded-xl bg-[#f7f7f8] shadow-[0_5px_15px_rgb(0_0_0/0.08),0_15px_35px_-5px_rgb(25_28_33/0.15)] ring-1 ring-black/6'>
          <form onSubmit={submit} className='rounded-xl bg-white px-8 py-8 text-center shadow-sm @md:px-10'>
            <span className='mb-5 inline-block text-[#5d29f0]'>
              <RunpodMark size={34} />
            </span>
            <h1 className='text-[17px] font-bold'>{title}</h1>
            <p className='mt-1 text-[13px] text-neutral-500'>{about}</p>
            {step !== 'email' && (
              <button
                type='button'
                onClick={() => (setStep('email'), setError(null))}
                className='mt-1.5 inline-flex items-center gap-1.5 text-[13px] text-neutral-700 hover:underline'
              >
                {email} <Pencil size={12} className='text-[#5d29f0]' aria-label='Edit' />
              </button>
            )}

            {step === 'email' && (
              <>
                <div className='mt-6 flex gap-2'>
                  <button type='button' className={SOCIAL} disabled={busy} onClick={() => void github()}>
                    <BrandLogo brand='github' size={16} /> GitHub
                  </button>
                  <button type='button' className={SOCIAL} disabled={busy} onClick={() => void google()}>
                    <BrandLogo brand='google' size={16} /> Google
                  </button>
                </div>
                <div className='my-5 flex items-center gap-3 text-[13px] text-neutral-500'>
                  <span className='h-px flex-1 bg-neutral-200' /> or{' '}
                  <span className='h-px flex-1 bg-neutral-200' />
                </div>
              </>
            )}

            <div className={cn('grid gap-4', step !== 'email' && 'mt-6')}>
              {step === 'email' && (
                <Labelled label='Email address'>
                  <input
                    className={INPUT}
                    name='email'
                    inputMode='email'
                    autoComplete='off'
                    placeholder='Enter your email address'
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </Labelled>
              )}
              {(step === 'password' || (signup && step === 'email')) && (
                <Labelled label='Password'>
                  <input
                    className={INPUT}
                    name='password'
                    type='password'
                    autoComplete='new-password'
                    placeholder={signup ? 'Create a password' : 'Enter your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <span className='mt-1.5 block text-[11px] text-neutral-500'>
                    Simulated sign-in. Don&apos;t use a real password.
                  </span>
                </Labelled>
              )}
              {step === 'code' && (
                <Labelled label='Verification code'>
                  <input
                    className={cn(INPUT, 'h-11 text-center text-lg tracking-[0.5em] tabular-nums')}
                    name='code'
                    inputMode='numeric'
                    autoComplete='off'
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  />
                </Labelled>
              )}
              {error && (
                <p role='alert' className='text-left text-[13px] text-red-600'>
                  {error}
                </p>
              )}
              <button type='submit' className={MAIN} disabled={busy}>
                {busy ? <Spinner size={15} /> : 'Continue'}
              </button>
              {step === 'code' && (
                <div className='flex justify-between text-[13px]'>
                  <button
                    type='button'
                    className='font-medium text-[#5d29f0] hover:underline'
                    onClick={() => (
                      sendCode('runpod', { label: 'Runpod', channel: 'email', digits: 6 }),
                      setError(null)
                    )}
                  >
                    Resend code
                  </button>
                  <button
                    type='button'
                    className='font-medium text-[#5d29f0] hover:underline'
                    onClick={() => openApp('gmail')}
                  >
                    Open Gmail
                  </button>
                </div>
              )}
              {step === 'password' && (
                <button
                  type='button'
                  className='inline-flex items-center justify-center gap-1.5 text-[13px] font-medium text-[#5d29f0] hover:underline'
                  onClick={() => (setStep('email'), setError(null))}
                >
                  <ArrowLeft size={13} /> Use another method
                </button>
              )}
            </div>
          </form>
          <p className='px-8 py-4 text-center text-[13px] text-neutral-500'>
            {signup ? 'Already have an account?' : "Don't have an account?"}{' '}
            <button type='button' onClick={swap} className='font-medium text-[#5d29f0] hover:underline'>
              {signup ? 'Sign in' : 'Sign up'}
            </button>
          </p>
        </div>
      </div>
      <aside className='relative hidden w-[46%] flex-col justify-end overflow-hidden bg-[#0c0716] p-12 text-white @5xl:flex'>
        <div
          aria-hidden
          className='absolute inset-0 bg-[radial-gradient(60%_50%_at_70%_30%,rgb(109_40_217/0.75),transparent),radial-gradient(50%_40%_at_20%_80%,rgb(76_29_149/0.7),transparent)]'
        />
        <div className='relative'>
          <RunpodLogo height={34} />
          <p className='mt-6 max-w-md text-2xl leading-9 font-medium'>
            Experiment, train, fine-tune, deploy, and scale on one platform.
          </p>
        </div>
      </aside>
    </div>
  );
}
