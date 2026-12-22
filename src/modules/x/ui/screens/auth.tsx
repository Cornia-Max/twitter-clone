import { useState } from 'react';
import cn from 'clsx';
import { clock } from '@/kernel/clock';
import { continueWithGoogle, openUrl } from '@/os/api';
import { BrandLogo } from '@/ui/brand-logo';
import { accountsOf, createAccount, signIn, switchAccount } from '@/world/accounts';
import { getPlayer, playerName } from '@/world/player';
import { checkHandle, suggestHandles, useMyAccounts } from '../../engine';
import { LabelledSelect, numbers } from '../compose/attached';
import { Icon } from '../core/icons';
import { useNav } from '../core/nav';
import { to } from '../core/routes';
import { useXClass } from '../core/theme';
import { useActions } from '../core/act';
import { pickFile } from '@/ui/file-picker';
import { AvatarImage } from '../parts/avatar';
import { IconButton, XButton } from '../parts/button';
import { Field } from '../parts/field';
import type { FormEvent, ReactNode } from 'react';

export const FAKE_PASSWORD = 'Simulated sign-in. Don’t use a real password.';
const YEAR = 365.25 * 86_400_000;

/** Signs in with the phone's Google account: straight in when there is an X account for it, else a new one. */
function useGoogle(): () => void {
  const { navigate } = useNav();
  const { toast } = useActions();
  return () =>
    void continueWithGoogle({ service: 'x', appName: 'X' }).then(async (person) => {
      if (!person) return;
      const known = accountsOf('x').find(({ email }) => email?.toLowerCase() === person.email.toLowerCase());
      if (known) {
        switchAccount(known.id);
        toast(`Welcome back, @${known.username}`);
        return navigate(to.home, { replace: true });
      }
      await createAccount({
        service: 'x',
        displayName: person.name,
        username: suggestHandles(person.name, 1)[0],
        email: person.email,
        avatarUrl: person.avatarUrl,
        via: 'google'
      });
      navigate(`${to.signup}?step=photo`, { replace: true });
    });
}

export const Or = (): React.JSX.Element => (
  <div className='flex items-center gap-2 text-[15px]'>
    <span className='h-px flex-1 bg-(--x-line)' /> or <span className='h-px flex-1 bg-(--x-line)' />
  </div>
);

export function GoogleButton({ label }: { label: string }): React.JSX.Element {
  const google = useGoogle();
  return (
    <button
      type='button'
      className='flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[#dadce0] bg-white font-medium text-[#3c4043] transition-colors hover:bg-[#f7f8f8]'
      onClick={google}
    >
      <BrandLogo brand='google' size={18} /> {label}
    </button>
  );
}

/** x.com without an account. */
export function Landing(): React.JSX.Element {
  const { navigate, layout } = useNav();
  const theme = useXClass();
  const wide = layout !== 'narrow';
  const year = new Date(clock.now()).getFullYear();
  return (
    <div className={cn(theme, 'flex min-h-full flex-col')}>
      <main className={cn('flex flex-1', wide ? 'items-center' : 'flex-col px-9 py-10')}>
        <div className={cn(wide ? 'grid flex-1 place-items-center' : 'pb-10')}>
          <Icon name='x' size={wide ? 320 : 48} className='max-w-full' />
        </div>
        <div className={cn(wide && 'min-w-[45%] p-9')}>
          <h1
            className={cn(
              'font-chirp-extended font-extrabold tracking-[-1.2px]',
              wide ? 'my-12 text-[64px] leading-[84px]' : 'mb-10 text-[40px] leading-[52px]'
            )}
          >
            Happening now
          </h1>
          <h2
            className={cn(
              'mb-8 font-chirp-extended font-extrabold',
              wide ? 'text-[31px] leading-9' : 'text-[23px] leading-7'
            )}
          >
            Join today.
          </h2>
          <div className='flex w-[300px] max-w-full flex-col gap-2'>
            <GoogleButton label='Sign up with Google' />
            <Or />
            <XButton look='accent' className='h-10!' onClick={() => navigate(to.signup)}>
              Create account
            </XButton>
            <p className='text-[11px] leading-3 text-(--x-dim)'>
              By signing up, you agree to the{' '}
              <button
                type='button'
                className='text-(--x-accent) hover:underline'
                onClick={() => openUrl('https://x.com/en/tos')}
              >
                Terms of Service
              </button>{' '}
              and{' '}
              <button
                type='button'
                className='text-(--x-accent) hover:underline'
                onClick={() => openUrl('https://x.com/en/privacy')}
              >
                Privacy Policy
              </button>
              . This account exists only in this world: nothing is registered on the real X.
            </p>
            <h3 className='mt-10 mb-3 text-[17px] font-bold'>Already have an account?</h3>
            <XButton look='outline-accent' className='h-10!' onClick={() => navigate(to.login)}>
              Sign in
            </XButton>
            <button
              type='button'
              className='mt-6 w-fit text-[14px] text-(--x-dim) hover:underline'
              onClick={() => navigate(to.explore)}
            >
              Look around without an account
            </button>
          </div>
        </div>
      </main>
      <footer className='px-4 py-3 text-center text-[13px] text-(--x-dim)'>© {year} X Corp.</footer>
    </div>
  );
}

export function Frame({
  onBack,
  back,
  children,
  footer,
  onSubmit
}: {
  onBack: () => void;
  back?: boolean;
  children: ReactNode;
  footer: ReactNode;
  onSubmit: () => void;
}): React.JSX.Element {
  const { layout } = useNav();
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <div className={cn('flex min-h-full justify-center', layout !== 'narrow' && 'items-center py-10')}>
      <form
        noValidate
        onSubmit={submit}
        className={cn(
          'flex w-full max-w-[600px] flex-col',
          layout === 'narrow' ? 'min-h-full' : 'min-h-[600px] rounded-2xl border border-(--x-line)'
        )}
      >
        <header className='grid h-[53px] grid-cols-[1fr_auto_1fr] items-center px-2'>
          <IconButton label={back ? 'Back' : 'Close'} onClick={onBack}>
            <Icon name={back ? 'back' : 'close'} />
          </IconButton>
          <Icon name='x' size={28} />
          <span />
        </header>
        <div className={cn('flex-1 py-5', layout === 'narrow' ? 'px-8' : 'px-20')}>{children}</div>
        <footer
          className={cn(
            'sticky bottom-0 rounded-b-2xl bg-(--x-bg) pt-3 pb-8',
            layout === 'narrow' ? 'px-8' : 'px-20'
          )}
        >
          {footer}
        </footer>
      </form>
    </div>
  );
}

export const Title = ({ children, text }: { children: ReactNode; text?: ReactNode }): React.JSX.Element => (
  <>
    <h1 className='text-[31px] leading-9 font-extrabold'>{children}</h1>
    {text && <p className='mt-2 text-(--x-dim)'>{text}</p>}
  </>
);

const MONTHS = Array.from({ length: 12 }, (_, value) => ({
  value,
  label: new Date(2000, value, 1).toLocaleString('en-US', { month: 'long' })
}));

/** Create an account in four short steps. */
export function Signup(): React.JSX.Element {
  const { navigate, close } = useNav();
  const { toast } = useActions();
  const player = getPlayer();
  const [born] = useState(() => new Date(`${player?.birthday ?? '2000-01-01'}T12:00:00`));
  const [step, setStep] = useState(0);
  const [name, setName] = useState(player ? playerName() : '');
  const [email, setEmail] = useState('');
  const [birth, setBirth] = useState({ y: born.getFullYear(), m: born.getMonth(), d: born.getDate() });
  const [password, setPassword] = useState('');
  const [avatarUrl, setAvatar] = useState(player?.avatarUrl ?? '');
  const [handle, setHandle] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const thisYear = new Date(clock.now()).getFullYear();
  const taken = accountsOf('x').some(
    (account) => account.email?.toLowerCase() === email.trim().toLowerCase()
  );

  const next = async (): Promise<void> => {
    if (step === 0) {
      if (!name.trim()) return setError('What’s your name?');
      if (!/^\S+@\S+\.\w{2,}$/.test(email.trim())) return setError('Please enter a valid email.');
      if (taken) return setError('Email has already been taken.');
      if (clock.now() - new Date(birth.y, birth.m, birth.d).getTime() < 13 * YEAR)
        return setError('You must be at least 13 years old to use X.');
    }
    if (step === 1 && password.length < 8)
      return setError('Your password needs to be at least 8 characters. Please enter a longer one.');
    if (step === 2 && !handle) setHandle(suggestHandles(name, 1)[0] ?? '');
    setError(undefined);
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    // Offline the real X can't be asked; free in this world is enough then.
    const free = await checkHandle(handle).catch(() => ({ ok: true }) as const);
    if (!free.ok) {
      setBusy(false);
      return setError(free.message);
    }
    await createAccount({
      service: 'x',
      displayName: name.trim(),
      username: handle.replace(/^@/, ''),
      email: email.trim(),
      password,
      avatarUrl: avatarUrl || undefined
    });
    toast(`Welcome to X, ${name.trim().split(' ')[0]}!`);
    navigate(to.home, { replace: true });
  };
  const button = (
    <XButton
      size='xl'
      className='w-full'
      type='submit'
      disabled={
        busy ||
        (step === 0 && (!name.trim() || !email.trim())) ||
        (step === 1 && !password) ||
        (step === 3 && !handle)
      }
    >
      {step === 2 && !avatarUrl ? 'Skip for now' : step === 3 ? 'Sign up' : 'Next'}
    </XButton>
  );
  return (
    <Frame
      back={step > 0}
      onBack={() => (step ? (setStep(step - 1), setError(undefined)) : close())}
      onSubmit={() => void next()}
      footer={button}
    >
      {step === 0 && (
        <>
          <Title>Create your account</Title>
          <div className='mt-6 flex flex-col gap-6'>
            <Field
              label='Name'
              value={name}
              onText={setName}
              counter={50}
              autoComplete='off'
              data-autofocus
            />
            <Field
              label='Email'
              type='email'
              value={email}
              onText={setEmail}
              autoComplete='off'
              error={error}
              hint='Use an address of this world, such as your Gmail here. Nothing is sent to real addresses.'
            />
            <div>
              <h2 className='font-bold'>Date of birth</h2>
              <p className='mb-3 text-[14px] text-(--x-dim)'>
                This will not be shown publicly. Confirm your own age, even if this account is for a business,
                a pet, or something else.
              </p>
              <div className='flex gap-3'>
                <LabelledSelect
                  label='Month'
                  value={birth.m}
                  options={MONTHS}
                  onChange={(m) => setBirth({ ...birth, m })}
                  className='flex-2'
                />
                <LabelledSelect
                  label='Day'
                  value={birth.d}
                  options={numbers(1, 31)}
                  onChange={(d) => setBirth({ ...birth, d })}
                  className='flex-1'
                />
                <LabelledSelect
                  label='Year'
                  value={birth.y}
                  options={numbers(thisYear - 110, thisYear).reverse()}
                  onChange={(y) => setBirth({ ...birth, y })}
                  className='flex-1'
                />
              </div>
            </div>
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <Title text='Make sure it’s 8 characters or more.'>You’ll need a password</Title>
          <Field
            label='Password'
            type='password'
            value={password}
            onText={setPassword}
            autoComplete='new-password'
            error={error}
            className='mt-8'
          />
          <p className='mt-3 rounded-lg bg-(--x-card) px-3 py-2 text-[13px] text-(--x-dim)'>
            {FAKE_PASSWORD}
          </p>
        </>
      )}
      {step === 2 && (
        <>
          <Title text='Have a favorite selfie? Upload it now.'>Pick a profile picture</Title>
          <button
            type='button'
            aria-label='Add photo'
            className='relative mx-auto mt-14 block overflow-hidden rounded-full'
            onClick={() =>
              void pickFile({ accept: 'image/*', title: 'Choose a profile picture' }).then(
                (file) => file && setAvatar(file.url)
              )
            }
          >
            <AvatarImage account={{ avatarUrl, verified: 'none' }} size={186} />
            <span className='absolute inset-0 grid place-items-center bg-black/35 text-white'>
              <Icon name='image' size={28} />
            </span>
          </button>
        </>
      )}
      {step === 3 && (
        <>
          <Title text='Your @username is unique. You can always change it later.'>
            What should we call you?
          </Title>
          <Field
            label='Username'
            value={handle}
            onText={(text) => setHandle(text.replace(/\s/g, ''))}
            autoComplete='off'
            autoCapitalize='none'
            error={error}
            className='mt-8'
          />
          <p className='mt-4 flex flex-wrap gap-x-2 text-(--x-accent)'>
            {suggestHandles(name, 4).map((option) => (
              <button
                key={option}
                type='button'
                className='hover:underline'
                onClick={() => setHandle(option)}
              >
                @{option}
              </button>
            ))}
          </p>
        </>
      )}
    </Frame>
  );
}

/** Sign in to an account made in this world. */
export function Login(): React.JSX.Element {
  const { navigate, close } = useNav();
  const { toast } = useActions();
  const [wanted, setWanted] = useState('');
  const [password, setPassword] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string>();
  const known = useMyAccounts();
  const identifier = wanted.trim().toLowerCase().replace(/^@/, '');
  const account = accountsOf('x').find((a) =>
    [a.email, a.username].some((v) => v?.toLowerCase() === identifier)
  );

  const next = async (): Promise<void> => {
    setError(undefined);
    if (!asking) {
      if (!account) return setError('Sorry, we could not find your account.');
      if (account.passwordHash) return setAsking(true);
    }
    const result = await signIn('x', wanted, password);
    if (!result.ok)
      return setError(
        result.error === 'password' ? 'Wrong password!' : 'Sorry, we could not find your account.'
      );
    toast(`Welcome back, @${result.account.username}`);
    navigate(to.home, { replace: true });
  };
  return (
    <Frame
      back={asking}
      onBack={() => (asking ? (setAsking(false), setError(undefined)) : close())}
      onSubmit={() => void next()}
      footer={
        <>
          <XButton size='xl' className='w-full' type='submit' disabled={asking ? !password : !wanted.trim()}>
            {asking ? 'Log in' : 'Next'}
          </XButton>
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
        </>
      }
    >
      {asking ? (
        <>
          <Title>Enter your password</Title>
          <p className='mt-6 rounded-[4px] bg-(--x-card) px-2 pt-2 pb-2 text-(--x-dim)'>
            <span className='block text-[13px]'>Username</span>
            <span className='text-[17px]'>{wanted}</span>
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
          <p className='mt-3 rounded-lg bg-(--x-card) px-3 py-2 text-[13px] text-(--x-dim)'>
            {FAKE_PASSWORD}
          </p>
        </>
      ) : (
        <>
          <Title>Sign in to X</Title>
          <div className='mt-6 flex flex-col gap-4'>
            <GoogleButton label='Sign in with Google' />
            <Or />
            <Field
              label='Email or username'
              value={wanted}
              onText={setWanted}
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
                      setError(undefined);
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
    </Frame>
  );
}
