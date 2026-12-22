import { useState } from 'react';
import cn from 'clsx';
import { ShieldCheck, UserRoundKey } from 'lucide-react';
import { continueWithGoogle } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import {
  createAccount,
  accountsOf,
  checkCode,
  hashPassword,
  sendCode,
  signIn,
  switchAccount,
  updateAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { playerName } from '@/world/player';
import { openMerchant, signUp } from '../../engine/account';
import { Button, Checkbox, Input, RING, Select } from '../kit/controls';
import { A, useNav } from '../kit/nav';
import { StripeWordmark } from '../kit/card-mark';
import { Wave } from '../kit/wave';
import type { ReactNode } from 'react';

const NOTE = 'Simulated sign-in. Don’t use a real password.';
const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());

function Label({ children, aside }: { children: ReactNode; aside?: ReactNode }): React.JSX.Element {
  return (
    <span className='mb-3 flex justify-between text-[14px] leading-5 font-medium text-[#3c4f69]'>
      {children}
      {aside}
    </span>
  );
}

const Alert = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <p role='alert' className='mt-2 text-[13px] leading-[18px] text-[#c0123c]'>
    {children}
  </p>
);

function Or({ children }: { children: string }): React.JSX.Element {
  return (
    <div className='my-[18px] flex items-center gap-2.5 text-[12px] leading-3 font-medium text-[#3c4f69]'>
      <span className='h-px flex-1 bg-[#d4dee9]' />
      {children}
      <span className='h-px flex-1 bg-[#d4dee9]' />
    </div>
  );
}

const Provider = ({
  icon,
  children,
  onClick
}: {
  icon: ReactNode;
  children: string;
  onClick: () => void;
}): React.JSX.Element => (
  <button
    type='button'
    onClick={onClick}
    className={cn(
      'mb-2 flex h-[42px] w-full items-center justify-center gap-2 rounded-md bg-white text-[16px] font-medium text-[#273951] shadow-[0_0_0_1px_#d4dee9] hover:bg-[#f7f8fa]',
      RING
    )}
  >
    {icon}
    {children}
  </button>
);

/** White card over the ribbon. */
function Scene({ children, footer }: { children: ReactNode; footer?: ReactNode }): React.JSX.Element {
  return (
    <div className='light @container h-full overflow-y-auto bg-white font-sans'>
      <div className='relative flex min-h-full flex-col overflow-hidden'>
        <Wave className='pointer-events-none absolute inset-0 h-[900px] w-full' />
        <header className='relative flex h-[77px] shrink-0 items-center border-b border-[#1a2c44]/10 px-6 @3xl:px-11'>
          <A to='https://stripe.com/' className='rounded'>
            <StripeWordmark color='#0a2540' />
          </A>
        </header>
        <div className='relative mx-3 flex-1 border-x border-[#1a2c44]/10 px-3 pt-8 pb-10 @3xl:mx-[26px] @3xl:pt-[61px]'>
          <div className='mx-auto w-full max-w-[540px] rounded-xl bg-white p-1.5 shadow-[0_15px_35px_#30313d30,0_5px_15px_#0000001c]'>
            <div className='px-5 pt-9 pb-9 @xl:px-[58px] @xl:pt-[46px] @xl:pb-[42px]'>{children}</div>
            {footer && (
              <div className='grid h-16 place-items-center rounded-md border border-[#ecf1f6] bg-[#f5f5f5]/40 px-4 text-[13px] font-light text-[#414552]'>
                {footer}
              </div>
            )}
          </div>
        </div>
        <footer className='relative flex gap-4 px-11 pb-5 text-[14px] font-light text-[#273951]'>
          <A to='https://stripe.com/' className='hover:underline'>
            © Stripe
          </A>
          <A to='https://stripe.com/privacy' className='hover:underline'>
            Privacy &amp; terms
          </A>
        </footer>
      </div>
    </div>
  );
}

const Title = ({ children }: { children: ReactNode }): React.JSX.Element => (
  <h1 className='mb-5 text-[22px] leading-9 font-medium tracking-[-0.2px] text-[#3c4257]'>{children}</h1>
);

async function viaGoogle(go: ReturnType<typeof useNav>['go']): Promise<void> {
  const google = await continueWithGoogle({ service: 'stripe', appName: 'Stripe' });
  if (!google) return;
  const known = accountsOf('stripe').find((a) => a.email?.toLowerCase() === google.email.toLowerCase());
  if (known) switchAccount(known.id);
  else {
    await createAccount({ service: 'stripe', displayName: google.name, email: google.email, via: 'google' });
    openMerchant({ email: google.email, name: google.name });
  }
  go('/dashboard', { replace: true });
}

export function Login(): React.JSX.Element {
  const { go, path } = useNav();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState<{ field: 'email' | 'password' | 'form'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sso, setSso] = useState(false);

  const submit = async (): Promise<void> => {
    if (sso)
      return setError(
        isEmail(email)
          ? { field: 'email', text: `Single sign-on isn’t set up for ${email.trim().split('@')[1]}.` }
          : { field: 'email', text: 'Enter a valid email address.' }
      );
    setBusy(true);
    const result = await signIn('stripe', email, password);
    setBusy(false);
    if (!result.ok) return setError({ field: 'password', text: 'Incorrect email or password.' });
    if (path === '/' || path.startsWith('/login')) go('/dashboard', { replace: true });
  };

  return (
    <Scene
      footer={
        <span>
          New to Stripe?{' '}
          <A to='/register' className='font-medium text-[#533afd]'>
            Create account
          </A>
        </span>
      }
    >
      <Title>{sso ? 'Sign in with SSO' : 'Sign in to your account'}</Title>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <label className='mb-5 block'>
          <Label>Email</Label>
          <Input
            autoFocus
            type='email'
            name='email'
            autoComplete='username'
            value={email}
            onChange={(v) => (setEmail(v), setError(null))}
            className='h-11 px-3 font-semibold'
            invalid={error?.field === 'email'}
          />
          {error?.field === 'email' && <Alert>{error.text}</Alert>}
        </label>
        {!sso && (
          <>
            <label className='block'>
              <Label
                aside={
                  <A to={`/reset?email=${encodeURIComponent(email)}`} className='text-[#635bff]'>
                    Forgot your password?
                  </A>
                }
              >
                Password
              </Label>
              <Input
                type='password'
                name='password'
                value={password}
                onChange={(v) => (setPassword(v), setError(null))}
                className='h-11 px-3 font-semibold'
                invalid={error?.field === 'password'}
              />
              {error?.field === 'password' && <Alert>{error.text}</Alert>}
            </label>
            <p className='mt-1.5 text-[12px] text-[#6a7383]'>{NOTE}</p>
            <Checkbox
              checked={remember}
              onChange={setRemember}
              label='Remember me on this device'
              className='mt-3 mb-3.5 font-medium text-[#1a2c44]'
            />
          </>
        )}
        <Button
          type='submit'
          kind='primary'
          size='large'
          busy={busy}
          disabled={!email || (!sso && !password)}
          className='w-full'
        >
          {sso ? 'Continue' : 'Sign in'}
        </Button>
        {error?.field === 'form' && <Alert>{error.text}</Alert>}
      </form>
      <Or>Or sign in with</Or>
      <Provider icon={<BrandLogo brand='google' size={14} />} onClick={() => void viaGoogle(go)}>
        Google
      </Provider>
      <Provider
        icon={<UserRoundKey size={17} className='text-[#675dff]' />}
        onClick={() =>
          setError({
            field: 'form',
            text: 'No passkey for dashboard.stripe.com is saved on this device. Sign in with your password.'
          })
        }
      >
        Passkey
      </Provider>
      <Provider
        icon={<ShieldCheck size={17} className='text-[#675dff]' />}
        onClick={() => (setSso(!sso), setError(null))}
      >
        {sso ? 'Email and password' : 'SSO'}
      </Provider>
    </Scene>
  );
}

/** A made-up dashboard, out of focus, as behind the real sign-up form. */
function Backdrop(): React.JSX.Element {
  const block = (x: number, y: number, w: number, h: number, colour = '#8a94a6'): React.JSX.Element => (
    <span
      key={`${x}-${y}`}
      className='absolute rounded'
      style={{ left: x, top: y, width: w, height: h, background: colour }}
    />
  );
  return (
    <div aria-hidden className='absolute inset-0 -z-10 overflow-hidden bg-[#d3d8e0]'>
      <div className='h-full w-[1280px] opacity-50 blur-[5px]'>
        {block(20, 18, 26, 24, '#a9aefa')}
        {block(52, 24, 98, 12)}
        {[96, 126, 156, 186, 216, 300, 330, 360, 390].map((y, i) =>
          block(26, y - 7, i % 2 ? 90 : 74, 12, i ? '#8a94a6' : '#8f8cff')
        )}
        {block(280, 14, 560, 34, '#c6d0da')}
        {block(1220, 20, 20, 20, '#675dff')}
        {block(280, 98, 78, 22, '#5d6679')}
        {block(280, 368, 360, 4, '#675dff')}
        {block(963, 204, 80, 16)}
        {block(963, 358, 80, 16)}
        {block(280, 440, 180, 24, '#5d6679')}
        {block(280, 544, 140, 16, '#675dff')}
        {block(620, 640, 280, 3, '#675dff')}
        {block(963, 640, 280, 3, '#675dff')}
      </div>
    </div>
  );
}

const COUNTRIES = ['United States', 'Canada', 'United Kingdom', 'Germany', 'France', 'Australia'] as const;

export function Register(): React.JSX.Element {
  const { go, path } = useNav();
  const [email, setEmail] = useState(playerEmail()?.email ?? '');
  const [name, setName] = useState(playerName());
  const [password, setPassword] = useState('');
  const [country, setCountry] = useState<(typeof COUNTRIES)[number]>('United States');
  const [error, setError] = useState<{ field: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (): Promise<void> => {
    if (!isEmail(email)) return setError({ field: 'email', text: 'Enter a valid email address.' });
    if (accountsOf('stripe').some((a) => a.email?.toLowerCase() === email.trim().toLowerCase()))
      return setError({
        field: 'email',
        text: 'An account with this email already exists. Sign in instead.'
      });
    if (password.length < 10)
      return setError({ field: 'password', text: 'Your password must be at least 10 characters long.' });
    if (country !== 'United States')
      return setError({
        field: 'country',
        text: 'Payouts need a bank account in the same country. Your bank accounts are in the United States.'
      });
    setBusy(true);
    await signUp({ email: email.trim(), name: name.trim(), password, country: 'US' });
    go(path.startsWith('/register/atlas') ? '/atlas' : '/dashboard', { replace: true });
  };
  const text = 'text-[14px] leading-5 font-medium text-[#1a1b25]';
  return (
    <div className='light @container h-full overflow-y-auto font-sans'>
      <div className='relative isolate flex min-h-full flex-col items-center px-3 pt-8 pb-6 @3xl:pt-[123px]'>
        <Backdrop />
        <form
          className='w-full max-w-[540px] rounded-lg bg-white px-5 pt-9 pb-7 shadow-[0_15px_35px_#30313d40] @xl:px-12 @xl:pt-[48px]'
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <h1 className='mb-4 text-[26px] leading-9 font-medium text-[#414552]'>
            Create your Stripe account
          </h1>
          <label className='mb-3 block'>
            <span className={cn(text, 'mb-1.5 block')}>Email</span>
            <Input
              autoFocus
              type='email'
              value={email}
              onChange={(v) => (setEmail(v), setError(null))}
              invalid={error?.field === 'email'}
              className='h-11 px-3'
            />
            {error?.field === 'email' && <Alert>{error.text}</Alert>}
          </label>
          <label className='mb-3 block'>
            <span className={cn(text, 'mb-1.5 block')}>Full name</span>
            <Input value={name} onChange={setName} className='h-11 px-3' />
          </label>
          <label className='mb-3 block'>
            <span className={cn(text, 'mb-1.5 block')}>Password</span>
            <Input
              type='password'
              autoComplete='new-password'
              value={password}
              onChange={(v) => (setPassword(v), setError(null))}
              invalid={error?.field === 'password'}
              className='h-11 px-3'
            />
            {error?.field === 'password' ? (
              <Alert>{error.text}</Alert>
            ) : (
              <span className='mt-1.5 block text-[12px] text-[#6a7383]'>{NOTE}</span>
            )}
          </label>
          <label className='mb-6 block'>
            <span className={cn(text, 'mb-1.5 block')}>Country</span>
            <Select
              value={country}
              onChange={(v) => (setCountry(v), setError(null))}
              options={COUNTRIES}
              className='h-11 px-3'
            />
            {error?.field === 'country' && <Alert>{error.text}</Alert>}
          </label>
          <Button
            type='submit'
            kind='primary'
            busy={busy}
            disabled={!email || !name.trim() || !password}
            className='h-[38px] w-full text-[16px]'
          >
            Create account
          </Button>
          <Or>Or sign up with</Or>
          <Provider icon={<BrandLogo brand='google' size={14} />} onClick={() => void viaGoogle(go)}>
            Google
          </Provider>
          <p className='mt-6 text-center text-[13px] text-[#414552]'>
            Already have an account?{' '}
            <A to='/login' className='font-medium text-[#533afd]'>
              Sign in
            </A>
          </p>
        </form>
        <footer className='mt-6 flex gap-5 self-end pr-4 text-[14px] text-[#414552] @3xl:pr-16'>
          <A to='https://stripe.com/' className='hover:underline'>
            © Stripe
          </A>
          <A to='https://stripe.com/privacy' className='hover:underline'>
            Privacy &amp; terms
          </A>
        </footer>
      </div>
    </div>
  );
}

export function ResetPassword(): React.JSX.Element {
  const { go, path } = useNav();
  const [email, setEmail] = useState(new URLSearchParams(path.split('?')[1]).get('email') ?? '');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const account = accountsOf('stripe').find((a) => a.email?.toLowerCase() === email.trim().toLowerCase());

  const submit = async (): Promise<void> => {
    if (!sent) {
      if (!isEmail(email)) return setError('Enter a valid email address.');
      if (account) sendCode('stripe', { label: 'Stripe', channel: 'email' });
      setError('');
      return setSent(true);
    }
    const result = checkCode('stripe', code);
    if (result !== 'ok')
      return setError(
        result === 'wrong' ? 'That code is not correct.' : 'This code has expired. Request a new one.'
      );
    if (password.length < 10) return setError('Your password must be at least 10 characters long.');
    if (!account) return;
    updateAccount(account.id, { passwordHash: await hashPassword(password, account.id) });
    switchAccount(account.id);
    go('/dashboard', { replace: true });
  };
  return (
    <Scene
      footer={
        <A to='/login' className='font-medium text-[#533afd]'>
          Return to sign in
        </A>
      }
    >
      <Title>{sent ? 'Check your email' : 'Reset your password'}</Title>
      <p className='mb-5 text-[14px] leading-5 text-[#3c4f69]'>
        {sent
          ? `If an account exists for ${email}, we sent a code to it. Enter the code and choose a new password.`
          : 'Enter the email address associated with your account, and we’ll send you a code to reset your password.'}
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {!sent ? (
          <label className='mb-5 block'>
            <Label>Email</Label>
            <Input
              autoFocus
              type='email'
              value={email}
              onChange={(v) => (setEmail(v), setError(''))}
              className='h-11 px-3'
            />
          </label>
        ) : (
          <>
            <label className='mb-4 block'>
              <Label>Code</Label>
              <Input
                autoFocus
                inputMode='numeric'
                maxLength={6}
                value={code}
                onChange={(v) => (setCode(v), setError(''))}
                className='h-11 px-3 tracking-[0.3em]'
              />
            </label>
            <label className='mb-5 block'>
              <Label>New password</Label>
              <Input
                type='password'
                autoComplete='new-password'
                value={password}
                onChange={(v) => (setPassword(v), setError(''))}
                className='h-11 px-3'
              />
              <span className='mt-1.5 block text-[12px] text-[#6a7383]'>{NOTE}</span>
            </label>
          </>
        )}
        {error && <Alert>{error}</Alert>}
        <Button
          type='submit'
          kind='primary'
          size='large'
          className='mt-4 w-full'
          disabled={!email || (sent && (!code || !password))}
        >
          Continue
        </Button>
      </form>
    </Scene>
  );
}
