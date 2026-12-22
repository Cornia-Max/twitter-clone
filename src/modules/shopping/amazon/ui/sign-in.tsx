import { useState } from 'react';
import cn from 'clsx';
import { BadgeCheck } from 'lucide-react';
import {
  accountsOf,
  checkCode,
  createAccount,
  sendCode,
  setPassword,
  signIn,
  switchAccount
} from '@/world/accounts';
import { getPlayer, playerName } from '@/world/player';
import { playerEmail } from '@/world/comms';
import { continueWithGoogle } from '@/os/api';
import css from './amazon.module.css';
import { Button, Field, Go, Note, Rule, TextButton } from './kit';
import { AmazonLogo } from './logos';
import { useShop } from './shop';
import type { ReactNode } from 'react';
import type { SimAccount } from '@/contracts/identity';

const SMALL = 'Simulated sign-in. Don’t use a real password.';
const isEmail = (text: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
const same = (a: string, b?: string): boolean => a.trim().toLowerCase() === b?.toLowerCase();
const known = (id: string): SimAccount | undefined =>
  accountsOf('amazon').find(
    ({ email, phone }) =>
      same(id, email) ||
      (!!phone && phone.replace(/\D/g, '') === id.replace(/\D/g, '') && /\d{7}/.test(id.replace(/\D/g, '')))
  );

function Frame({
  title,
  children,
  foot
}: {
  title: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}): React.JSX.Element {
  const { go } = useShop();
  return (
    <div className={cn(css.root, 'min-h-full px-4 pt-4 pb-10')}>
      <button type='button' aria-label='Amazon home' onClick={() => go('/')} className='mx-auto mb-4 block'>
        <AmazonLogo className='h-[31px]' />
      </button>
      <div className='mx-auto w-full max-w-[350px]'>
        <div className='rounded-lg border border-[#d5d9d9] p-5'>
          <h1 className='mb-3 text-[28px] leading-9'>{title}</h1>
          {children}
        </div>
        {foot}
      </div>
      <p className='mx-auto mt-8 max-w-[350px] border-t border-[#e7e9e9] pt-4 text-center text-[11px] leading-4 text-[#565959]'>
        {SMALL}
      </p>
    </div>
  );
}

const Terms = (): React.JSX.Element => (
  <p className='mt-4 text-[12px] leading-[17px]'>
    By continuing, you agree to Amazon’s Conditions of Use and Privacy Notice.
  </p>
);

export function SignIn(): React.JSX.Element {
  const { params, go } = useShop();
  const to = params.get('to') ?? '/';
  const [id, setId] = useState(() => accountsOf('amazon')[0]?.email ?? '');
  const [step, setStep] = useState<'id' | 'password' | 'code' | 'new'>('id');
  const [password, setText] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const account = known(id);
  const done = (): void => go(to.startsWith('/') ? to : '/', { replace: true });

  const google = async (): Promise<void> => {
    const who = await continueWithGoogle({ service: 'amazon', appName: 'Amazon' });
    if (!who) return;
    const mine = known(who.email);
    if (mine) switchAccount(mine.id);
    else
      await createAccount({
        service: 'amazon',
        displayName: who.name,
        email: who.email,
        avatarUrl: who.avatarUrl,
        via: 'google'
      });
    done();
  };

  if (step === 'id')
    return (
      <Frame
        title='Sign in or create account'
        foot={
          <div className='mt-4'>
            <p className='mb-2 flex items-center gap-2 text-[12px] text-[#565959]'>
              <Rule className='flex-1' /> New to Amazon? <Rule className='flex-1' />
            </p>
            <Button
              tone='white'
              className='w-full !rounded-lg'
              onClick={() => go(`/register?to=${encodeURIComponent(to)}`)}
            >
              Create your Amazon account
            </Button>
          </div>
        }
      >
        <form
          noValidate
          className='space-y-3'
          onSubmit={(event) => {
            event.preventDefault();
            if (!id.trim()) return setError('Enter your mobile number or email');
            if (!isEmail(id) && !/\d{7}/.test(id.replace(/\D/g, '')))
              return setError('Invalid email address or mobile number');
            setError(null);
            if (!known(id))
              return go(`/register?to=${encodeURIComponent(to)}&id=${encodeURIComponent(id.trim())}`);
            setStep('password');
          }}
        >
          <Field
            label='Enter mobile number or email'
            value={id}
            autoComplete='off'
            error={error}
            onChange={(event) => setId(event.target.value)}
          />
          <Button type='submit' className='w-full'>
            Continue
          </Button>
        </form>
        <Terms />
        <Button tone='white' className='mt-4 w-full' onClick={() => void google()}>
          Continue with Google
        </Button>
        <p className='mt-4 text-[13px]'>
          Buying for work? <Go to='/business'>Create a free business account</Go>
        </p>
      </Frame>
    );

  if (step === 'password')
    return (
      <Frame title='Sign in'>
        {problem && (
          <Note tone='error' title='There was a problem' className='mb-4'>
            {problem}
          </Note>
        )}
        <p className='mb-3'>
          {id} <TextButton onClick={() => setStep('id')}>Change</TextButton>
        </p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!password) return setError('Enter your password');
            setBusy(true);
            void signIn('amazon', account?.email ?? id, password)
              .then((result) => {
                if (result.ok) return done();
                setText('');
                setError(null);
                setProblem('Your password is incorrect');
              })
              .finally(() => setBusy(false));
          }}
        >
          <Field
            label='Password'
            type='password'
            autoComplete='off'
            autoFocus
            value={password}
            error={error}
            hint={SMALL}
            onChange={(event) => setText(event.target.value)}
          />
          <Button type='submit' busy={busy} className='mt-3 w-full'>
            Sign in
          </Button>
        </form>
        <TextButton
          className='mt-4'
          onClick={() => {
            sendCode('amazon', { label: 'Amazon', channel: 'email' });
            setProblem(null);
            setStep('code');
          }}
        >
          Forgot password?
        </TextButton>
      </Frame>
    );

  if (step === 'code')
    return (
      <Frame title='Verification required'>
        <p className='mb-3'>To continue, enter the code we sent to {account?.email ?? id}.</p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const result = checkCode('amazon', code);
            if (result === 'ok') {
              setError(null);
              setText('');
              return setStep('new');
            }
            setError(
              result === 'wrong'
                ? 'The code you entered is not valid.'
                : 'This code has expired. Request a new one.'
            );
          }}
        >
          <Field
            label='Enter code'
            inputMode='numeric'
            value={code}
            error={error}
            autoComplete='off'
            onChange={(event) => setCode(event.target.value)}
          />
          <Button type='submit' className='mt-3 w-full'>
            Continue
          </Button>
        </form>
        <TextButton
          className='mt-4'
          onClick={() => {
            sendCode('amazon', { label: 'Amazon', channel: 'email' });
            setError(null);
            setCode('');
          }}
        >
          Resend code
        </TextButton>
      </Frame>
    );

  return (
    <Frame title='Create new password'>
      <p className='mb-3'>We’ll ask for this password whenever you sign in.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (password.length < 6) return setError('Passwords must be at least 6 characters.');
          if (!account) return setStep('id');
          void setPassword(account.id, password)
            .then(() => signIn('amazon', account.email ?? id, password))
            .then(done);
        }}
      >
        <Field
          label='New password'
          type='password'
          autoComplete='off'
          value={password}
          error={error}
          hint={SMALL}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type='submit' className='mt-3 w-full'>
          Save changes and sign in
        </Button>
      </form>
    </Frame>
  );
}

export function Register(): React.JSX.Element {
  const { params, go } = useShop();
  const to = params.get('to') ?? '/';
  const given = params.get('id') ?? '';
  const mail = playerEmail()?.email ?? '';
  const [form, setForm] = useState({ id: given || mail, name: playerName(), password: '', again: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form, string>>>({});
  const [step, setStep] = useState<'form' | 'code'>('form');
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const phone = !isEmail(form.id);
  const put = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: event.target.value });
  const send = (): void => sendCode('amazon', { label: 'Amazon', channel: phone ? 'sms' : 'email' });

  const check = (): void => {
    const found: typeof errors = {};
    if (!form.id.trim()) found.id = 'Enter your email or mobile phone number';
    else if (phone && form.id.replace(/\D/g, '').length < 7)
      found.id = 'Wrong or invalid email address or mobile phone number.';
    else if (known(form.id)) found.id = 'You already have an account with this email. Sign in instead.';
    if (!form.name.trim()) found.name = 'Enter your name';
    if (form.password.length < 6) found.password = 'Minimum 6 characters required';
    else if (form.again !== form.password) found.again = 'Passwords must match';
    setErrors(found);
    if (Object.keys(found).length) return;
    send();
    setStep('code');
  };

  if (step === 'code')
    return (
      <Frame title={phone ? 'Verify mobile number' : 'Verify email address'}>
        <p className='mb-3'>
          To verify your {phone ? 'number' : 'email'}, we’ve sent a One Time Password (OTP) to {form.id}{' '}
          <TextButton onClick={() => setStep('form')}>(Change)</TextButton>
        </p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const result = checkCode('amazon', code);
            if (result !== 'ok')
              return setWrong(
                result === 'wrong'
                  ? 'Invalid OTP. Please check your code and try again.'
                  : 'This code has expired. Request a new one.'
              );
            setBusy(true);
            void createAccount({
              service: 'amazon',
              displayName: form.name.trim(),
              ...(phone
                ? { phone: getPlayer()?.phone, email: mail || undefined }
                : { email: form.id.trim().toLowerCase(), phone: getPlayer()?.phone }),
              password: form.password,
              via: 'password'
            })
              .then(() => go(to.startsWith('/') ? to : '/', { replace: true }))
              .finally(() => setBusy(false));
          }}
        >
          <Field
            label='Enter security code'
            inputMode='numeric'
            value={code}
            error={wrong}
            autoComplete='off'
            onChange={(event) => setCode(event.target.value)}
          />
          <Button type='submit' busy={busy} className='mt-3 w-full'>
            Create your Amazon account
          </Button>
        </form>
        <Terms />
        <TextButton
          className='mt-3'
          onClick={() => {
            send();
            setWrong(null);
            setCode('');
          }}
        >
          Resend code
        </TextButton>
      </Frame>
    );

  return (
    <Frame title={given ? 'Looks like you’re new to Amazon' : 'Create account'}>
      <form
        noValidate
        className='space-y-3.5'
        onSubmit={(event) => {
          event.preventDefault();
          check();
        }}
      >
        <Field
          label='Enter mobile number or email'
          value={form.id}
          error={errors.id}
          autoComplete='off'
          onChange={put('id')}
        />
        <Field
          label='Your name'
          placeholder='First and last name'
          value={form.name}
          error={errors.name}
          autoComplete='off'
          onChange={put('name')}
        />
        <Field
          label='Password (at least 6 characters)'
          type='password'
          value={form.password}
          error={errors.password}
          hint={SMALL}
          autoComplete='off'
          onChange={put('password')}
        />
        <Field
          label='Re-enter password'
          type='password'
          value={form.again}
          error={errors.again}
          autoComplete='off'
          onChange={put('again')}
        />
        <Button type='submit' className='w-full'>
          Verify {phone ? 'mobile number' : 'email'}
        </Button>
      </form>
      <Terms />
      <p className='mt-4 text-[13px]'>
        Already have an account? <Go to={`/signin?to=${encodeURIComponent(to)}`}>Sign in</Go>
      </p>
      <p className='mt-2 flex items-center gap-1 text-[12px] text-[#565959]'>
        <BadgeCheck size={14} /> We send a code to prove it’s you.
      </p>
    </Frame>
  );
}
