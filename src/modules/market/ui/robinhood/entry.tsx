import { useState } from 'react';
import cn from 'clsx';
import { ArrowLeft, Check, Eye, EyeOff, Info } from 'lucide-react';
import { clock } from '@/kernel/clock';
import { checkCode, createAccount, currentAccount, sendCode, signIn, useAccount } from '@/world/accounts';
import { getPlayer, playerName, simulatedPhoneNumber } from '@/world/player';
import { playerEmail } from '@/world/comms';
import { continueWithGoogle, openUrl } from '@/os/api';
import { apply, SERVICE } from '../../engine/broker';
import { Input, Labelled, Notice, Pill, useNav } from './kit';
import { Feather, Wordmark } from './mark';
import type { FormEvent, ReactNode } from 'react';
import type { Application } from '../../engine/broker';

const SMALL = 'Simulated sign-in. Don’t use a real password.';

/** Rings of dashes, as next to the real login form. */
function Rings(): React.JSX.Element {
  return (
    <svg viewBox='0 0 640 900' preserveAspectRatio='xMidYMid slice' className='size-full' aria-hidden>
      {Array.from({ length: 24 }, (_, i) => {
        const r = 24 + i * 27;
        const n = Math.round((2 * Math.PI * r) / 24);
        return (
          <circle
            key={i}
            cx={320}
            cy={450}
            r={r}
            fill='none'
            stroke='#fff'
            strokeWidth={2.2}
            strokeLinecap='round'
            strokeDasharray={`${4 + (i % 5) * 1.7} ${(2 * Math.PI * r) / n - 4 - (i % 5) * 1.7}`}
            transform={`rotate(${i * 11} 320 450)`}
            opacity={0.95}
          />
        );
      })}
    </svg>
  );
}

function Password({
  value,
  onChange,
  invalid,
  placeholder
}: {
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  placeholder?: string;
}): React.JSX.Element {
  const [shown, setShown] = useState(false);
  return (
    <span className='relative block'>
      <Input
        type={shown ? 'text' : 'password'}
        name='password'
        value={value}
        placeholder={placeholder}
        invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
        className='pr-10'
        autoComplete='new-password'
      />
      <button
        type='button'
        aria-label={shown ? 'Hide password' : 'Show password'}
        onClick={() => setShown(!shown)}
        className='absolute inset-y-0 right-0 grid w-10 place-items-center text-(--rh-muted)'
      >
        {shown ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </span>
  );
}

const GoogleMark = (): React.JSX.Element => (
  <svg viewBox='0 0 48 48' width={17} height={17} aria-hidden>
    <path
      fill='#4285F4'
      d='M45 24.500c0-1.500-.1-3-.4-4.500H24v8.500h11.800a10 10 0 0 1-4.400 6.600v5.500h7.100C42.700 36.800 45 31.200 45 24.500z'
    />
    <path
      fill='#34A853'
      d='M24 46c5.900 0 10.900-2 14.600-5.300l-7.100-5.500c-2 1.300-4.500 2.100-7.500 2.100-5.700 0-10.600-3.900-12.300-9.100H4.300v5.700A22 22 0 0 0 24 46z'
    />
    <path
      fill='#FBBC05'
      d='M11.700 28.200a13 13 0 0 1 0-8.400v-5.700H4.300a22 22 0 0 0 0 19.800l7.400-5.700z'
    />
    <path
      fill='#EA4335'
      d='M24 10.700c3.200 0 6.100 1.100 8.400 3.300l6.300-6.300A22 22 0 0 0 4.300 14.100l7.400 5.700C13.400 14.600 18.300 10.700 24 10.700z'
    />
  </svg>
);

export function Login(): React.JSX.Element {
  const { navigate } = useNav();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    const result = await signIn(SERVICE, email, password);
    setBusy(false);
    if (result.ok) navigate('/', { replace: true });
    else setError('Unable to log in with provided credentials.');
  };
  const google = async (): Promise<void> => {
    const chosen = await continueWithGoogle({ service: SERVICE, appName: 'Robinhood' });
    if (!chosen) return;
    const result = await signIn(SERVICE, chosen.email, '');
    if (result.ok) navigate('/', { replace: true });
    else if (result.error === 'password') setError('This email uses a password. Enter it above.');
    else {
      await createAccount({
        service: SERVICE,
        displayName: chosen.name,
        email: chosen.email,
        avatarUrl: chosen.avatarUrl,
        via: 'google'
      });
      navigate('/signup');
    }
  };
  return (
    <div className='flex min-h-full'>
      <div className='hidden w-1/2 @4xl:block'>
        <div className='sticky top-0 h-[100cqh]'>
          <Rings />
        </div>
      </div>
      <form
        onSubmit={(e) => void submit(e)}
        className='mx-auto flex w-full max-w-[400px] flex-col justify-center gap-5 px-6 py-12 @4xl:w-1/2 @4xl:max-w-none @4xl:px-[72px]'
      >
        <div className='w-full @4xl:max-w-[262px]'>
          <Feather size={30} className='mb-10 @4xl:hidden' />
          <h1 className='mb-8 text-[21px] leading-7 font-medium'>Log in to Robinhood</h1>
          <div className='space-y-5'>
            <Labelled label='Email'>
              <Input
                type='email'
                name='email'
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
            </Labelled>
            <Labelled label='Password' hint={SMALL}>
              <Password value={password} onChange={setPassword} />
            </Labelled>
            <button
              type='button'
              role='checkbox'
              aria-checked={keep}
              onClick={() => setKeep(!keep)}
              className='flex items-center gap-2 text-left text-[13px]'
            >
              <span
                className={cn(
                  'grid size-4 shrink-0 place-items-center rounded-[3px] border',
                  keep ? 'border-white bg-white text-black' : 'border-(--rh-edge)'
                )}
              >
                {keep && <Check size={12} strokeWidth={3.5} />}
              </span>
              Keep me logged in for up to 30 days
              <Info size={14} className='text-(--rh-muted)' />
            </button>
            {error && (
              <p role='alert' className='flex gap-2 text-[13px] text-[#ff5000]'>
                <Info size={16} className='mt-0.5 shrink-0' /> {error}
              </p>
            )}
            <div className='flex gap-3'>
              <Pill type='submit' tone='white' busy={busy} disabled={!email || !password} className='flex-1'>
                Log In
              </Pill>
              <Pill
                tone='plain'
                onClick={() => openUrl('https://robinhood.com/us/en/support/')}
                className='flex-1'
              >
                Help
              </Pill>
            </div>
            <div className='flex items-center gap-3 text-[13px] text-(--rh-muted)'>
              <span className='h-px flex-1 bg-(--rh-line)' />
              or
              <span className='h-px flex-1 bg-(--rh-line)' />
            </div>
            <Pill tone='plain' className='w-full' onClick={() => void google()}>
              <GoogleMark /> Continue with Google
            </Pill>
            <p className='text-[13px]'>
              Not on Robinhood?{' '}
              <button
                type='button'
                className='font-bold underline underline-offset-4'
                onClick={() => navigate('/signup')}
              >
                Create an account
              </button>
            </p>
          </div>
        </div>
      </form>
    </div>
  );
}

/** First screen of the app without a login. */
export function Welcome(): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <div className='flex min-h-full flex-col'>
      <div className='relative min-h-0 flex-1 overflow-hidden'>
        <div className='absolute inset-0 opacity-70'>
          <Rings />
        </div>
        <div className='absolute inset-0 bg-linear-to-t from-black via-transparent to-transparent' />
        <Feather size={34} className='absolute top-10 left-6' />
      </div>
      <div className='space-y-4 px-6 pt-4 pb-8'>
        <h1 className='text-[40px] leading-[44px] font-normal tracking-[-1px]'>
          Trade all in
          <br />
          one place
        </h1>
        <p className='pb-3 text-[15px] leading-6 text-(--rh-muted)'>
          Stocks and ETFs with no commission. Investing involves risk.
        </p>
        <Pill className='w-full' onClick={() => navigate('/signup')}>
          Sign up
        </Pill>
        <Pill tone='plain' className='w-full' onClick={() => navigate('/login')}>
          Log in
        </Pill>
      </div>
    </div>
  );
}

/* ------------------------------------------------------- sign-up -------------------------------------------------- */

type Draft = Omit<Application, 'submittedAt'> & { email: string; password: string; code: string };

interface Step {
  id: string;
  title: string;
  text?: string;
  body: (d: Draft, set: (patch: Partial<Draft>) => void, error: string) => ReactNode;
  check: (d: Draft) => string | null;
}

const EMPLOYMENT = ['Employed', 'Self-employed', 'Student', 'Retired', 'Unemployed'];
const EXPERIENCE = ['None', 'Not much', 'I know what I’m doing', 'I’m an expert'];
const GOALS = [
  'Learn to invest',
  'Preserve my savings',
  'Grow my savings',
  'Save for retirement',
  'Trade actively'
];
const INCOME = [
  'Under $25,000',
  '$25,000 – $49,999',
  '$50,000 – $99,999',
  '$100,000 – $199,999',
  '$200,000 – $499,999',
  '$500,000 and over'
];

function Options({
  options,
  value,
  onChange,
  label
}: {
  options: string[];
  value: string;
  onChange: (v: string) => void;
  label: string;
}): React.JSX.Element {
  return (
    <div role='radiogroup' aria-label={label} className='border-t border-(--rh-line)'>
      {options.map((option) => (
        <button
          key={option}
          type='button'
          role='radio'
          aria-checked={option === value}
          onClick={() => onChange(option)}
          className='flex w-full items-center justify-between border-b border-(--rh-line) py-4.5 text-left text-[15px]'
        >
          {option}
          <span
            className={cn(
              'grid size-5 place-items-center rounded-full border',
              option === value ? 'border-(--rh-fill) bg-(--rh-fill) text-(--rh-on)' : 'border-(--rh-edge)'
            )}
          >
            {option === value && <Check size={13} strokeWidth={3.5} />}
          </span>
        </button>
      ))}
    </div>
  );
}

const age = (birthday: string): number => (clock.now() - Date.parse(birthday)) / (365.25 * 86_400_000);

const ACCOUNT: Step[] = [
  {
    id: 'email',
    title: 'Create your login',
    text: 'Use an email you can open here. We’ll send updates about your account to it.',
    body: (d, set, error) => (
      <Labelled label='Email address' error={error}>
        <Input
          type='email'
          name='email'
          value={d.email}
          invalid={!!error}
          autoFocus
          onChange={(e) => set({ email: e.target.value })}
        />
      </Labelled>
    ),
    check: (d) => (/^\S+@\S+\.\S{2,}$/.test(d.email) ? null : 'Enter a valid email address.')
  },
  {
    id: 'password',
    title: 'Create your password',
    text: 'At least 10 characters.',
    body: (d, set, error) => (
      <Labelled label='Password' error={error} hint={SMALL}>
        <Password value={d.password} invalid={!!error} onChange={(password) => set({ password })} />
      </Labelled>
    ),
    check: (d) => (d.password.length >= 10 ? null : 'Your password must be at least 10 characters.')
  }
];

const PERSON: Step[] = [
  {
    id: 'name',
    title: 'What’s your legal name?',
    body: (d, set, error) => (
      <Labelled label='Full legal name' error={error}>
        <Input
          name='name'
          value={d.legalName}
          invalid={!!error}
          autoFocus
          onChange={(e) => set({ legalName: e.target.value })}
        />
      </Labelled>
    ),
    check: (d) => (d.legalName.trim().split(/\s+/).length > 1 ? null : 'Enter your first and last name.')
  },
  {
    id: 'phone',
    title: 'What’s your phone number?',
    text: 'We’ll text you a code to confirm it’s you.',
    body: (d, set, error) => (
      <Labelled label='Phone number' error={error}>
        <Input
          type='tel'
          name='phone'
          value={d.phone}
          invalid={!!error}
          autoFocus
          onChange={(e) => set({ phone: e.target.value })}
        />
      </Labelled>
    ),
    check: (d) => (d.phone.replace(/\D/g, '').length >= 10 ? null : 'Enter a valid phone number.')
  },
  {
    id: 'code',
    title: 'Enter your code',
    text: 'We texted a 6-digit code to your phone. It’s in Messages.',
    body: (d, set, error) => (
      <Labelled
        label='Verification code'
        error={error}
        hint={
          <button
            type='button'
            className='font-bold text-(--rh-fill)'
            onClick={() => sendCode(SERVICE, { label: 'Robinhood' })}
          >
            Resend code
          </button>
        }
      >
        <Input
          inputMode='numeric'
          name='code'
          maxLength={6}
          value={d.code}
          invalid={!!error}
          autoFocus
          onChange={(e) => set({ code: e.target.value.replace(/\D/g, '') })}
        />
      </Labelled>
    ),
    check: (d) => {
      const verdict = checkCode(SERVICE, d.code);
      return verdict === 'ok'
        ? null
        : verdict === 'expired'
          ? 'This code has expired. Request a new one.'
          : 'That code isn’t right. Try again.';
    }
  },
  {
    id: 'birthday',
    title: 'When were you born?',
    text: 'You need to be 18 or older to open a brokerage account.',
    body: (d, set, error) => (
      <Labelled label='Date of birth' error={error}>
        <Input
          type='date'
          name='birthday'
          value={d.birthday}
          invalid={!!error}
          onChange={(e) => set({ birthday: e.target.value })}
        />
      </Labelled>
    ),
    check: (d) =>
      !(age(d.birthday) > 0)
        ? 'Enter your date of birth.'
        : age(d.birthday) < 18
          ? 'You have to be at least 18 years old.'
          : null
  },
  {
    id: 'address',
    title: 'What’s your home address?',
    text: 'Any address of this world will do. Don’t enter your real one.',
    body: (d, set, error) => (
      <Labelled label='Residential address' error={error}>
        <Input
          name='address'
          value={d.address}
          invalid={!!error}
          autoFocus
          onChange={(e) => set({ address: e.target.value })}
        />
      </Labelled>
    ),
    check: (d) => (d.address.trim().length > 7 ? null : 'Enter a street, city and state.')
  },
  {
    id: 'tax',
    title: 'Verify your identity',
    text: 'Brokers have to check who you are. Here that happens with a made-up number, so a real Social Security number is never asked for.',
    body: (d) => (
      <div className='space-y-4'>
        <Labelled label='Social Security number (made up for you)'>
          <Input readOnly value={`•••-••-${d.taxId.slice(-4)}`} />
        </Labelled>
        <Notice>
          There is no field to type one in. Never enter a real tax or identity number in a simulation.
        </Notice>
      </div>
    ),
    check: () => null
  },
  {
    id: 'job',
    title: 'What’s your employment status?',
    body: (d, set) => (
      <Options
        label='Employment'
        options={EMPLOYMENT}
        value={d.employment}
        onChange={(employment) => set({ employment })}
      />
    ),
    check: (d) => (d.employment ? null : 'Choose one.')
  },
  {
    id: 'experience',
    title: 'How much investing experience do you have?',
    body: (d, set) => (
      <Options
        label='Experience'
        options={EXPERIENCE}
        value={d.experience}
        onChange={(experience) => set({ experience })}
      />
    ),
    check: (d) => (d.experience ? null : 'Choose one.')
  },
  {
    id: 'goal',
    title: 'What’s your main investing goal?',
    body: (d, set) => (
      <Options label='Goal' options={GOALS} value={d.goal} onChange={(goal) => set({ goal })} />
    ),
    check: (d) => (d.goal ? null : 'Choose one.')
  },
  {
    id: 'income',
    title: 'What’s your yearly income?',
    body: (d, set) => (
      <Options label='Income' options={INCOME} value={d.income} onChange={(income) => set({ income })} />
    ),
    check: (d) => (d.income ? null : 'Choose one.')
  },
  {
    id: 'submit',
    title: 'Review and submit',
    body: (d) => (
      <dl className='divide-y divide-(--rh-line) border-y border-(--rh-line) text-[13px]'>
        {[
          ['Name', d.legalName],
          ['Phone', d.phone],
          ['Date of birth', d.birthday],
          ['Address', d.address],
          ['Employment', d.employment],
          ['Experience', d.experience],
          ['Goal', d.goal],
          ['Income', d.income]
        ].map(([k, v]) => (
          <div key={k} className='flex justify-between gap-6 py-3'>
            <dt className='text-(--rh-muted)'>{k}</dt>
            <dd className='text-right'>{v}</dd>
          </div>
        ))}
      </dl>
    ),
    check: () => null
  }
];

export function Signup(): React.JSX.Element {
  const { navigate, back } = useNav();
  const account = useAccount(SERVICE);
  const me = getPlayer();
  const [steps] = useState(() => (account ? PERSON : [...ACCOUNT, ...PERSON]));
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => ({
    email: playerEmail()?.email ?? '',
    password: '',
    code: '',
    legalName: account?.displayName ?? playerName(),
    phone: me?.phone ?? '',
    birthday: me?.birthday ?? '',
    address: '',
    taxId: simulatedPhoneNumber(`tax:${playerName()}`).replace(/\D/g, '').slice(-4),
    employment: '',
    experience: '',
    goal: '',
    income: ''
  }));
  const step = steps[index];
  const set = (patch: Partial<Draft>): void => {
    setDraft((d) => ({ ...d, ...patch }));
    setError('');
  };
  const next = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    const problem = step.check(draft);
    if (problem) return setError(problem);
    setError('');
    if (step.id === 'password' && !currentAccount(SERVICE)) {
      setBusy(true);
      await createAccount({
        service: SERVICE,
        displayName: draft.legalName,
        email: draft.email,
        password: draft.password
      });
      setBusy(false);
    }
    if (step.id === 'phone') sendCode(SERVICE, { label: 'Robinhood' });
    if (step.id !== 'submit') return setIndex(index + 1);
    const { email: _email, password: _password, code: _code, ...application } = draft;
    apply(application);
    navigate('/', { replace: true });
  };
  return (
    <form onSubmit={(e) => void next(e)} className='flex min-h-full flex-col'>
      <header className='flex h-14 shrink-0 items-center px-4 @4xl:h-20 @4xl:px-10'>
        <button
          type='button'
          aria-label='Back'
          onClick={() => (index ? setIndex(index - 1) : back())}
          className='grid size-10 place-items-center rounded-full active:bg-(--rh-soft)'
        >
          <ArrowLeft size={22} />
        </button>
        <span className='ml-2 hidden @4xl:block'>
          <Wordmark />
        </span>
      </header>
      <div className='flex flex-1 flex-col @4xl:flex-row'>
        <div className='px-6 pt-2 @4xl:w-1/2 @4xl:px-[72px] @4xl:pt-16'>
          <h1 className='text-[28px] leading-9 font-medium tracking-[-0.4px] @4xl:text-[56px] @4xl:leading-[62px] @4xl:font-normal @4xl:tracking-[-1.6px]'>
            {step.title}
          </h1>
        </div>
        <div className='flex-1 px-6 pt-4 pb-8 @4xl:max-w-[560px] @4xl:px-[72px] @4xl:pt-20'>
          {step.text && <p className='mb-7 text-[15px] leading-6 text-(--rh-muted)'>{step.text}</p>}
          {step.body(draft, set, error)}
          {error &&
            (step.id === 'job' || step.id === 'experience' || step.id === 'goal' || step.id === 'income') && (
              <p role='alert' className='mt-3 text-[13px] text-[#ff5000]'>
                {error}
              </p>
            )}
          {step.id === 'email' && (
            <p className='mt-6 text-[12px] leading-5 text-(--rh-muted)'>
              Already started?{' '}
              <button
                type='button'
                className='font-bold text-(--rh-text) underline underline-offset-4'
                onClick={() => navigate('/login')}
              >
                Log in to complete your application
              </button>
            </p>
          )}
          {step.id === 'submit' && (
            <p className='mt-6 text-[12px] leading-5 text-(--rh-muted)'>
              By submitting you confirm that these answers are true in this world and agree to the customer
              agreement. No real account is opened and no real money is involved.
            </p>
          )}
        </div>
      </div>
      <div className='sticky bottom-0 bg-(--rh-bg)'>
        <div className='h-[3px] bg-(--rh-soft)'>
          <div
            className='h-full bg-(--rh-fill) transition-[width]'
            style={{ width: `${((index + 1) / steps.length) * 100}%` }}
          />
        </div>
        <div className='flex justify-end p-5 @4xl:px-10'>
          <Pill type='submit' busy={busy} className='w-full @4xl:w-auto @4xl:min-w-36'>
            {step.id === 'submit' ? 'Submit application' : 'Continue'}
          </Pill>
        </div>
      </div>
    </form>
  );
}
