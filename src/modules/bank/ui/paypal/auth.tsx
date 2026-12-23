import { useState } from 'react';
import cn from 'clsx';
import { checkCode, createAccount, sendCode, signIn } from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { getPlayer } from '@/world/player';
import { openPayPal } from '../../engine/paypal';
import { payPalMail } from '../../engine/paypal-mail';
import { isEmail } from '../../engine/people';
import { display, Input, Monogram, Pill } from './kit';

/** First the email address, then the password, or a new account with a code by text message. */
export function Auth(): React.JSX.Element {
  const me = getPlayer();
  const [mode, setMode] = useState<'login' | 'signup' | 'code'>('login');
  const [email, setEmail] = useState(playerEmail()?.email ?? '');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'email' | 'password'>('email');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const form = (action: () => void | Promise<void>) => async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    await action();
    setBusy(false);
  };
  const login = form(async () => {
    if (step === 'email') {
      if (!isEmail(email) && email.replace(/\D/g, '').length < 10)
        return setProblem('Enter your email address or mobile number.');
      setProblem(null);
      return setStep('password');
    }
    const result = await signIn('paypal', email, password);
    if (result.ok) openPayPal();
    else
      setProblem(
        result.error === 'unknown'
          ? 'We do not know this email. Check it, or sign up.'
          : 'That is not the right password. Try again.'
      );
  });
  const signUp = form(() => {
    if (!isEmail(email)) return setProblem('Enter a valid email address.');
    if (password.length < 8 || !/\d/.test(password))
      return setProblem('Use at least 8 characters with a number.');
    setProblem(null);
    sendCode('paypal', { label: 'PayPal' });
    setMode('code');
  });
  const confirm = form(async () => {
    const result = checkCode('paypal', code);
    if (result !== 'ok')
      return setProblem(
        result === 'wrong' ? 'This code is not right.' : 'This code has expired. Get a new one.'
      );
    await createAccount({
      service: 'paypal',
      displayName: me ? `${me.firstName} ${me.lastName}` : email,
      email: email.trim(),
      phone: me?.phone,
      password
    });
    openPayPal();
    payPalMail({
      subject: 'Welcome to PayPal',
      text: 'Your account is ready. Link a card or bank account to pay online and to send money to people you know.'
    });
  });
  return (
    <div className='h-full overflow-y-auto bg-white'>
      <div className='mx-auto flex min-h-full max-w-[420px] flex-col px-6 pt-14 pb-8'>
        <div className='mb-8 flex items-center justify-center gap-2'>
          <Monogram size={36} />
          <span
            className={cn(
              display,
              'text-[30px] leading-none font-extrabold tracking-[-0.04em] text-[#002992]'
            )}
          >
            PayPal
          </span>
        </div>
        {mode === 'login' && (
          <form onSubmit={login} className='space-y-4'>
            <Input
              label='Email or mobile number'
              value={email}
              onChange={(v) => (setEmail(v), setProblem(null))}
              error={step === 'email' ? problem : null}
              inputMode='email'
              autoComplete='username'
            />
            {step === 'password' && (
              <Input
                label='Password'
                type='password'
                value={password}
                onChange={(v) => (setPassword(v), setProblem(null))}
                error={problem}
                autoFocus
                autoComplete='current-password'
              />
            )}
            <Pill type='submit' disabled={busy || (step === 'password' && !password)}>
              {step === 'email' ? 'Next' : 'Log in'}
            </Pill>
            <div className='flex items-center gap-3 py-1 text-[13px] text-[#5f6166]'>
              <span className='h-px flex-1 bg-[#e9ebf1]' /> or <span className='h-px flex-1 bg-[#e9ebf1]' />
            </div>
            <Pill kind='grey' onClick={() => (setMode('signup'), setProblem(null), setPassword(''))}>
              Sign up
            </Pill>
          </form>
        )}
        {mode === 'signup' && (
          <form onSubmit={signUp} className='space-y-4'>
            <h1 className={cn(display, 'text-[26px] leading-tight font-bold tracking-[-0.02em]')}>
              Pay, send and get paid
            </h1>
            <Input
              label='Email address'
              value={email}
              onChange={(v) => (setEmail(v), setProblem(null))}
              inputMode='email'
              autoComplete='username'
            />
            <Input
              label='Create a password'
              type='password'
              value={password}
              onChange={(v) => (setPassword(v), setProblem(null))}
              error={problem}
              autoComplete='new-password'
            />
            <p className='text-[13px] text-[#5f6166]'>
              {me ? `${me.firstName} ${me.lastName}, ${me.phone}. ` : ''}We send a code to your phone to
              confirm it is you. Simulated service: do not use a password from real life.
            </p>
            <Pill type='submit' disabled={busy || !email || !password}>
              Agree and create account
            </Pill>
            <Pill kind='grey' onClick={() => (setMode('login'), setStep('email'), setProblem(null))}>
              I have an account
            </Pill>
          </form>
        )}
        {mode === 'code' && (
          <form onSubmit={confirm} className='space-y-4'>
            <h1 className={cn(display, 'text-[26px] leading-tight font-bold tracking-[-0.02em]')}>
              Enter your code
            </h1>
            <p className='text-[15px] text-[#5f6166]'>We sent a 6-digit code to {me?.phone}.</p>
            <Input
              label='6-digit code'
              value={code}
              onChange={(v) => (setCode(v.replace(/\D/g, '').slice(0, 6)), setProblem(null))}
              inputMode='numeric'
              error={problem}
              autoFocus
              autoComplete='one-time-code'
            />
            <Pill type='submit' disabled={busy || code.length !== 6}>
              Confirm
            </Pill>
            <Pill
              kind='grey'
              onClick={() => (sendCode('paypal', { label: 'PayPal' }), setCode(''), setProblem(null))}
            >
              Send a new code
            </Pill>
          </form>
        )}
        <p className='mt-auto pt-10 text-center text-[12px] text-[#5f6166]'>
          Simulated service. No real money moves here.
        </p>
      </div>
    </div>
  );
}
