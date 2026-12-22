import { useState } from 'react';
import {
  accountsOf,
  checkCode,
  hashPassword,
  sendCode,
  setPassword as storePassword,
  switchAccount
} from '@/world/accounts';
import { useMyAccounts } from '../../../engine';
import {
  AvatarImage,
  FAKE_PASSWORD,
  Field,
  Frame,
  GoogleButton,
  Or,
  Title,
  to,
  useActions,
  useNav,
  XButton
} from '../../../ui';

type Step = 'who' | 'password' | 'code' | 'forgot' | 'reset';

/** Sign in: who, password, and the second factor or a new password when it is needed. */
export default function Login(): React.JSX.Element {
  const { navigate, close } = useNav();
  const { toast } = useActions();
  const [wanted, setWanted] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step>('who');
  const [error, setError] = useState<string>();
  const known = useMyAccounts();
  const identifier = wanted.trim().toLowerCase().replace(/^@/, '');
  const digits = identifier.replace(/\D/g, '');
  const account = accountsOf('x').find(
    (a) =>
      [a.email, a.username].some((v) => v?.toLowerCase() === identifier) ||
      (digits.length >= 10 && a.phone?.replace(/\D/g, '').endsWith(digits.slice(-10)))
  );
  const go = (next: Step): void => {
    setError(undefined);
    setCode('');
    setStep(next);
  };
  const send = (who = account): void =>
    sendCode('x', { label: 'X', channel: who?.email && !who.phone ? 'email' : 'sms' });
  const enter = (who = account): void => {
    if (!who) return;
    switchAccount(who.id);
    toast(`Welcome back, @${who.username}`);
    navigate(to.home, { replace: true });
  };
  /** Accounts made with Google have no password to ask for. */
  const proceed = (who = account): void => {
    if (who?.passwordHash) return go('password');
    if (!who?.twoFactor) return enter(who);
    send(who);
    go('code');
  };

  const next = async (): Promise<void> => {
    if (!account) return setError('Sorry, we could not find your account.');
    if (step === 'who') return proceed();
    if (step === 'password') {
      if ((await hashPassword(password, account.id)) !== account.passwordHash)
        return setError('Wrong password!');
      setPassword('');
      if (!account.twoFactor) return enter();
      send();
      return go('code');
    }
    if (step === 'code' || step === 'forgot') {
      const result = checkCode('x', code);
      if (result !== 'ok')
        return setError(
          result === 'wrong' ? 'Incorrect. Please try again.' : 'This code has expired. Request a new one.'
        );
      return step === 'code' ? enter() : go('reset');
    }
    if (password.length < 8)
      return setError('Your password needs to be at least 8 characters. Please enter a longer one.');
    await storePassword(account.id, password);
    setPassword('');
    enter();
  };
  const asksCode = step === 'code' || step === 'forgot';
  return (
    <Frame
      back={step !== 'who'}
      onBack={() => (step === 'who' ? close() : go('who'))}
      onSubmit={() => void next()}
      footer={
        <>
          <XButton
            size='xl'
            className='w-full'
            type='submit'
            disabled={step === 'who' ? !wanted.trim() : asksCode ? code.length < 6 : !password}
          >
            {step === 'who' || step === 'forgot' ? 'Next' : step === 'reset' ? 'Change password' : 'Log in'}
          </XButton>
          {step === 'who' && (
            <p className='mt-6 text-(--x-dim)'>
              Don’t have an account?{' '}
              <button
                type='button'
                className='text-(--x-accent) hover:underline'
                onClick={() => navigate(to.signup)}
              >
                Sign up
              </button>
            </p>
          )}
        </>
      }
    >
      {step === 'who' && (
        <>
          <Title>Sign in to X</Title>
          <div className='mt-6 flex flex-col gap-4'>
            <GoogleButton label='Sign in with Google' />
            <Or />
            <Field
              label='Phone, email, or username'
              value={wanted}
              onText={(text) => {
                setWanted(text);
                setError(undefined);
              }}
              autoComplete='off'
              autoCapitalize='none'
              error={error}
            />
            {known.length > 0 && (
              <div className='flex flex-col gap-1'>
                {known.map((item) => (
                  <button
                    key={item.id}
                    type='button'
                    className='flex items-center gap-3 rounded-full p-2 text-left transition-colors hover:bg-(--x-press)'
                    onClick={() => {
                      setWanted(item.handle);
                      proceed(accountsOf('x').find(({ id }) => id === item.id));
                    }}
                  >
                    <AvatarImage account={item} size={32} />
                    <span className='min-w-0'>
                      <b className='block truncate'>{item.name}</b>
                      <span className='block truncate text-(--x-dim)'>@{item.handle}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
      {step === 'password' && (
        <>
          <Title>Enter your password</Title>
          <p className='mt-6 rounded-[4px] bg-(--x-card) px-2 py-2 text-(--x-dim)'>
            <span className='block text-[13px]'>Username</span>
            <span className='text-[17px]'>{account?.username ?? wanted}</span>
          </p>
          <Field
            label='Password'
            type='password'
            value={password}
            onText={setPassword}
            autoComplete='current-password'
            error={error}
            className='mt-4'
            data-autofocus
          />
          <button
            type='button'
            className='mt-2 text-[14px] text-(--x-accent) hover:underline'
            onClick={() => {
              send();
              setPassword('');
              go('forgot');
            }}
          >
            Forgot password?
          </button>
          <p className='mt-3 rounded-lg bg-(--x-card) px-3 py-2 text-[13px] text-(--x-dim)'>
            {FAKE_PASSWORD}
          </p>
        </>
      )}
      {asksCode && (
        <>
          <Title
            text={
              step === 'code'
                ? 'Your account has two-factor authentication. Enter the code we just sent you.'
                : 'Before you can choose a new password, enter the code we just sent you.'
            }
          >
            Enter your verification code
          </Title>
          <Field
            label='Enter code'
            value={code}
            onText={(text) => setCode(text.replace(/\D/g, '').slice(0, 6))}
            inputMode='numeric'
            autoComplete='one-time-code'
            error={error}
            className='mt-7'
            data-autofocus
          />
          <button
            type='button'
            className='mt-2 text-[14px] text-(--x-accent) hover:underline'
            onClick={() => {
              send();
              toast('We sent you a new code.');
            }}
          >
            Send another code
          </button>
        </>
      )}
      {step === 'reset' && (
        <>
          <Title text='Make sure it’s 8 characters or more.'>Choose a new password</Title>
          <Field
            label='New password'
            type='password'
            value={password}
            onText={setPassword}
            autoComplete='new-password'
            error={error}
            className='mt-7'
            data-autofocus
          />
          <p className='mt-3 rounded-lg bg-(--x-card) px-3 py-2 text-[13px] text-(--x-dim)'>
            {FAKE_PASSWORD}
          </p>
        </>
      )}
    </Frame>
  );
}
