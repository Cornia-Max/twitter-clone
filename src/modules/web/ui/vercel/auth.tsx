import { useEffect, useState } from 'react';
import { ArrowLeft, Mail } from 'lucide-react';
import { openUrl } from '@/os/api';
import { currentAccount } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { BrandLogo } from '@/ui/brand-logo';
import { hasAccount, isEmail, useSignIn } from '../shared/sign-in';
import { SERVICE } from './engine/state';
import { Button, Input, ring, TextLink } from './kit/controls';
import { Triangle } from './kit/marks';
import { Note } from './kit/surface';
import { useTheme } from './kit/theme';
import { githubAsk } from './nav';
import type { ReactNode } from 'react';

export function AuthFrame({
  children,
  corner,
  onHome
}: {
  children: ReactNode;
  corner?: ReactNode;
  onHome: () => void;
}): React.JSX.Element {
  const theme = useTheme();
  return (
    <div className={`${theme} @container flex h-full flex-col overflow-y-auto bg-(--page)`}>
      <header className='flex h-16 shrink-0 items-center justify-between px-6'>
        <button type='button' aria-label='Vercel' onClick={onHome} className={`${ring} rounded-sm`}>
          <Triangle size={20} />
        </button>
        {corner}
      </header>
      <main className='mx-auto flex w-full max-w-[368px] flex-1 flex-col justify-center px-6 pt-6 pb-20'>
        {children}
      </main>
      <footer className='flex shrink-0 justify-center gap-3 pb-6 text-xs text-(--faint)'>
        <button type='button' className={ring} onClick={() => openUrl('https://vercel.com/legal/terms')}>
          Terms
        </button>
        <button
          type='button'
          className={ring}
          onClick={() => openUrl('https://vercel.com/legal/privacy-policy')}
        >
          Privacy Policy
        </button>
      </footer>
    </div>
  );
}

export function Login({
  mode,
  onDone,
  go,
  inApp,
  next = '/',
  arrived,
  client = 'vercel'
}: {
  mode: 'login' | 'signup';
  onDone: () => void;
  go: (to: string) => void;
  inApp?: boolean;
  /** Where the player wanted to go. */
  next?: string;
  /** Just back from GitHub. */
  arrived?: boolean;
  /** v0 is entered with the same account. */
  client?: 'vercel' | 'v0';
}): React.JSX.Element {
  const [step, setStep] = useState<'choose' | 'name' | 'code'>('choose');
  const [email, setEmail] = useState(() => playerEmail()?.email ?? '');
  const [name, setName] = useState(() => playerEmail()?.name ?? '');
  const [code, setCode] = useState('');
  const auth = useSignIn({ service: SERVICE, label: 'Vercel', onDone });
  const fresh = !hasAccount(SERVICE, email);
  const onGitHub = (): boolean => {
    const account = currentAccount('github');
    return !!account?.email && account.data?.verified !== false;
  };
  const viaGitHub = (): void => {
    if (onGitHub()) return void auth.github();
    const back = `/login?${new URLSearchParams({ ...(next !== '/' && { next }), with: 'github' }).toString()}`;
    openUrl(githubAsk(client, back, !!inApp), { preferApp: inApp, newTab: inApp });
  };
  useEffect(() => {
    if (arrived && onGitHub()) void auth.github();
    // Once, on the way back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const send = (): void => {
    if (!isEmail(email)) return auth.setError('Please enter a valid email address.');
    if (mode === 'login' && fresh)
      return auth.setError('There is no Vercel account with this email address. Sign up instead.');
    if (mode === 'signup' && fresh && step === 'choose') {
      auth.setError(null);
      return setStep('name');
    }
    if (auth.sendTo(email)) setStep('code');
  };

  const error = auth.error && <Note kind='error'>{auth.error}</Note>;

  if (step === 'code')
    return (
      <AuthFrame onHome={() => go('/home')}>
        <form
          className='grid gap-4 text-center'
          onSubmit={(event) => {
            event.preventDefault();
            void auth.confirm(code, { name: name.trim() || email.split('@')[0], email: email.trim() });
          }}
        >
          <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>Verification</h1>
          <p className='text-base leading-6 text-(--soft)'>
            If you have an account, we have sent a code to <b className='font-medium text-(--ink)'>{email}</b>
            . Enter it below.
          </p>
          <Input
            size='large'
            value={code}
            inputMode='numeric'
            autoComplete='one-time-code'
            autoFocus
            maxLength={6}
            aria-label='Verification code'
            placeholder='000000'
            invalid={!!auth.error}
            className='h-12! text-center [&_input]:text-center [&_input]:text-xl [&_input]:tracking-[0.5em]'
            onChange={(event) => {
              auth.setError(null);
              setCode(event.target.value.replace(/\D/g, ''));
            }}
          />
          <Button type='submit' size='large' disabled={code.length < 6} busy={auth.busy === 'email'}>
            Continue
          </Button>
          {error}
          <div className='mt-2 flex items-center justify-between text-sm'>
            <TextLink className='inline-flex items-center gap-1' onClick={() => setStep('choose')}>
              <ArrowLeft size={14} /> Back
            </TextLink>
            <TextLink
              disabled={auth.waitSeconds > 0}
              className='disabled:text-(--faint) disabled:no-underline'
              onClick={() => auth.sendTo(email)}
            >
              {auth.waitSeconds > 0 ? `Resend code in ${auth.waitSeconds}s` : 'Resend code'}
            </TextLink>
          </div>
        </form>
      </AuthFrame>
    );

  const other = mode === 'login' ? 'signup' : 'login';
  return (
    <AuthFrame
      onHome={() => go('/home')}
      corner={
        <Button look='secondary' size='small' onClick={() => go(`/${other}`)}>
          {mode === 'login' ? 'Sign Up' : 'Log In'}
        </Button>
      }
    >
      <h1 className='mb-6 text-center text-[32px] leading-10 font-semibold tracking-[-0.04em]'>
        {mode === 'login' ? `Log in to ${client === 'v0' ? 'v0' : 'Vercel'}` : 'Create your Vercel account'}
      </h1>
      <form
        className='grid gap-4'
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        {step === 'name' && (
          <Input
            size='large'
            value={name}
            autoFocus
            autoComplete='name'
            aria-label='Your name'
            placeholder='Your Name'
            onChange={(event) => setName(event.target.value)}
          />
        )}
        <Input
          size='large'
          type='email'
          value={email}
          autoComplete='email'
          aria-label='Email address'
          placeholder='Email Address'
          invalid={!!auth.error && !isEmail(email)}
          onChange={(event) => {
            auth.setError(null);
            setEmail(event.target.value);
          }}
        />
        <Button type='submit' size='large' icon={step === 'name' && <Mail size={18} />}>
          Continue with Email
        </Button>
      </form>
      <div className='mt-4 grid gap-4 border-t border-(--edge) pt-4'>
        {error}
        <Button
          look='secondary'
          size='large'
          busy={auth.busy === 'google'}
          icon={<BrandLogo brand='google' size={20} />}
          onClick={() => void auth.google()}
        >
          Continue with Google
        </Button>
        <Button
          look='secondary'
          size='large'
          icon={<BrandLogo brand='github' size={20} mono />}
          onClick={viaGitHub}
        >
          Continue with GitHub
        </Button>
      </div>
      <p className='mt-10 text-center text-base'>
        {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
        <TextLink className='text-(--blue)' onClick={() => go(`/${other}`)}>
          {mode === 'login' ? 'Sign Up' : 'Log In'}
        </TextLink>
      </p>
    </AuthFrame>
  );
}

/** `vercel login` in a terminal waits while this page is answered. */
export function Device({
  code,
  name,
  go
}: {
  code: string;
  name: string;
  go: (to: string) => void;
}): React.JSX.Element {
  const [done, setDone] = useState(false);
  return (
    <AuthFrame onHome={() => go('/')}>
      <div className='grid gap-4 text-center'>
        <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>
          {done ? 'Congratulations!' : 'Authorize Device'}
        </h1>
        <p className='text-base leading-6 text-(--soft)'>
          {done
            ? 'You are now signed in to Vercel CLI. You can close this window and go back to your terminal.'
            : `Vercel CLI wants to use the account of ${name}. Check that your terminal shows this code.`}
        </p>
        {!done && (
          <>
            <p className='rounded-lg bg-(--card) py-4 font-[family-name:var(--mono)] text-2xl tracking-[0.2em] shadow-[0_0_0_1px_var(--edge)]'>
              {code || '----'}
            </p>
            <Button size='large' onClick={() => setDone(true)}>
              Allow
            </Button>
          </>
        )}
        <Button look='secondary' size='large' onClick={() => go('/')}>
          Go to Dashboard
        </Button>
      </div>
    </AuthFrame>
  );
}

export function Suspended({
  reason,
  final,
  since,
  onSignOut,
  go
}: {
  reason: string;
  final: boolean;
  since: number;
  onSignOut: () => void;
  go: (to: string) => void;
}): React.JSX.Element {
  return (
    <AuthFrame
      onHome={() => go('/home')}
      corner={
        <Button look='secondary' size='small' onClick={onSignOut}>
          Log Out
        </Button>
      }
    >
      <h1 className='text-[32px] leading-10 font-semibold tracking-[-0.04em]'>
        Your account has been suspended
      </h1>
      <p className='mt-4 leading-6 text-(--soft)'>{reason}</p>
      <p className='mt-3 text-sm leading-6 text-(--muted)'>
        Since {new Date(since).toLocaleDateString('en-US', { dateStyle: 'long' })}. Your projects do not
        answer visitors while the account is suspended.
        {final ? ' This decision is final.' : ''}
      </p>
      {!final && (
        <Button
          size='large'
          className='mt-6'
          onClick={() =>
            openUrl('https://mail.google.com/mail/?view=cm&to=support@vercel.com&su=Suspended%20account', {
              preferApp: true
            })
          }
        >
          Contact Support
        </Button>
      )}
    </AuthFrame>
  );
}
