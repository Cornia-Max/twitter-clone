import { useMemo, useState } from 'react';
import cn from 'clsx';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { continueWithGoogle, openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import {
  accountsOf,
  checkCode,
  createAccount,
  hashPassword,
  sendCode,
  signIn,
  switchAccount
} from '@/world/accounts';
import { getPlayer } from '@/world/player';
import { SERVICE } from '../engine/state';
import { Button, Field, Select } from './kit';
import type { SimAccount } from '@/contracts/identity';

const NOTE = "Simulated sign-in. Don't use a real password.";

/** Night sky with soft hills, like the login page. */
export function Backdrop({
  children,
  art
}: {
  children: React.ReactNode;
  /** The picture a server shows to those it invites. */
  art?: string;
}): React.JSX.Element {
  return (
    <div className='@container relative flex h-full flex-col overflow-y-auto bg-[#0b0d3a] @min-[34rem]:items-center'>
      <svg
        aria-hidden
        viewBox='0 0 1280 800'
        preserveAspectRatio='xMidYMid slice'
        className='absolute inset-0 size-full'
      >
        <defs>
          <linearGradient id='d-sky' x1='0' y1='0' x2='.6' y2='1'>
            <stop stopColor='#0a0c33' />
            <stop offset='.6' stopColor='#2733b8' />
            <stop offset='1' stopColor='#5865f2' />
          </linearGradient>
          <filter id='d-blur' x='-50%' y='-50%' width='200%' height='200%'>
            <feGaussianBlur stdDeviation='42' />
          </filter>
        </defs>
        <rect width='1280' height='800' fill='url(#d-sky)' />
        <g filter='url(#d-blur)'>
          <ellipse cx='180' cy='690' rx='330' ry='150' fill='#3f4bdc' />
          <ellipse cx='1130' cy='120' rx='260' ry='150' fill='#4752e8' opacity='.8' />
          <ellipse cx='980' cy='760' rx='420' ry='150' fill='#7a5cf5' opacity='.85' />
          <ellipse cx='520' cy='60' rx='240' ry='90' fill='#1d2592' />
        </g>
        {Array.from({ length: 46 }, (_, i) => (
          <circle
            key={i}
            cx={(i * 283) % 1280}
            cy={(i * 127) % 460}
            r={i % 7 ? 1.1 : 2}
            fill='#fff'
            opacity={0.25 + (i % 5) * 0.12}
          />
        ))}
      </svg>
      {art && (
        <img
          src={art}
          alt=''
          referrerPolicy='no-referrer'
          className='absolute inset-0 size-full object-cover'
          onError={(event) => (event.currentTarget.style.display = 'none')}
        />
      )}
      {/* Some of these pictures are nearly white. */}
      {art && <div className='absolute inset-x-0 top-0 h-28 bg-linear-to-b from-black/55 to-transparent' />}
      <span className='relative flex items-center gap-2 p-6 text-white @min-[34rem]:self-start'>
        <BrandLogo brand='discord' mono size={30} />
        <b className='text-[22px] font-extrabold tracking-[-.03em]'>Discord</b>
      </span>
      <div className='relative flex w-full flex-1 @min-[34rem]:items-center @min-[34rem]:justify-center @min-[34rem]:px-4 @min-[34rem]:pb-16'>
        {children}
      </div>
    </div>
  );
}
export const Card = ({ className, ...props }: React.ComponentProps<'div'>): React.JSX.Element => (
  <div
    {...props}
    className={cn(
      'w-full bg-(--d-high) p-5 shadow-[0_2px_10px_rgb(0_0_0/.2)] @min-[34rem]:rounded-lg @min-[34rem]:p-8',
      className
    )}
  />
);

const GoogleButton = ({
  onAccount,
  onError
}: {
  onAccount: (choice: GoogleChoice) => void;
  onError: (text: string) => void;
}): React.JSX.Element => {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      look='white'
      size='lg'
      busy={busy}
      className='w-full border border-(--d-line)'
      onClick={() => {
        setBusy(true);
        void continueWithGoogle({ service: SERVICE, appName: 'Discord' })
          .then((choice) => {
            if (!choice) return onError('Google sign-in was cancelled.');
            const known = accountsOf(SERVICE).find(
              ({ email, via }) => via === 'google' && email === choice.email
            );
            if (known) switchAccount(known.id);
            else onAccount(choice);
          })
          .finally(() => setBusy(false));
      }}
    >
      <BrandLogo brand='google' size={20} /> Continue with Google
    </Button>
  );
};
type GoogleChoice = { name: string; email: string; avatarUrl?: string };

export function Login({
  go,
  next
}: {
  go: (path: string) => void;
  next?: React.ReactNode;
}): React.JSX.Element {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState<GoogleChoice | null>(null);
  const [forgot, setForgot] = useState(false);
  const [second, setSecond] = useState<SimAccount | null>(null);
  const check = async (): Promise<void> => {
    const wanted = id.trim().toLowerCase();
    const account = accountsOf(SERVICE).find(
      (a) => a.twoFactor && (a.email?.toLowerCase() === wanted || a.username === wanted)
    );
    if (account?.passwordHash && account.passwordHash === (await hashPassword(password, account.id))) {
      sendCode(SERVICE, { label: 'Discord', channel: 'email' });
      return setSecond(account);
    }
    if (account || !(await signIn(SERVICE, id, password)).ok) setError('Login or password is invalid.');
  };
  if (google) return <GoogleName choice={google} onBack={() => setGoogle(null)} />;
  if (second)
    return (
      <Verify
        title='Two-factor authentication'
        email={second.email ?? ''}
        onBack={() => setSecond(null)}
        onDone={() => switchAccount(second.id)}
      />
    );
  if (forgot) return <Forgot email={id} onBack={() => setForgot(false)} />;
  return (
    <Backdrop>
      <Card className='@min-[34rem]:max-w-[480px]'>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            void check().finally(() => setBusy(false));
          }}
        >
          <h1 className='text-center text-[24px] leading-[30px] font-bold text-(--d-strong)'>
            Welcome back!
          </h1>
          <p className='mt-2 text-center text-[16px] text-(--d-subtle)'>
            We&apos;re so excited to see you again!
          </p>
          {next}
          <Field
            className='mt-5'
            label='Email or Phone Number'
            required
            autoFocus
            value={id}
            error={error}
            onChange={(event) => (setId(event.target.value), setError(null))}
          />
          <Field
            className='mt-5'
            label='Password'
            type='password'
            required
            value={password}
            error={error}
            hint={NOTE}
            onChange={(event) => (setPassword(event.target.value), setError(null))}
          />
          <button
            type='button'
            className='mt-1 text-[14px] text-(--d-link) hover:underline'
            onClick={() => setForgot(true)}
          >
            Forgot your password?
          </button>
          <Button type='submit' size='lg' busy={busy} className='mt-5 w-full'>
            Log In
          </Button>
        </form>
        <div className='my-4 flex items-center gap-3 text-[12px] text-(--d-muted) before:h-px before:flex-1 before:bg-(--d-line) after:h-px after:flex-1 after:bg-(--d-line)'>
          or
        </div>
        {notice && (
          <p role='alert' className='mb-2 text-[14px] text-(--d-critical)'>
            {notice}
          </p>
        )}
        <GoogleButton onAccount={setGoogle} onError={setNotice} />
        <p className='mt-4 text-[14px] text-(--d-muted)'>
          Need an account?{' '}
          <button type='button' className='text-(--d-link) hover:underline' onClick={() => go('/register')}>
            Register
          </button>
        </p>
      </Card>
    </Backdrop>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleString('en-US', { month: 'long' })
);
interface Birthday {
  month: number;
  day: number;
  year: number;
}
export const ageOn = ({ month, day, year }: Birthday, now: number): number => {
  const today = new Date(now);
  const had = today.getMonth() + 1 > month || (today.getMonth() + 1 === month && today.getDate() >= day);
  return today.getFullYear() - year - (had ? 0 : 1);
};
const isDate = ({ month, day, year }: Birthday): boolean => {
  const date = new Date(year, month - 1, day);
  return month > 0 && day > 0 && year > 0 && date.getMonth() === month - 1;
};
const birthdayOf = (text: string | undefined): Birthday => {
  const [year, month, day] = (text ?? '').split('-').map(Number);
  return { month: month || 0, day: day || 0, year: year || 0 };
};
const suggestion = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, '')
    .slice(0, 28);
function usernameProblem(name: string): string | null {
  if (!/^[a-z0-9._]{2,32}$/.test(name))
    return 'Please only use numbers, letters, underscores _, or periods. Between 2 and 32 characters.';
  if (name.includes('..')) return 'Username cannot contain two periods in a row.';
  if (accountsOf(SERVICE).some(({ username }) => username === name))
    return 'Username is unavailable. Try adding numbers, letters, underscores _, or periods.';
  return null;
}

function BirthdayFields({
  value,
  onChange,
  error
}: {
  value: Birthday;
  onChange: (value: Birthday) => void;
  error?: string;
}): React.JSX.Element {
  const thisYear = new Date(clock.now()).getFullYear();
  const pick = (
    label: string,
    key: keyof Birthday,
    options: { value: number; label: string }[],
    className: string
  ): React.JSX.Element => (
    <Select
      label={label}
      value={value[key]}
      className={className}
      options={[{ value: 0, label }, ...options]}
      onChange={(n) => onChange({ ...value, [key]: n })}
    />
  );
  return (
    <fieldset className='mt-5'>
      <legend className='mb-2 text-[16px] leading-5 font-medium text-(--d-strong)'>
        Date of Birth <span className='text-(--d-critical)'>*</span>
      </legend>
      <div className='flex gap-2'>
        {pick(
          'Month',
          'month',
          MONTHS.map((label, i) => ({ value: i + 1, label })),
          'min-w-0 flex-[1.3]'
        )}
        {pick(
          'Day',
          'day',
          Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: String(i + 1) })),
          'min-w-0 flex-1'
        )}
        {pick(
          'Year',
          'year',
          Array.from({ length: 100 }, (_, i) => ({
            value: thisYear - 3 - i,
            label: String(thisYear - 3 - i)
          })),
          'min-w-0 flex-1'
        )}
      </div>
      {error && (
        <p role='alert' className='mt-1.5 text-[14px] text-(--d-critical)'>
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function Register({ go }: { go: (path: string) => void }): React.JSX.Element {
  const player = getPlayer();
  const google = accountsOf('google')[0];
  const [form, setForm] = useState({
    email: google?.email ?? '',
    name: player?.firstName ?? '',
    username: '',
    password: ''
  });
  const [birthday, setBirthday] = useState(birthdayOf(player?.birthday));
  const [errors, setErrors] = useState<Partial<Record<keyof typeof form | 'birthday' | 'google', string>>>(
    {}
  );
  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [choice, setChoice] = useState<GoogleChoice | null>(null);
  const idea = useMemo(() => {
    const base = suggestion(`${player?.firstName ?? ''}${player?.lastName ?? ''}`) || 'player';
    return (
      [base, `${base}_`, `${base}.${new Date(clock.now()).getFullYear() % 100}`].find(
        (name) => !usernameProblem(name)
      ) ?? ''
    );
  }, [player]);
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => {
    const { value } = event.target;
    setForm({ ...form, [key]: key === 'username' ? value.toLowerCase() : value });
    setErrors({ ...errors, [key]: undefined });
  };
  if (choice) return <GoogleName choice={choice} onBack={() => setChoice(null)} />;
  if (step === 'verify')
    return (
      <Verify
        email={form.email}
        onBack={() => setStep('form')}
        onDone={() =>
          createAccount({
            service: SERVICE,
            displayName: form.name.trim() || form.username,
            username: form.username,
            email: form.email.trim(),
            password: form.password,
            data: { birthday }
          })
        }
      />
    );
  const submit = (): void => {
    const next: typeof errors = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) next.email = 'Not a well formed email address.';
    else if (
      accountsOf(SERVICE).some(({ email }) => email?.toLowerCase() === form.email.trim().toLowerCase())
    )
      next.email = 'Email is already registered.';
    const name = usernameProblem(form.username);
    if (name) next.username = name;
    if (form.password.length < 8) next.password = 'Must be 8 or more in length.';
    if (!isDate(birthday)) next.birthday = 'Enter a real date.';
    else if (ageOn(birthday, clock.now()) < 13) next.birthday = 'You need to be at least 13 to use Discord.';
    setErrors(next);
    if (Object.keys(next).length) return;
    sendCode(SERVICE, { label: 'Discord', channel: 'email' });
    setStep('verify');
  };
  return (
    <Backdrop>
      <Card className='@min-[34rem]:max-w-[480px]'>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <h1 className='text-center text-[24px] leading-[30px] font-bold text-(--d-strong)'>
            Create an account
          </h1>
          <Field
            className='mt-5'
            label='Email'
            type='email'
            required
            value={form.email}
            error={errors.email}
            onChange={set('email')}
          />
          <Field
            className='mt-5'
            label='Display Name'
            maxLength={32}
            value={form.name}
            onChange={set('name')}
            hint='This is how others see you. You can use special characters and emoji.'
          />
          <Field
            className='mt-5'
            label='Username'
            required
            maxLength={32}
            value={form.username}
            error={errors.username}
            hint={
              !form.username && idea ? (
                <>
                  Suggestion:{' '}
                  <button
                    type='button'
                    className='text-(--d-link) hover:underline'
                    onClick={() => setForm({ ...form, username: idea })}
                  >
                    {idea}
                  </button>
                </>
              ) : form.username && !usernameProblem(form.username) ? (
                <span className='text-(--d-positive)'>Username is available. Nice!</span>
              ) : undefined
            }
            onChange={set('username')}
          />
          <Field
            className='mt-5'
            label='Password'
            type='password'
            required
            value={form.password}
            error={errors.password}
            hint={NOTE}
            onChange={set('password')}
          />
          <BirthdayFields value={birthday} onChange={setBirthday} error={errors.birthday} />
          <p className='mt-5 text-[12px] leading-4 text-(--d-muted)'>
            By clicking “Create Account,” you agree to Discord&apos;s{' '}
            <button
              type='button'
              className='text-(--d-link) hover:underline'
              onClick={() => openUrl('https://discord.com/terms')}
            >
              Terms of Service
            </button>{' '}
            and have read the{' '}
            <button
              type='button'
              className='text-(--d-link) hover:underline'
              onClick={() => openUrl('https://discord.com/privacy')}
            >
              Privacy Policy
            </button>
            .
          </p>
          <Button type='submit' size='lg' className='mt-4 w-full'>
            Create Account
          </Button>
        </form>
        <div className='mt-3'>
          <GoogleButton onAccount={setChoice} onError={(text) => setErrors({ ...errors, google: text })} />
          {errors.google && (
            <p role='alert' className='mt-1.5 text-[14px] text-(--d-critical)'>
              {errors.google}
            </p>
          )}
        </div>
        <button
          type='button'
          className='mt-4 text-[14px] text-(--d-link) hover:underline'
          onClick={() => go('/login')}
        >
          Already have an account? Log in
        </button>
      </Card>
    </Backdrop>
  );
}

function Verify({
  email,
  title = 'Verify your email',
  onDone,
  onBack
}: {
  email: string;
  title?: string;
  onDone: () => Promise<SimAccount> | void;
  onBack: () => void;
}): React.JSX.Element {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(() => clock.now());
  const now = useNow(SECOND);
  const wait = Math.max(0, Math.ceil((sentAt + 30 * SECOND - now) / SECOND));
  const check = (text: string): void => {
    const result = checkCode(SERVICE, text);
    if (result === 'ok') return void onDone();
    setError(
      result === 'wrong'
        ? 'Invalid code. Check the newest email.'
        : 'This code has expired. Ask for a new one.'
    );
  };
  return (
    <Backdrop>
      <Card className='text-center @min-[34rem]:max-w-[480px]'>
        <svg viewBox='0 0 120 80' width={150} className='mx-auto' aria-hidden>
          <rect x='18' y='14' width='84' height='56' rx='8' fill='#5865f2' />
          <path
            d='M20 20l40 28 40-28'
            fill='none'
            stroke='#fff'
            strokeWidth='4'
            strokeLinecap='round'
            strokeLinejoin='round'
          />
          <circle cx='100' cy='16' r='11' fill='#d22d39' />
          <path d='M100 10v8M100 22v.5' stroke='#fff' strokeWidth='3' strokeLinecap='round' />
        </svg>
        <h1 className='mt-3 text-[24px] font-bold text-(--d-strong)'>{title}</h1>
        <p className='mt-2 text-(--d-subtle)'>
          We sent a 6-digit code to <b>{email}</b>. It arrives in Gmail in a moment.
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            check(code);
          }}
        >
          <Field
            className='mt-5 text-left'
            aria-label='Code'
            autoFocus
            inputMode='numeric'
            maxLength={6}
            placeholder='6-digit code'
            value={code}
            error={error}
            inputClassName='text-center text-[22px]! tracking-[.4em] placeholder:text-[16px] placeholder:tracking-normal'
            onChange={(event) => {
              const text = event.target.value.replace(/\D/g, '');
              setCode(text);
              setError(null);
              if (text.length === 6) check(text);
            }}
          />
          <Button type='submit' size='lg' className='mt-4 w-full' disabled={code.length < 6}>
            Verify
          </Button>
        </form>
        <div className='mt-4 flex justify-between text-[14px]'>
          <button type='button' className='text-(--d-link) hover:underline' onClick={onBack}>
            Back
          </button>
          <button
            type='button'
            disabled={wait > 0}
            className='text-(--d-link) enabled:hover:underline disabled:text-(--d-muted)'
            onClick={() => {
              sendCode(SERVICE, { label: 'Discord', channel: 'email' });
              setSentAt(clock.now());
              setError(null);
            }}
          >
            {wait ? `Resend in ${wait}s` : 'Resend code'}
          </button>
        </div>
      </Card>
    </Backdrop>
  );
}

/** Google knows the name and email; Discord still wants a username and a birthday. */
function GoogleName({ choice, onBack }: { choice: GoogleChoice; onBack: () => void }): React.JSX.Element {
  const [username, setUsername] = useState(() => {
    const base = suggestion(choice.email.split('@')[0]);
    return usernameProblem(base) ? '' : base;
  });
  const [birthday, setBirthday] = useState(birthdayOf(getPlayer()?.birthday));
  const [errors, setErrors] = useState<{ username?: string; birthday?: string }>({});
  return (
    <Backdrop>
      <Card className='@min-[34rem]:max-w-[480px]'>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const name = usernameProblem(username);
            const old = isDate(birthday) ? ageOn(birthday, clock.now()) >= 13 : false;
            if (name || !old)
              return setErrors({
                username: name ?? undefined,
                birthday: old
                  ? undefined
                  : isDate(birthday)
                    ? 'You need to be at least 13 to use Discord.'
                    : 'Enter a real date.'
              });
            void createAccount({
              service: SERVICE,
              via: 'google',
              displayName: choice.name,
              username,
              email: choice.email,
              avatarUrl: choice.avatarUrl,
              data: { birthday }
            });
          }}
        >
          <h1 className='text-center text-[24px] font-bold text-(--d-strong)'>Almost there</h1>
          <p className='mt-2 text-center text-(--d-subtle)'>
            Signed in with Google as {choice.email}. Pick a username.
          </p>
          <Field
            className='mt-5'
            label='Username'
            required
            autoFocus
            maxLength={32}
            value={username}
            error={errors.username}
            onChange={(event) => (setUsername(event.target.value.toLowerCase()), setErrors({}))}
          />
          <BirthdayFields value={birthday} onChange={setBirthday} error={errors.birthday} />
          <Button type='submit' size='lg' className='mt-6 w-full'>
            Continue
          </Button>
          <button type='button' className='mt-4 text-[14px] text-(--d-link) hover:underline' onClick={onBack}>
            Back
          </button>
        </form>
      </Card>
    </Backdrop>
  );
}

/** A code to the address on file signs in without the password. */
function Forgot({ email: typed, onBack }: { email: string; onBack: () => void }): React.JSX.Element {
  const [email, setEmail] = useState(typed);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<SimAccount | null>(null);
  if (found)
    return (
      <Verify
        title='Check your email'
        email={found.email ?? ''}
        onBack={onBack}
        onDone={() => switchAccount(found.id)}
      />
    );
  return (
    <Backdrop>
      <Card className='@min-[34rem]:max-w-[480px]'>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const wanted = email.trim().toLowerCase();
            const account = accountsOf(SERVICE).find(
              (a) => a.email?.toLowerCase() === wanted || a.username === wanted
            );
            if (!account?.email) return setError('We could not find an account with this email.');
            sendCode(SERVICE, { label: 'Discord', channel: 'email' });
            setFound(account);
          }}
        >
          <h1 className='text-center text-[24px] font-bold text-(--d-strong)'>Forgot your password?</h1>
          <p className='mt-2 text-center text-(--d-subtle)'>We&apos;ll email you a code that signs you in.</p>
          <Field
            className='mt-5'
            label='Email'
            required
            autoFocus
            value={email}
            error={error}
            onChange={(event) => (setEmail(event.target.value), setError(null))}
          />
          <Button type='submit' size='lg' className='mt-5 w-full'>
            Send code
          </Button>
          <button type='button' className='mt-4 text-[14px] text-(--d-link) hover:underline' onClick={onBack}>
            Back to login
          </button>
        </form>
      </Card>
    </Backdrop>
  );
}
