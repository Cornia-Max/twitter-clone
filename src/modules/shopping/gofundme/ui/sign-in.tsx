import { useState } from 'react';
import cn from 'clsx';
import { continueWithGoogle } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import {
  accountsOf,
  checkCode,
  createAccount,
  sendCode,
  setPassword,
  signIn,
  switchAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import css from './gofundme.module.css';
import { Button, Field, Problem, TextButton } from './kit';
import { Icon } from './icons';
import { GoFundMeLogo } from './logo';
import { useSite } from './site';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';

const SMALL = 'Simulated sign-in. Don’t use a real password.';
const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
const known = (email: string): SimAccount | undefined =>
  accountsOf('gofundme').find((account) => account.email?.toLowerCase() === email.trim().toLowerCase());
const send = (): void => sendCode('gofundme', { label: 'GoFundMe', channel: 'email' });

function Frame({
  title,
  text,
  back,
  children
}: {
  title: string;
  text?: ReactNode;
  back: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const { go } = useSite();
  return (
    <div className='min-h-full bg-white @2xl:bg-[#f5f5f5] @2xl:py-10'>
      <div className='mx-auto max-w-[520px] bg-white px-6 pt-3 pb-10 @2xl:rounded-[40px] @2xl:px-12 @2xl:py-10'>
        <div className='relative mb-8 flex h-11 items-center'>
          <button
            type='button'
            aria-label='Back'
            onClick={back}
            className='-ml-3 grid size-11 place-items-center rounded-full hover:bg-[#f5f5f5]'
          >
            <Icon name='chevron-left' size={16} />
          </button>
          <button
            type='button'
            aria-label='GoFundMe home'
            onClick={() => go('/')}
            className='absolute left-1/2 -translate-x-1/2'
          >
            <GoFundMeLogo className='h-[36px]' />
          </button>
        </div>
        <h1 className={cn(css.display, 'text-center text-[32px] leading-9')}>{title}</h1>
        {text && <p className='mt-2 text-center text-[#6f6f6f]'>{text}</p>}
        <div className='mt-7'>{children}</div>
      </div>
    </div>
  );
}

type Step = 'email' | 'password' | 'register' | 'verify' | 'reset' | 'new';

export function SignIn(): React.JSX.Element {
  const { params, go, back } = useSite();
  const to = params.get('to') ?? '/';
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState(() => accountsOf('gofundme')[0]?.email ?? playerEmail()?.email ?? '');
  const [name, setName] = useState(playerName);
  const [password, setText] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = (): void => go(to.startsWith('/') ? to : '/', { replace: true });
  const move = (next: Step): void => {
    setError(null);
    setCode('');
    if (next !== 'verify') setText('');
    setStep(next);
  };

  const google = async (): Promise<void> => {
    const who = await continueWithGoogle({ service: 'gofundme', appName: 'GoFundMe' });
    if (!who) return;
    const mine = known(who.email);
    if (mine) switchAccount(mine.id);
    else
      await createAccount({
        service: 'gofundme',
        displayName: who.name,
        email: who.email,
        avatarUrl: who.avatarUrl,
        via: 'google'
      });
    done();
  };

  const passwordField = (label: string): React.JSX.Element => (
    <Field
      label={label}
      type='password'
      autoComplete='off'
      autoFocus
      value={password}
      hint={SMALL}
      error={error}
      onChange={(event) => setText(event.target.value)}
    />
  );
  const enter = (): void => {
    if (!password) return setError('Enter your password.');
    setBusy(true);
    void signIn('gofundme', email, password)
      .then((result) => (result.ok ? done() : setError('The password is not right.')))
      .finally(() => setBusy(false));
  };
  const check = (then: () => void): void => {
    const result = checkCode('gofundme', code);
    if (result === 'ok') return then();
    setError(
      result === 'wrong'
        ? 'That code isn’t right. Check it and try again.'
        : 'This code has expired. Send a new one.'
    );
  };
  const codeForm = (then: () => void): React.JSX.Element => (
    <form
      noValidate
      className='space-y-4'
      onSubmit={(event) => {
        event.preventDefault();
        check(then);
      }}
    >
      <Field
        label='6-digit code'
        inputMode='numeric'
        autoComplete='off'
        autoFocus
        maxLength={7}
        value={code}
        error={error}
        onChange={(event) => setCode(event.target.value)}
      />
      <Button type='submit' className='w-full' busy={busy}>
        Continue
      </Button>
      <p className='text-center'>
        <TextButton onClick={() => (send(), setError('We sent you a new code.'))}>Resend code</TextButton>
      </p>
    </form>
  );

  if (step === 'email')
    return (
      <Frame title='Welcome' text='Log in to GoFundMe or sign up to continue' back={back}>
        <Button tone='white' className='w-full' onClick={() => void google()}>
          <BrandLogo brand='google' size={20} /> Continue with Google
        </Button>
        <p className='my-5 flex items-center gap-4 text-[14px] text-[#6f6f6f] before:h-px before:flex-1 before:bg-[#d8d8d8] after:h-px after:flex-1 after:bg-[#d8d8d8]'>
          or
        </p>
        <form
          noValidate
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            if (!isEmail(email)) return setError('Enter a valid email address.');
            move(known(email) ? 'password' : 'register');
          }}
        >
          <Field
            label='Email address'
            type='email'
            autoComplete='off'
            value={email}
            error={error}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button type='submit' className='w-full'>
            Continue
          </Button>
        </form>
      </Frame>
    );

  if (step === 'password')
    return (
      <Frame title='Welcome back' text={email} back={() => move('email')}>
        <form
          noValidate
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            enter();
          }}
        >
          {passwordField('Password')}
          <Button type='submit' className='w-full' busy={busy}>
            Sign in
          </Button>
          <p className='text-center'>
            <TextButton onClick={() => (send(), move('reset'))}>Forgot your password?</TextButton>
          </p>
        </form>
      </Frame>
    );

  if (step === 'reset')
    return (
      <Frame title='Check your email' text={`We sent a code to ${email}.`} back={() => move('password')}>
        {codeForm(() => move('new'))}
      </Frame>
    );

  if (step === 'new')
    return (
      <Frame title='Choose a new password' back={() => move('email')}>
        <form
          noValidate
          className='space-y-4'
          onSubmit={(event) => {
            event.preventDefault();
            const account = known(email);
            if (password.length < 8) return setError('Use at least 8 characters.');
            if (!account) return move('email');
            setBusy(true);
            void setPassword(account.id, password)
              .then(() => switchAccount(account.id))
              .then(done)
              .finally(() => setBusy(false));
          }}
        >
          {passwordField('New password')}
          <Button type='submit' className='w-full' busy={busy}>
            Save and sign in
          </Button>
        </form>
      </Frame>
    );

  if (step === 'verify')
    return (
      <Frame
        title='Verify your email'
        text={`Enter the code we sent to ${email}.`}
        back={() => move('register')}
      >
        {codeForm(() => {
          setBusy(true);
          void createAccount({
            service: 'gofundme',
            displayName: name.trim(),
            email: email.trim().toLowerCase(),
            password
          }).then(done);
        })}
      </Frame>
    );

  return (
    <Frame title='Create your account' text={email} back={() => move('email')}>
      <form
        noValidate
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim().length < 2) return setError('Enter your name.');
          if (password.length < 8) return setError('Use a password with at least 8 characters.');
          send();
          move('verify');
        }}
      >
        <Field
          label='Full name'
          value={name}
          autoComplete='off'
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
        />
        <Field
          label='Password'
          type='password'
          autoComplete='off'
          value={password}
          hint={SMALL}
          onChange={(event) => setText(event.target.value)}
        />
        {error && <Problem>{error}</Problem>}
        <Button type='submit' className='w-full'>
          Create account
        </Button>
        <p className='text-center text-[13px] leading-[19px] text-[#6f6f6f]'>
          By continuing, you agree to GoFundMe’s Terms and Privacy Notice.
        </p>
      </form>
    </Frame>
  );
}

/** What a page shows to somebody who is not signed in. */
export function NeedsSignIn({ children }: { children: ReactNode }): React.JSX.Element {
  const { path, go } = useSite();
  const signedIn = accountsOf('gofundme').length > 0;
  return (
    <div className='px-6 py-20 text-center'>
      <h1 className={cn(css.display, 'text-[32px] leading-9')}>Sign in to see this page</h1>
      <p className='mx-auto mt-2 max-w-[380px] text-[#6f6f6f]'>{children}</p>
      <Button className='mt-6' onClick={() => go(`/signin?to=${encodeURIComponent(path)}`)}>
        {signedIn ? 'Sign in' : 'Sign in or sign up'}
      </Button>
    </div>
  );
}
