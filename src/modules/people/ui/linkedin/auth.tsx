import { useEffect, useState } from 'react';
import cn from 'clsx';
import { clock, SECOND, useNow } from '@/kernel/clock';
import { continueWithGoogle } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { pickFile } from '@/ui/file-picker';
import { useMediaUrl } from '@/ui/media';
import { Avatar } from '@/ui/avatar';
import {
  accountsOf,
  checkCode,
  createAccount,
  hashPassword,
  sendCode,
  setPassword,
  signIn,
  switchAccount
} from '@/world/accounts';
import { playerEmail } from '@/world/comms';
import { currentCompany } from '@/world/company';
import { getPlayer } from '@/world/player';
import { completeProfile } from '../../engine/network';
import { Wordmark } from './icons';
import { Button, useDark, useNav } from './kit';
import type { SimAccount } from '@/contracts/identity';

export const SERVICE = 'linkedin';
const NOTE = "Simulated sign-in. Don't use a real password.";
const MAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

type Draft = {
  first: string;
  last: string;
  email: string;
  password: string;
  via: SimAccount['via'];
  avatarUrl?: string;
};

/** The big fields of the sign-in pages. */
function Big({
  label,
  error,
  className,
  ...props
}: React.ComponentProps<'input'> & { label: string; error?: string }): React.JSX.Element {
  const [shown, setShown] = useState(false);
  const secret = props.type === 'password';
  return (
    <label className={cn('block', className)}>
      <span className='mb-1 block text-[14px] leading-5 font-medium text-(--li-button)'>{label}</span>
      <span className='relative block'>
        <input
          {...props}
          type={secret && shown ? 'text' : props.type}
          autoComplete='off'
          aria-invalid={!!error}
          className={cn(
            'h-12 w-full rounded-[4px] bg-(--li-card) px-3 text-[16px] text-(--li-text) shadow-[inset_0_0_0_1px_var(--li-edge)] outline-none focus:shadow-[inset_0_0_0_2px_var(--li-blue)]',
            secret && 'pr-16',
            error && 'shadow-[inset_0_0_0_2px_var(--li-red)]'
          )}
        />
        {secret && (
          <button
            type='button'
            className='absolute top-1/2 right-2 -translate-y-1/2 rounded px-2 py-1 text-[14px] font-semibold text-(--li-blue) hover:bg-(--li-blue-wash)'
            onClick={() => setShown(!shown)}
          >
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
      </span>
      {error && (
        <span role='alert' className='mt-1 block text-[12px] leading-4 text-(--li-red)'>
          {error}
        </span>
      )}
    </label>
  );
}

function Page({
  title,
  text,
  children,
  wide
}: {
  title: string;
  text?: string;
  children: React.ReactNode;
  wide?: boolean;
}): React.JSX.Element {
  const dark = useDark();
  return (
    <div className='flex h-full flex-col overflow-y-auto bg-(--li-card) @3xl:bg-(--li-page)'>
      <header className='shrink-0 px-5 pt-6 @3xl:px-14 @3xl:pt-8'>
        <Wordmark height={30} dark={dark} />
      </header>
      <main className='mx-auto flex w-full max-w-[408px] flex-1 flex-col px-5 pt-6 pb-8 @3xl:pt-2'>
        <div
          className={cn(
            '@3xl:rounded-lg @3xl:bg-(--li-card) @3xl:p-6 @3xl:shadow-[0_4px_12px_rgb(0_0_0/.15)]',
            wide && '@3xl:mt-4'
          )}
        >
          <h1 className='text-[32px] leading-10 font-semibold'>{title}</h1>
          {text && <p className='mt-1 text-[14px] leading-5'>{text}</p>}
          <div className='mt-5'>{children}</div>
        </div>
      </main>
    </div>
  );
}

function Terms({ verb }: { verb: string }): React.JSX.Element {
  const { navigate } = useNav();
  return (
    <p className='text-[12px] leading-[18px] text-(--li-soft)'>
      By clicking {verb}, you agree to the LinkedIn{' '}
      {[
        ['User Agreement', 'user-agreement'],
        ['Privacy Policy', 'privacy-policy'],
        ['Cookie Policy', 'cookie-policy']
      ].map(([label, slug], i) => (
        <span key={slug}>
          {i === 1 ? ', ' : i === 2 ? ', and ' : ''}
          <button
            type='button'
            className='font-semibold text-(--li-blue) hover:underline'
            onClick={() => navigate(`/legal/${slug}`)}
          >
            {label}
          </button>
        </span>
      ))}
      .
    </p>
  );
}
const Or = (): React.JSX.Element => (
  <div className='my-4 flex items-center gap-3 text-[14px] text-(--li-soft) before:h-px before:flex-1 before:bg-(--li-rule) after:h-px after:flex-1 after:bg-(--li-rule)'>
    or
  </div>
);

function Google({ onNew }: { onNew: (draft: Draft) => void }): React.JSX.Element {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  return (
    <>
      <button
        type='button'
        disabled={busy}
        className='flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-white text-[16px] font-semibold text-black/75 shadow-[inset_0_0_0_1px_rgb(0_0_0/.3)] hover:bg-[#f8fafd] disabled:opacity-60'
        onClick={() => {
          setBusy(true);
          setNote('');
          void continueWithGoogle({ service: SERVICE, appName: 'LinkedIn' })
            .then((user) => {
              if (!user) return setNote('Google sign-in was cancelled.');
              const known = accountsOf(SERVICE).find(
                ({ email }) => email?.toLowerCase() === user.email.toLowerCase()
              );
              if (known) return switchAccount(known.id);
              const [first, ...last] = user.name.split(' ');
              onNew({
                first,
                last: last.join(' '),
                email: user.email,
                password: '',
                via: 'google',
                avatarUrl: user.avatarUrl
              });
            })
            .finally(() => setBusy(false));
        }}
      >
        <BrandLogo brand='google' size={20} /> Continue with Google
      </button>
      {note && <p className='mt-2 text-center text-[12px] text-(--li-soft)'>{note}</p>}
    </>
  );
}

export function Auth(): React.JSX.Element {
  const { path, navigate, surface } = useNav();
  const [draft, setDraft] = useState<Draft>();
  if (draft) return <Onboarding draft={draft} onCancel={() => setDraft(undefined)} />;
  if (path.startsWith('/signup')) return <Join onNew={setDraft} />;
  if (path.startsWith('/login') || path.startsWith('/uas') || path.startsWith('/checkpoint'))
    return <Login onNew={setDraft} />;
  return <Welcome app={surface === 'app'} onNew={setDraft} go={navigate} />;
}

const SLIDES = [
  ['Join a trusted community of 1B professionals', 'people'],
  ['Find and land your next job', 'job'],
  ['Hire the people your company needs', 'team']
] as const;

function Welcome({
  app,
  onNew,
  go
}: {
  app: boolean;
  onNew: (d: Draft) => void;
  go: (to: string) => void;
}): React.JSX.Element {
  const [slide, setSlide] = useState(0);
  const dark = useDark();
  useEffect(() => {
    const timer = setInterval(() => setSlide((n) => (n + 1) % SLIDES.length), 5000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className='flex h-full flex-col overflow-y-auto bg-(--li-card)'>
      <header className='flex shrink-0 items-center justify-between px-5 py-5 @5xl:px-[75px]'>
        <Wordmark height={30} dark={dark} />
        <div className='hidden gap-2 @3xl:flex'>
          <Button look='text' size='lg' onClick={() => go('/signup')}>
            Join now
          </Button>
          <Button look='line' size='lg' onClick={() => go('/login')}>
            Sign in
          </Button>
        </div>
      </header>
      <main className='flex flex-1 flex-col @5xl:flex-row @5xl:items-center @5xl:gap-10 @5xl:px-[75px]'>
        <div
          className={cn(
            'flex flex-1 flex-col items-center justify-center px-6 text-center @5xl:order-2',
            app && '@max-3xl:min-h-[330px]'
          )}
        >
          <Scene kind={SLIDES[slide][1]} />
          <h1 key={slide} className='mt-6 text-[26px] leading-8 font-light text-(--li-text) @5xl:hidden'>
            {SLIDES[slide][0]}
          </h1>
          <div className='mt-4 flex gap-2 @5xl:hidden'>
            {SLIDES.map(([label], i) => (
              <button
                key={label}
                type='button'
                aria-label={label}
                aria-current={i === slide}
                onClick={() => setSlide(i)}
                className={cn('size-2 rounded-full', i === slide ? 'bg-(--li-text)' : 'bg-(--li-rule)')}
              />
            ))}
          </div>
        </div>
        <div className='mx-auto w-full max-w-[408px] px-6 pt-4 pb-8 @5xl:mx-0 @5xl:max-w-[440px] @5xl:px-0'>
          <h1 className='mb-8 hidden text-[52px] leading-[60px] font-extralight text-[#b24020] @5xl:block dark:text-[#f5987e]'>
            Welcome to your professional community
          </h1>
          <div className='space-y-3'>
            <Button size='lg' className='w-full @5xl:hidden' onClick={() => go('/signup')}>
              Agree &amp; Join
            </Button>
            <Google onNew={onNew} />
            <Button look='grey' size='lg' className='hidden w-full @5xl:flex' onClick={() => go('/login')}>
              Sign in with email
            </Button>
            <Button look='link' size='lg' className='w-full @5xl:hidden' onClick={() => go('/login')}>
              Sign in
            </Button>
          </div>
          <div className='mt-4 text-center'>
            <Terms verb='Agree & Join or Continue' />
          </div>
          <p className='mt-5 hidden text-center text-[16px] @5xl:block'>
            New to LinkedIn?{' '}
            <button
              type='button'
              className='font-semibold text-(--li-blue) hover:underline'
              onClick={() => go('/signup')}
            >
              Join now
            </button>
          </p>
        </div>
      </main>
    </div>
  );
}
function Scene({ kind }: { kind: (typeof SLIDES)[number][1] }): React.JSX.Element {
  return (
    <svg viewBox='0 0 360 240' className='w-full max-w-[340px] @5xl:max-w-[520px]' aria-hidden>
      <circle cx='180' cy='118' r='112' fill='#dce6f1' />
      <ellipse cx='180' cy='224' rx='130' ry='9' fill='#8c8c8c' opacity='.25' />
      {kind === 'people' ? (
        <>
          <Someone x={92} y={96} skin='#8d5a3b' shirt='#e7a33e' hair='#2b1a12' />
          <Someone x={180} y={72} skin='#f0c3a0' shirt='#0a66c2' hair='#5b3a24' big />
          <Someone x={268} y={96} skin='#c98d62' shirt='#057642' hair='#1c1c1c' />
        </>
      ) : kind === 'job' ? (
        <>
          <rect x='86' y='58' width='188' height='134' rx='12' fill='#fff' />
          <rect x='104' y='78' width='40' height='40' rx='4' fill='#057642' />
          <rect x='156' y='82' width='98' height='10' rx='5' fill='#56687a' />
          <rect x='156' y='102' width='68' height='8' rx='4' fill='#c0cbd4' />
          <rect x='104' y='134' width='150' height='8' rx='4' fill='#dfe6ec' />
          <rect x='104' y='150' width='120' height='8' rx='4' fill='#dfe6ec' />
          <rect x='104' y='166' width='70' height='16' rx='8' fill='#0a66c2' />
          <Someone x={286} y={122} skin='#e0ac83' shirt='#b24020' hair='#3b2416' />
        </>
      ) : (
        <>
          <rect x='70' y='150' width='220' height='14' rx='7' fill='#b98f5f' />
          <Someone x={110} y={80} skin='#e0ac83' shirt='#7a3fbe' hair='#1c1c1c' />
          <Someone x={180} y={80} skin='#6b432b' shirt='#378fe9' hair='#120c08' />
          <Someone x={250} y={80} skin='#f4cfb0' shirt='#44712e' hair='#b5651d' />
          <rect x='70' y='150' width='220' height='74' rx='7' fill='#d6b38a' />
        </>
      )}
    </svg>
  );
}
const Someone = ({
  x,
  y,
  skin,
  shirt,
  hair,
  big
}: {
  x: number;
  y: number;
  skin: string;
  shirt: string;
  hair: string;
  big?: boolean;
}): React.JSX.Element => (
  <g transform={`translate(${x} ${y}) scale(${big ? 1.2 : 1})`}>
    <path d='M-40 110c0-46 14-66 40-66s40 20 40 66Z' fill={shirt} />
    <rect x='-9' y='28' width='18' height='24' rx='8' fill={skin} />
    <circle r='25' cy='10' fill={skin} />
    <path d='M-27 10c-3-30 57-32 54 0-6-10-14-14-26-14S-22-2-27 10Z' fill={hair} />
  </g>
);

function Join({ onNew }: { onNew: (draft: Draft) => void }): React.JSX.Element {
  const { navigate } = useNav();
  const player = getPlayer();
  const [step, setStep] = useState<'mail' | 'name'>('mail');
  const [email, setEmail] = useState('');
  const [password, setSecret] = useState('');
  const [first, setFirst] = useState(player?.firstName ?? '');
  const [last, setLast] = useState(player?.lastName ?? '');
  const [error, setError] = useState<{ at: string; text: string }>();
  const taken = accountsOf(SERVICE).some((a) => a.email?.toLowerCase() === email.trim().toLowerCase());
  const submit = (): void => {
    if (step === 'mail') {
      if (!MAIL.test(email.trim()))
        return setError({ at: 'email', text: 'Please enter a valid email address.' });
      if (taken)
        return setError({ at: 'email', text: 'Someone’s already using that email. If that’s you, sign in.' });
      if (password.length < 6)
        return setError({ at: 'password', text: 'Password must be 6 characters or more.' });
      setError(undefined);
      return setStep('name');
    }
    if (!first.trim()) return setError({ at: 'first', text: 'Please enter your first name.' });
    if (!last.trim()) return setError({ at: 'last', text: 'Please enter your last name.' });
    onNew({ first: first.trim(), last: last.trim(), email: email.trim(), password, via: 'password' });
  };
  const of = (at: string): string | undefined => (error?.at === at ? error.text : undefined);
  return (
    <Page
      title={step === 'mail' ? 'Join LinkedIn' : 'What’s your name?'}
      text={step === 'mail' ? 'Make the most of your professional life' : undefined}
      wide
    >
      <form
        noValidate
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {step === 'mail' ? (
          <>
            <Big
              label='Email'
              type='email'
              autoFocus
              value={email}
              error={of('email')}
              onChange={({ target }) => setEmail(target.value)}
            />
            <Big
              label='Password'
              type='password'
              value={password}
              error={of('password')}
              onChange={({ target }) => setSecret(target.value)}
            />
            <p className='text-[12px] text-(--li-soft)'>{NOTE}</p>
            <Terms verb='Agree & Join or Continue' />
            <Button type='submit' size='lg' className='w-full'>
              Agree &amp; Join
            </Button>
          </>
        ) : (
          <>
            <Big
              label='First name'
              autoFocus
              value={first}
              error={of('first')}
              onChange={({ target }) => setFirst(target.value)}
            />
            <Big
              label='Last name'
              value={last}
              error={of('last')}
              onChange={({ target }) => setLast(target.value)}
            />
            <Button type='submit' size='lg' className='w-full'>
              Continue
            </Button>
          </>
        )}
      </form>
      {step === 'mail' && (
        <>
          <Or />
          <Google onNew={onNew} />
          <p className='mt-6 text-center text-[16px]'>
            Already on LinkedIn?{' '}
            <button
              type='button'
              className='font-semibold text-(--li-blue) hover:underline'
              onClick={() => navigate('/login')}
            >
              Sign in
            </button>
          </p>
        </>
      )}
    </Page>
  );
}

function Login({ onNew }: { onNew: (draft: Draft) => void }): React.JSX.Element {
  const { navigate } = useNav();
  const [email, setEmail] = useState(accountsOf(SERVICE)[0]?.email ?? '');
  const [password, setSecret] = useState('');
  const [error, setError] = useState<{ at: 'email' | 'password'; text: string }>();
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [second, setSecond] = useState<SimAccount>();
  if (second)
    return (
      <Code
        email={second.email ?? ''}
        title='Let’s do a quick verification'
        onDone={() => switchAccount(second.id)}
        onBack={() => setSecond(undefined)}
      />
    );
  if (forgot) return <Forgot start={email} onBack={() => setForgot(false)} />;
  const submit = async (): Promise<void> => {
    if (!MAIL.test(email.trim())) return setError({ at: 'email', text: 'Please enter a valid username' });
    if (!password) return setError({ at: 'password', text: 'Please enter a password.' });
    setBusy(true);
    const account = accountsOf(SERVICE).find((a) => a.email?.toLowerCase() === email.trim().toLowerCase());
    if (account?.twoFactor && account.passwordHash === (await hashPassword(password, account.id))) {
      sendCode(SERVICE, { label: 'LinkedIn', channel: 'email' });
      setSecond(account);
    } else {
      const result = await signIn(SERVICE, email, password);
      if (!result.ok)
        setError(
          result.error === 'unknown'
            ? { at: 'email', text: 'We don’t recognize that email. Try again or join now.' }
            : {
                at: 'password',
                text: 'That’s not the right password. Try again or sign in with a one-time link.'
              }
        );
    }
    setBusy(false);
  };
  return (
    <Page title='Sign in' text='Stay updated on your professional world'>
      <Google onNew={onNew} />
      <Or />
      <form
        noValidate
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <Big
          label='Email'
          type='email'
          value={email}
          error={error?.at === 'email' ? error.text : undefined}
          onChange={({ target }) => setEmail(target.value)}
        />
        <Big
          label='Password'
          type='password'
          value={password}
          error={error?.at === 'password' ? error.text : undefined}
          onChange={({ target }) => setSecret(target.value)}
        />
        <button
          type='button'
          className='text-[16px] font-semibold text-(--li-blue) hover:underline'
          onClick={() => setForgot(true)}
        >
          Forgot password?
        </button>
        <Button type='submit' size='lg' busy={busy} className='w-full'>
          Sign in
        </Button>
        <p className='text-center text-[12px] text-(--li-soft)'>{NOTE}</p>
      </form>
      <p className='mt-6 text-center text-[16px]'>
        New to LinkedIn?{' '}
        <button
          type='button'
          className='font-semibold text-(--li-blue) hover:underline'
          onClick={() => navigate('/signup')}
        >
          Join now
        </button>
      </p>
    </Page>
  );
}

function Forgot({ start, onBack }: { start: string; onBack: () => void }): React.JSX.Element {
  const [email, setEmail] = useState(start);
  const [step, setStep] = useState<'mail' | 'code' | 'new'>('mail');
  const [password, setSecret] = useState('');
  const [error, setError] = useState('');
  const account = accountsOf(SERVICE).find((a) => a.email?.toLowerCase() === email.trim().toLowerCase());
  if (step === 'code')
    return (
      <Code
        email={email}
        title='Enter the 6-digit code'
        onDone={() => setStep('new')}
        onBack={() => setStep('mail')}
      />
    );
  return (
    <Page title={step === 'mail' ? 'Forgot password' : 'Choose a new password'}>
      <form
        noValidate
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (step === 'mail') {
            if (!account) return setError('We don’t recognize that email.');
            sendCode(SERVICE, { label: 'LinkedIn', channel: 'email' });
            setError('');
            return setStep('code');
          }
          if (password.length < 6 || !account) return setError('Password must be 6 characters or more.');
          void setPassword(account.id, password).then(() => switchAccount(account.id));
        }}
      >
        {step === 'mail' ? (
          <Big
            label='Email'
            type='email'
            autoFocus
            value={email}
            error={error}
            onChange={({ target }) => setEmail(target.value)}
          />
        ) : (
          <>
            <Big
              label='New password'
              type='password'
              autoFocus
              value={password}
              error={error}
              onChange={({ target }) => setSecret(target.value)}
            />
            <p className='text-[12px] text-(--li-soft)'>{NOTE}</p>
          </>
        )}
        <Button type='submit' size='lg' className='w-full'>
          {step === 'mail' ? 'Next' : 'Submit'}
        </Button>
        <Button look='link' size='lg' className='w-full' onClick={onBack}>
          Back
        </Button>
      </form>
    </Page>
  );
}

function Code({
  email,
  title,
  onDone,
  onBack
}: {
  email: string;
  title: string;
  onDone: () => void;
  onBack: () => void;
}): React.JSX.Element {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [sentAt, setSentAt] = useState(() => clock.now());
  const now = useNow(SECOND);
  const wait = Math.ceil((sentAt + 30 * SECOND - now) / SECOND);
  return (
    <Page title={title} text={`We sent a code to ${email}. It is in your Gmail inbox.`}>
      <form
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          const result = checkCode(SERVICE, code);
          if (result === 'ok') return onDone();
          setError(
            result === 'wrong'
              ? 'Hmm, that’s not the right code. Please try again.'
              : 'That code has expired. Request a new one.'
          );
        }}
      >
        <Big
          label='6-digit code'
          inputMode='numeric'
          maxLength={6}
          autoFocus
          value={code}
          error={error}
          onChange={({ target }) => setCode(target.value.replace(/\D/g, ''))}
        />
        <button
          type='button'
          disabled={wait > 0}
          className='text-[14px] font-semibold text-(--li-blue) hover:underline disabled:text-(--li-soft) disabled:no-underline'
          onClick={() => {
            sendCode(SERVICE, { label: 'LinkedIn', channel: 'email' });
            setSentAt(clock.now());
            setError('');
          }}
        >
          {wait > 0 ? `Resend code in ${wait}s` : 'Resend code'}
        </button>
        <Button type='submit' size='lg' className='w-full' disabled={code.length !== 6}>
          Submit
        </Button>
        <Button look='link' size='lg' className='w-full' onClick={onBack}>
          Back
        </Button>
      </form>
    </Page>
  );
}

/* ------------------------------------------------------ first steps ----------------------------------------------- */

const STEPS = ['place', 'work', 'verify', 'photo'] as const;

/** Where, what, is it really you, and how do you look. The account exists when all of it is done. */
function Onboarding({ draft, onCancel }: { draft: Draft; onCancel: () => void }): React.JSX.Element {
  const { navigate } = useNav();
  const player = getPlayer();
  const company = currentCompany();
  const order = STEPS.filter((s) => s !== 'verify' || draft.via === 'password');
  const [step, setStep] = useState<(typeof STEPS)[number]>('place');
  const [place, setPlace] = useState(
    player
      ? [...new Set([player.home.city, player.home.region, player.home.country])].filter(Boolean).join(', ')
      : ''
  );
  const [title, setTitle] = useState(company ? 'Founder' : '');
  const [firm, setFirm] = useState(company?.name ?? '');
  const [since, setSince] = useState(String(new Date(clock.now()).getFullYear()));
  const [student, setStudent] = useState(false);
  const [photo, setPhoto] = useState(draft.avatarUrl);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const url = useMediaUrl(photo);
  const next = (): void => {
    const following = order[order.indexOf(step) + 1];
    setError('');
    if (following === 'verify') sendCode(SERVICE, { label: 'LinkedIn', channel: 'email' });
    if (following) setStep(following);
  };
  const finish = async (picture = photo): Promise<void> => {
    setBusy(true);
    const account = await createAccount({
      service: SERVICE,
      displayName: `${draft.first} ${draft.last}`.trim(),
      email: draft.email,
      avatarUrl: picture?.startsWith('http') ? picture : undefined,
      via: draft.via,
      ...(draft.password && { password: draft.password })
    });
    completeProfile({
      accountId: account.id,
      firstName: draft.first,
      lastName: draft.last,
      location: place.trim(),
      photoUrl: picture,
      headline: student
        ? `Student${firm ? ` at ${firm}` : ''}`
        : `${title.trim()}${firm.trim() ? ` at ${firm.trim()}` : ''}`,
      ...(student
        ? {
            education: firm.trim() ? [{ school: firm.trim(), degree: title.trim(), from: since, to: '' }] : []
          }
        : { experience: [{ title: title.trim(), company: firm.trim() || 'Self-employed', from: since }] })
    });
    navigate('/feed', { replace: true });
  };
  if (step === 'verify')
    return draft.email.toLowerCase() === playerEmail()?.email.toLowerCase() ? (
      <Code email={draft.email} title='Confirm your email' onDone={next} onBack={onCancel} />
    ) : (
      <Page
        title='Confirm your email'
        text={`We sent a code to ${draft.email}, but that mailbox is not on this phone.`}
      >
        <p className='text-[14px] leading-5'>
          Codes arrive in Gmail. Use the address of the Google account you are signed in with
          {playerEmail() ? ` (${playerEmail()!.email})` : ''}, or join with Google instead.
        </p>
        <Button size='lg' className='mt-5 w-full' onClick={onCancel}>
          Use another email
        </Button>
      </Page>
    );
  return (
    <Page
      title={
        step === 'place'
          ? 'Where are you located?'
          : step === 'work'
            ? 'Your profile helps you discover the right people and opportunities'
            : 'Add a photo'
      }
      text={
        step === 'place'
          ? 'Let’s find people and jobs near you.'
          : step === 'photo'
            ? 'Members with a photo get more invitations accepted.'
            : undefined
      }
      wide
    >
      <form
        noValidate
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault();
          if (step === 'place') return place.trim() ? next() : setError('Enter your location');
          if (step === 'work')
            return title.trim()
              ? next()
              : setError(student ? 'Enter your degree' : 'Enter your most recent job title');
          void finish();
        }}
      >
        {step === 'place' && (
          <Big
            label='Location'
            autoFocus
            value={place}
            error={error}
            onChange={({ target }) => setPlace(target.value)}
          />
        )}
        {step === 'work' && (
          <>
            <Big
              label={student ? 'Degree' : 'Most recent job title'}
              autoFocus
              value={title}
              error={error}
              onChange={({ target }) => setTitle(target.value)}
            />
            <Big
              label={student ? 'School or university' : 'Most recent company'}
              value={firm}
              onChange={({ target }) => setFirm(target.value)}
            />
            <Big
              label='Start year'
              inputMode='numeric'
              maxLength={4}
              value={since}
              onChange={({ target }) => setSince(target.value.replace(/\D/g, ''))}
            />
            <button
              type='button'
              className='text-[16px] font-semibold text-(--li-blue) hover:underline'
              onClick={() => setStudent(!student)}
            >
              {student ? 'I’m not a student' : 'I’m a student'}
            </button>
          </>
        )}
        {step === 'photo' && (
          <div className='flex flex-col items-center gap-4 rounded-lg border border-(--li-line) p-6'>
            <Avatar name={`${draft.first} ${draft.last}`} src={url ?? undefined} size={120} />
            <p className='text-center'>
              <b className='block text-[20px]'>
                {draft.first} {draft.last}
              </b>
              <span className='text-[14px]'>{title}</span>
            </p>
            <Button
              look='line'
              size='md'
              onClick={() =>
                void pickFile({ accept: 'image/*', title: 'Choose a photo' }).then(
                  (f) => f && setPhoto(f.url)
                )
              }
            >
              {photo ? 'Change photo' : 'Add photo'}
            </Button>
          </div>
        )}
        <Button type='submit' size='lg' busy={busy} className='w-full'>
          {step === 'photo' ? 'Finish' : 'Next'}
        </Button>
        {step === 'photo' && photo && (
          <Button
            look='link'
            size='lg'
            className='w-full'
            disabled={busy}
            onClick={() => void finish(undefined)}
          >
            Skip the photo
          </Button>
        )}
      </form>
      <div
        className='mt-6 flex justify-center gap-1.5'
        aria-label={`Step ${order.indexOf(step) + 1} of ${order.length}`}
      >
        {order.map((s) => (
          <span
            key={s}
            className={cn(
              'h-1 w-8 rounded-full',
              order.indexOf(s) <= order.indexOf(step) ? 'bg-(--li-green)' : 'bg-(--li-rule)'
            )}
          />
        ))}
      </div>
    </Page>
  );
}
