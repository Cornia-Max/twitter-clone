import { useState } from 'react';
import cn from 'clsx';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { continueWithGoogle } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { createAccount, currentAccount, signIn, useAccount } from '@/world/accounts';
import type { ReactNode } from 'react';

export const SERVICE = 'acquire';
export const useAcquirer = (): ReturnType<typeof useAccount> => useAccount(SERVICE);

export const Logo = ({ site }: { site?: boolean }): React.JSX.Element => (
  <span className='flex items-center gap-1 text-[#25224a]' aria-label='Acquire'>
    <svg viewBox='0 0 60 46' width={30} height={23} aria-hidden>
      <path
        d='M7 37 26 7.500a5 5 0 0 1 8 0L53 37'
        fill='none'
        stroke='#3e50f7'
        strokeWidth={13}
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <circle cx={30} cy={38} r={7.5} fill='#3e50f7' />
    </svg>
    <span className='relative -top-px text-[23px] leading-6 font-bold tracking-[-0.7px]'>
      acquire{site && <span className='text-[11px] font-medium tracking-[-0.3px]'>.com</span>}
    </span>
  </span>
);

const Dotted = (): React.JSX.Element => (
  <span className='h-0 flex-1 border-t border-dotted border-[#8b8798]' />
);

function Third({
  brand,
  text,
  onClick
}: {
  brand: string;
  text: string;
  onClick: () => void;
}): React.JSX.Element {
  return (
    <button
      type='button'
      onClick={onClick}
      className='relative h-[34px] w-full rounded-[9px] border border-[#bfbcc6] bg-white text-[11px] font-semibold text-[#25224a] hover:bg-[#f7f8ff]'
    >
      <span className='absolute top-1/2 left-2 -translate-y-1/2'>
        <BrandLogo brand={brand} size={17} />
      </span>
      {text}
    </button>
  );
}

export function Entry({
  mode,
  go
}: {
  mode: 'signin' | 'signup';
  go: (path: string) => void;
}): React.JSX.Element {
  const isNew = mode === 'signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const [message, setMessage] = useState('');
  const [reset, setReset] = useState(false);
  const ready = /^\S+@\S+\.\S+$/.test(email) && password.length >= 8 && (!isNew || name.trim().length > 1);

  const submit = async (): Promise<void> => {
    if (isNew) {
      try {
        await createAccount({ service: SERVICE, displayName: name.trim(), email, password });
        go('/');
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'This account could not be created.');
      }
      return;
    }
    const result = await signIn(SERVICE, email, password);
    if (result.ok) go('/');
    else
      setMessage(
        result.error === 'unknown'
          ? 'There is no account with this email.'
          : 'The email or the password is wrong.'
      );
  };
  /** Somebody who comes with an identity from elsewhere has an account at once. */
  const enter = async (
    via: 'google' | 'linkedin',
    displayName: string,
    address: string,
    avatarUrl?: string
  ): Promise<void> => {
    const result = await signIn(SERVICE, address, '');
    if (!result.ok && result.error === 'password')
      return setMessage('This email uses a password. Enter it below.');
    if (!result.ok) await createAccount({ service: SERVICE, displayName, email: address, avatarUrl, via });
    go('/');
  };
  const linkedin = async (): Promise<void> => {
    const profile = currentAccount('linkedin');
    if (!profile?.email) return setMessage('You are not signed in to LinkedIn in this browser.');
    await enter('linkedin', profile.displayName, profile.email, profile.avatarUrl);
  };
  const google = async (): Promise<void> => {
    const chosen = await continueWithGoogle({ service: SERVICE, appName: 'Acquire.com' });
    if (!chosen) return;
    await enter('google', chosen.name, chosen.email, chosen.avatarUrl);
  };

  return (
    <div
      className='min-h-full bg-white text-[#7f798d]'
      style={{ fontFamily: '"Roboto Flex Variable", Roboto, sans-serif' }}
    >
      <header
        className='flex h-16 items-center border-b border-[#bfbcc6] px-6 @3xl:px-16'
        style={{ fontFamily: '"Google Sans Flex Variable", sans-serif' }}
      >
        <button type='button' onClick={() => go('/')}>
          <Logo />
        </button>
      </header>
      <form
        className='mx-auto w-full max-w-[489px] px-6 pt-5 pb-16'
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) void submit();
        }}
      >
        <h1 className='text-center text-[25px] leading-9 font-black text-[#25224a]'>
          {isNew ? 'Create your account' : 'Welcome back'}
        </h1>
        <div className='mt-[42px]'>
          <div className='mb-2'>
            <Third
              brand='linkedin'
              text={isNew ? 'Sign up with LinkedIn' : 'Sign in with LinkedIn'}
              onClick={() => void linkedin()}
            />
          </div>
          <Third
            brand='google'
            text={isNew ? 'Sign up with Google' : 'Sign in with Google'}
            onClick={() => void google()}
          />
        </div>
        <div className='my-[50px] flex items-center gap-2.5 text-[11px]'>
          <Dotted />
          Or
          <Dotted />
        </div>
        {isNew && (
          <Line label='Full name'>
            <Input
              name='name'
              autoComplete='off'
              placeholder='Richard Hendricks'
              value={name}
              onChange={setName}
            />
          </Line>
        )}
        <Line label='Email'>
          <Input
            name='email'
            type='email'
            placeholder='richard@piedpiper.com'
            value={email}
            onChange={setEmail}
          />
        </Line>
        <Line label='Password'>
          <span className='relative block'>
            <Input
              name='password'
              type={shown ? 'text' : 'password'}
              placeholder='********'
              value={password}
              onChange={setPassword}
            />
            <button
              type='button'
              aria-label={shown ? 'Hide password' : 'Show password'}
              onClick={() => setShown(!shown)}
              className='absolute inset-y-0 right-0 grid w-10 place-items-center text-[#a5a1b0]'
            >
              {shown ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
          </span>
        </Line>
        {isNew ? (
          <p className='-mt-7 text-[11px] font-medium'>At least 8 characters.</p>
        ) : (
          <p className='-mt-7 text-[11px] font-medium'>
            Forgot your password?{' '}
            <button
              type='button'
              className='ml-0.5 font-semibold text-[#3e50f7]'
              onClick={() => setReset(true)}
            >
              Reset
            </button>
          </p>
        )}
        {reset && (
          <p className='mt-3 text-[12px] leading-[18px]'>
            If your account was made with Google, use the Google button. Otherwise make a new one with another
            email.
          </p>
        )}
        {message && (
          <p role='alert' className='mt-4 text-[13px] leading-[18px] text-[#c5303c]'>
            {message}
          </p>
        )}
        <button
          type='submit'
          disabled={!ready}
          className={cn(
            'mt-[46px] flex h-[41px] w-full items-center justify-center gap-3 rounded-[0_9px_9px_9px] text-[12px] font-semibold text-white',
            ready ? 'bg-[#25224a]' : 'bg-[#bfbcc6]'
          )}
        >
          {isNew ? 'Create account' : 'Log in'}
          <ArrowRight size={14} className='text-[#a6f59b]' />
        </button>
        <p className='mt-3 text-[11px]'>Simulated sign-in. Don’t use a real password.</p>
        <div className='mt-6 mb-5 flex'>
          <Dotted />
        </div>
        <p className='text-[11px] font-medium'>
          {isNew ? 'Already have an account?' : 'Don’t have an account?'}{' '}
          <button
            type='button'
            onClick={() => {
              setMessage('');
              go(isNew ? '/signin' : '/signup');
            }}
            className='ml-0.5 font-semibold text-[#3e50f7]'
          >
            {isNew ? 'Log in' : 'Sign up'}
          </button>
        </p>
      </form>
    </div>
  );
}

const Line = ({ label, children }: { label: string; children: ReactNode }): React.JSX.Element => (
  <label className='mb-[35px] block'>
    <span className='mb-2.5 block text-[11px] leading-[14px] font-medium'>{label}</span>
    {children}
  </label>
);
const Input = ({
  onChange,
  ...rest
}: {
  name: string;
  type?: string;
  placeholder: string;
  value: string;
  autoComplete?: string;
  onChange: (v: string) => void;
}): React.JSX.Element => (
  <input
    autoComplete='new-password'
    {...rest}
    onChange={(e) => onChange(e.target.value)}
    className='h-[42px] w-full rounded-[9px] border border-dotted border-[#8b8798] bg-white px-[11px] text-[12px] text-[#25224a] outline-none placeholder:text-[#7f798d] focus:border-solid focus:border-[#3e50f7]'
  />
);
